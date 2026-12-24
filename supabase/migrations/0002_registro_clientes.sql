-- Registro abierto: el cliente crea su cuenta, sube sus facturas y ve solo desde cuánto puede ahorrar.
-- Las cuentas de cliente no están en "perfiles": para las políticas del equipo no existen.
alter table public.clientes
  add column telefono text check (length(telefono) <= 40),
  add column email text check (length(email) <= 200),
  add column origen text not null default 'equipo' check (origen in ('equipo', 'web'));
grant insert (telefono, email), update (telefono, email) on public.clientes to authenticated;

create table public.cuentas_cliente (
  id uuid primary key references auth.users (id) on delete cascade,
  cliente_id uuid not null references public.clientes (id) on delete cascade,
  nombre text not null check (length(nombre) between 1 and 120),
  email text not null,
  link_hash text unique, -- link para elegir otra contraseña
  link_vence timestamptz,
  creado timestamptz not null default now()
);
create index on public.cuentas_cliente (cliente_id);
alter table public.cuentas_cliente enable row level security;
revoke all on public.cuentas_cliente from anon, authenticated;
grant select (id, cliente_id, nombre, email, creado) on public.cuentas_cliente to authenticated;
grant all on public.cuentas_cliente to service_role;
create policy "equipo ve cuentas de clientes" on public.cuentas_cliente for select to authenticated using ((select privado.es_equipo()));

alter table public.analisis add column pedido_por_cliente boolean not null default false;

create table privado.registros (ip_hash text not null, creado timestamptz not null default now());
create index on privado.registros (creado);
alter table privado.registros enable row level security;
revoke all on privado.registros from anon, authenticated;

-- Al borrar un cliente se borra también su usuario, así el mail queda libre.
create function privado.borrar_usuario() returns trigger language plpgsql security definer set search_path = '' as
$$ begin delete from auth.users where id = old.id; return null; end $$;
create trigger borrar_usuario after delete on public.cuentas_cliente for each row execute function privado.borrar_usuario();

create function privado.mi_cliente() returns uuid language sql stable security definer set search_path = '' as
$$ select c.cliente_id from public.cuentas_cliente c where c.id = (select auth.uid()) $$;
-- Hasta 60 archivos por cliente que se registró solo.
create function privado.hay_lugar() returns boolean language sql stable security definer set search_path = '' as
$$ select count(*) < 60 from storage.objects o where o.bucket_id = 'facturas' and o.name like privado.mi_cliente()::text || '/%' $$;
create function privado.perfil_actual() returns uuid language sql stable security definer set search_path = '' as
$$ select p.id from public.perfiles p where p.id = (select auth.uid()) $$;
revoke all on function privado.borrar_usuario(), privado.mi_cliente(), privado.hay_lugar(), privado.perfil_actual() from public;
grant execute on function privado.mi_cliente(), privado.hay_lugar(), privado.perfil_actual() to authenticated, service_role;
alter table public.archivos alter column creado_por set default privado.perfil_actual();

create policy "cliente ve sus archivos" on public.archivos for select to authenticated using (cliente_id = (select privado.mi_cliente()));
create policy "cliente registra sus archivos" on public.archivos for insert to authenticated
  with check (cliente_id = (select privado.mi_cliente()) and exists (select 1 from storage.objects o where o.bucket_id = 'facturas' and o.name = ruta));
create policy "cliente borra lo que no se leyó" on public.archivos for delete to authenticated
  using (cliente_id = (select privado.mi_cliente()) and estado <> 'leida');
create policy "cliente ve sus facturas" on storage.objects for select to authenticated
  using (bucket_id = 'facturas' and (storage.foldername(name))[1] = (select privado.mi_cliente())::text);
create policy "cliente sube sus facturas" on storage.objects for insert to authenticated
  with check (bucket_id = 'facturas' and (storage.foldername(name))[1] = (select privado.mi_cliente())::text and (select privado.hay_lugar()));
create policy "cliente borra sus facturas" on storage.objects for delete to authenticated
  using (bucket_id = 'facturas' and (storage.foldername(name))[1] = (select privado.mi_cliente())::text
    and not exists (select 1 from public.archivos a where a.ruta = name and a.estado = 'leida'));

-- El número que ve el cliente: solo las mejoras calculadas con sus facturas (sin pool ni solar, que dependen de
-- cotizaciones), redondeado hacia abajo. Si es chico o tan alto que parece un error de lectura, no se muestra.
create function privado.ahorro_desde(r jsonb) returns numeric language sql immutable set search_path = '' as $$
  select case when m >= 100000 and m <= i * 0.3 then trunc(m, 1 - floor(log(m))::int) end
  from (select coalesce((r->'resumen'->>'ahorro_mejoras_anual')::numeric, 0) m, coalesce((r->'resumen'->>'importe_anual')::numeric, 0) i) x
$$;
revoke all on function privado.ahorro_desde(jsonb) from public;

-- Todo lo que ve el cliente. El informe y las lecturas quedan para el equipo.
create function public.mi_estado() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'cliente_id', c.id, 'empresa', c.nombre, 'nombre', u.nombre,
    'archivos', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'nombre', a.nombre, 'ruta', a.ruta, 'estado', a.estado) order by a.nombre)
      from public.archivos a where a.cliente_id = c.id), '[]'),
    'analisis', (select jsonb_build_object('estado', x.estado, 'actualizado', x.actualizado) from public.analisis x
      where x.cliente_id = c.id order by x.creado desc limit 1),
    'listo', (select jsonb_build_object('creado', x.creado, 'ahorro_desde', privado.ahorro_desde(x.resultado)) from public.analisis x
      where x.cliente_id = c.id and x.estado = 'listo' order by x.creado desc limit 1))
  from public.cuentas_cliente u join public.clientes c on c.id = u.cliente_id where u.id = (select auth.uid())
$$;
revoke all on function public.mi_estado() from public, anon;
grant execute on function public.mi_estado() to authenticated;

-- ---------- Funciones del servidor ----------
-- Frena registros en masa: 5 por hora desde la misma conexión y 100 por día en total.
create function public.srv_permitir_registro(p_ip text) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(7301);
  if (select count(*) from privado.registros where creado > now() - interval '1 day') >= 100
    or (select count(*) from privado.registros where ip_hash = p_ip and creado > now() - interval '1 hour') >= 5 then return false; end if;
  insert into privado.registros (ip_hash) values (p_ip);
  return true;
end $$;

create function public.srv_crear_cuenta(p_usuario uuid, p_empresa text, p_cuit text, p_nombre text, p_telefono text, p_email text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c uuid;
begin
  insert into public.clientes (nombre, cuit, contacto, telefono, email, origen, creado_por)
  values (p_empresa, p_cuit, p_nombre, p_telefono, p_email, 'web', null) returning id into c;
  insert into public.cuentas_cliente (id, cliente_id, nombre, email) values (p_usuario, c, p_nombre, p_email);
  return c;
end $$;

-- Análisis pedido por el cliente: hasta 5 por día cada uno y 60 por día entre todos, para cuidar el saldo del LLM.
create function public.srv_abrir_analisis_cliente(p_cuenta uuid, p_hash text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c uuid; nuevo uuid;
begin
  select cliente_id into c from public.cuentas_cliente where id = p_cuenta;
  if c is null then raise exception 'Tu cuenta no tiene acceso'; end if;
  perform pg_advisory_xact_lock(7302);
  if not exists (select 1 from public.archivos where cliente_id = c and estado <> 'leida') then raise exception 'Subí facturas nuevas para volver a analizar'; end if;
  if (select count(*) from public.analisis where cliente_id = c and pedido_por_cliente and creado > now() - interval '1 day') >= 5
    or (select count(*) from public.analisis where pedido_por_cliente and creado > now() - interval '1 day') >= 60 then
    raise exception 'Por hoy no podemos analizar más facturas. Quedaron guardadas: probá mañana.';
  end if;
  nuevo := public.srv_abrir_analisis(c, null, p_hash);
  update public.analisis set pedido_por_cliente = true where id = nuevo;
  return nuevo;
end $$;

-- Datos para avisarle al equipo que hay un cliente para llamar. Null si el análisis lo pidió el equipo.
create function public.srv_aviso(p_analisis uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('empresa', c.nombre, 'contacto', c.contacto, 'telefono', c.telefono, 'email', c.email,
    'resumen', a.resultado->'resumen', 'ahorro_desde', privado.ahorro_desde(a.resultado))
  from public.analisis a join public.clientes c on c.id = a.cliente_id where a.id = p_analisis and a.pedido_por_cliente
$$;

revoke all on function public.srv_permitir_registro(text), public.srv_crear_cuenta(uuid, text, text, text, text, text),
  public.srv_abrir_analisis_cliente(uuid, text), public.srv_aviso(uuid) from public, anon, authenticated;
grant execute on function public.srv_permitir_registro(text), public.srv_crear_cuenta(uuid, text, text, text, text, text),
  public.srv_abrir_analisis_cliente(uuid, text), public.srv_aviso(uuid) to service_role;
