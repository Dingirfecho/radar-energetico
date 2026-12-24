-- Radar Energético · base de la app (etapa 1: equipo de Eticorp)
create schema if not exists privado;

create table public.perfiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nombre text not null check (length(nombre) between 1 and 120),
  email text not null,
  rol text not null check (rol in ('admin', 'asesor')),
  activo boolean not null default true,
  creado timestamptz not null default now()
);

-- Links de acceso: quien lo recibe elige su mail y su contraseña. Solo se guarda el hash.
create table public.invitaciones (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(nombre) between 1 and 120),
  rol text not null check (rol in ('admin', 'asesor')),
  usuario_id uuid references public.perfiles (id) on delete cascade, -- con valor: link para elegir otra contraseña
  token_hash text not null unique,
  vence timestamptz not null default now() + interval '7 days',
  usada timestamptz,
  creado timestamptz not null default now()
);

create table public.clientes (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) between 1 and 120),
  cuit text check (length(cuit) <= 20),
  contacto text check (length(contacto) <= 200),
  notas text check (length(notas) <= 4000),
  creado_por uuid default auth.uid() references public.perfiles (id) on delete set null,
  creado timestamptz not null default now()
);

create table public.archivos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes (id) on delete cascade,
  nombre text not null check (length(nombre) <= 300),
  ruta text not null unique,
  mime text not null,
  tamano bigint not null default 0,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'leida', 'error')),
  error text,
  creado_por uuid default auth.uid() references public.perfiles (id) on delete set null,
  creado timestamptz not null default now(),
  check (ruta like cliente_id::text || '/%')
);
create index on public.archivos (cliente_id);

-- Una fila por factura leída. "datos" es lo que leyó el LLM; "correcciones", lo que cambió el equipo.
create table public.lecturas (
  id uuid primary key default gen_random_uuid(),
  archivo_id uuid not null references public.archivos (id) on delete cascade,
  orden int not null,
  datos jsonb not null,
  correcciones jsonb not null default '{}',
  corregida timestamptz,
  corregida_por uuid references public.perfiles (id) on delete set null,
  unique (archivo_id, orden)
);

create table public.analisis (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes (id) on delete cascade,
  estado text not null default 'en_cola' check (estado in ('en_cola', 'leyendo', 'listo', 'error')),
  mensaje text,
  ronda int not null default 1,
  resultado jsonb,
  informe_html text,
  aprobado timestamptz,
  aprobado_por uuid references public.perfiles (id) on delete set null,
  creado_por uuid references public.perfiles (id) on delete set null,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create index on public.analisis (cliente_id, creado desc);

-- Claves de un solo uso para que n8n tome y entregue un análisis. Nadie las ve desde la app.
create table privado.pases (
  analisis_id uuid primary key references public.analisis (id) on delete cascade,
  token_hash text not null,
  vence timestamptz not null
);

-- ---------- Permisos ----------
create function privado.es_equipo() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.perfiles p where p.id = (select auth.uid()) and p.activo) $$;
create function privado.es_admin() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.perfiles p where p.id = (select auth.uid()) and p.activo and p.rol = 'admin') $$;
revoke all on schema privado from public;
grant usage on schema privado to authenticated, service_role;
revoke all on all functions in schema privado from public;
grant execute on function privado.es_equipo(), privado.es_admin() to authenticated;
revoke all on privado.pases from anon, authenticated;

alter table public.perfiles enable row level security;
alter table public.invitaciones enable row level security;
alter table public.clientes enable row level security;
alter table public.archivos enable row level security;
alter table public.lecturas enable row level security;
alter table public.analisis enable row level security;
alter table privado.pases enable row level security;

revoke all on public.perfiles, public.invitaciones, public.clientes, public.archivos, public.lecturas, public.analisis from anon, authenticated;
grant select on public.perfiles, public.clientes, public.archivos, public.lecturas, public.analisis to authenticated;
grant all on public.perfiles, public.invitaciones, public.clientes, public.archivos, public.lecturas, public.analisis to service_role;
grant insert (nombre, cuit, contacto, notas), update (nombre, cuit, contacto, notas), delete on public.clientes to authenticated;
grant insert (id, cliente_id, nombre, ruta, mime, tamano), delete on public.archivos to authenticated;

create policy "equipo ve perfiles" on public.perfiles for select to authenticated using ((select privado.es_equipo()));
create policy "equipo ve clientes" on public.clientes for select to authenticated using ((select privado.es_equipo()));
create policy "equipo crea clientes" on public.clientes for insert to authenticated with check ((select privado.es_equipo()));
create policy "equipo edita clientes" on public.clientes for update to authenticated using ((select privado.es_equipo())) with check ((select privado.es_equipo()));
create policy "admin borra clientes" on public.clientes for delete to authenticated using ((select privado.es_admin()));
create policy "equipo ve archivos" on public.archivos for select to authenticated using ((select privado.es_equipo()));
create policy "equipo sube archivos" on public.archivos for insert to authenticated with check ((select privado.es_equipo()));
create policy "equipo borra archivos" on public.archivos for delete to authenticated using ((select privado.es_equipo()));
create policy "equipo ve lecturas" on public.lecturas for select to authenticated using ((select privado.es_equipo()));
create policy "equipo ve analisis" on public.analisis for select to authenticated using ((select privado.es_equipo()));

-- Corregir una lectura y aprobar un informe pasan por funciones, así queda quién lo hizo.
create function public.corregir_lectura(lectura uuid, cambios jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_equipo() then raise exception 'Sin permiso'; end if;
  if jsonb_typeof(cambios) <> 'object' or length(cambios::text) > 8000 then raise exception 'Corrección inválida'; end if;
  update public.lecturas set correcciones = cambios, corregida = now(), corregida_por = auth.uid() where id = lectura;
  if not found then raise exception 'No existe esa lectura'; end if;
end $$;
create function public.aprobar_informe(informe uuid, aprobar boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_equipo() then raise exception 'Sin permiso'; end if;
  update public.analisis set aprobado = case when aprobar then now() end, aprobado_por = case when aprobar then auth.uid() end
  where id = informe and estado = 'listo';
  if not found then raise exception 'El informe no está listo'; end if;
end $$;
revoke all on function public.corregir_lectura(uuid, jsonb), public.aprobar_informe(uuid, boolean) from public, anon;
grant execute on function public.corregir_lectura(uuid, jsonb), public.aprobar_informe(uuid, boolean) to authenticated;

-- ---------- Funciones que usa el servidor (Edge Function "radar") ----------
-- Abre un análisis si el cliente no tiene otro en curso.
create function public.srv_abrir_analisis(p_cliente uuid, p_usuario uuid, p_hash text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare nuevo uuid;
begin
  perform 1 from public.clientes where id = p_cliente for update;
  if not found then raise exception 'No existe el cliente'; end if;
  update public.analisis set estado = 'error', mensaje = 'El análisis tardó demasiado. Volvé a intentar.', actualizado = now()
  where cliente_id = p_cliente and estado in ('en_cola', 'leyendo') and actualizado < now() - interval '16 minutes';
  if exists (select 1 from public.analisis where cliente_id = p_cliente and estado in ('en_cola', 'leyendo')) then
    raise exception 'Ya hay un análisis en curso para este cliente';
  end if;
  update public.archivos set estado = 'pendiente', error = null where cliente_id = p_cliente and estado = 'error';
  if not exists (select 1 from public.archivos where cliente_id = p_cliente) then raise exception 'Primero subí las facturas'; end if;
  insert into public.analisis (cliente_id, creado_por) values (p_cliente, p_usuario) returning id into nuevo;
  insert into privado.pases values (nuevo, p_hash, now() + interval '16 minutes');
  return nuevo;
end $$;

-- Valida el pase y avanza el estado. Devuelve el cliente, o null si el pase no sirve.
create function public.srv_usar_pase(p_analisis uuid, p_hash text, desde text, hacia text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c uuid;
begin
  if not exists (select 1 from privado.pases p where p.analisis_id = p_analisis and p.token_hash = p_hash and p.vence > now()) then return null; end if;
  update public.analisis a set estado = hacia, actualizado = now() where a.id = p_analisis and a.estado = desde returning a.cliente_id into c;
  return c;
end $$;

-- Guarda lo que devolvió n8n. Si quedan facturas sin leer, abre otra ronda con un pase nuevo.
create function public.srv_entregar(p_analisis uuid, p_hash text, nuevas jsonb, res jsonb, html text, pase_nuevo text) returns text
language plpgsql security definer set search_path = '' as $$
declare c uuid; l jsonb;
begin
  select a.cliente_id into c from public.analisis a join privado.pases p on p.analisis_id = a.id
  where a.id = p_analisis and a.estado = 'leyendo' and p.token_hash = p_hash and p.vence > now() for update of a;
  if c is null then return null; end if;
  for l in select * from jsonb_array_elements(nuevas) loop
    continue when not exists (select 1 from public.archivos where id = (l->>'archivo_id')::uuid and cliente_id = c and estado = 'pendiente');
    if jsonb_array_length(coalesce(l->'facturas', '[]')) > 0 then
      insert into public.lecturas (archivo_id, orden, datos)
      select (l->>'archivo_id')::uuid, x.n, x.d from jsonb_array_elements(l->'facturas') with ordinality as x(d, n);
      update public.archivos set estado = 'leida', error = null where id = (l->>'archivo_id')::uuid;
    else
      update public.archivos set estado = 'error', error = left(coalesce(l->>'error', 'No se pudo leer'), 300) where id = (l->>'archivo_id')::uuid;
    end if;
  end loop;
  if jsonb_array_length(nuevas) > 0 and exists (select 1 from public.archivos where cliente_id = c and estado = 'pendiente') then
    update public.analisis set estado = 'en_cola', ronda = ronda + 1, actualizado = now() where id = p_analisis;
    update privado.pases set token_hash = pase_nuevo, vence = now() + interval '16 minutes' where analisis_id = p_analisis;
    return 'sigue';
  end if;
  update public.analisis set estado = 'listo', mensaje = null, resultado = res, informe_html = html, actualizado = now() where id = p_analisis;
  delete from privado.pases where analisis_id = p_analisis;
  return 'listo';
end $$;

create function public.srv_fallar(p_analisis uuid, p_motivo text) returns void
language sql security definer set search_path = '' as
$$ update public.analisis set estado = 'error', mensaje = left(p_motivo, 300), actualizado = now() where id = p_analisis and estado <> 'listo'; $$;

revoke all on function public.srv_abrir_analisis(uuid, uuid, text), public.srv_usar_pase(uuid, text, text, text),
  public.srv_entregar(uuid, text, jsonb, jsonb, text, text), public.srv_fallar(uuid, text) from public, anon, authenticated;
grant execute on function public.srv_abrir_analisis(uuid, uuid, text), public.srv_usar_pase(uuid, text, text, text),
  public.srv_entregar(uuid, text, jsonb, jsonb, text, text), public.srv_fallar(uuid, text) to service_role;

-- ---------- Archivos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('facturas', 'facturas', false, 14680064, array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif']);
create policy "equipo lee facturas" on storage.objects for select to authenticated using (bucket_id = 'facturas' and (select privado.es_equipo()));
create policy "equipo sube facturas" on storage.objects for insert to authenticated with check (bucket_id = 'facturas' and (select privado.es_equipo()));
create policy "equipo borra facturas" on storage.objects for delete to authenticated using (bucket_id = 'facturas' and (select privado.es_equipo()));
