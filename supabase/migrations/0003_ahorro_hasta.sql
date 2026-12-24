-- El cliente ve dos montos: "más de" (solo lo que sale de sus facturas) y "hasta" (suma paneles y pool).

-- Total con paneles y pool, redondeado para abajo. Sin monto si no agrega nada o si parece un error de lectura.
create function privado.ahorro_hasta(r jsonb) returns numeric language sql immutable set search_path = '' as $$
  select case when t >= 100000 and t > m * 1.1 and m <= i * 0.3 and t <= i * 0.6 then trunc(t, 1 - floor(log(t))::int) end
  from (select coalesce((r->'resumen'->>'ahorro_ofrecido_anual')::numeric, 0) t,
    coalesce((r->'resumen'->>'ahorro_mejoras_anual')::numeric, 0) m, coalesce((r->'resumen'->>'importe_anual')::numeric, 0) i) x
$$;
revoke all on function privado.ahorro_hasta(jsonb) from public;

create or replace function public.mi_estado() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'cliente_id', c.id, 'empresa', c.nombre, 'nombre', u.nombre,
    'archivos', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'nombre', a.nombre, 'ruta', a.ruta, 'estado', a.estado) order by a.nombre)
      from public.archivos a where a.cliente_id = c.id), '[]'),
    'analisis', (select jsonb_build_object('estado', x.estado, 'actualizado', x.actualizado) from public.analisis x
      where x.cliente_id = c.id order by x.creado desc limit 1),
    'listo', (select jsonb_build_object('creado', x.creado, 'ahorro_desde', privado.ahorro_desde(x.resultado),
        'ahorro_hasta', privado.ahorro_hasta(x.resultado),
        'solar', coalesce((x.resultado->'resumen'->>'ahorro_solar_anual')::numeric, 0) > 0,
        'pool', coalesce((x.resultado->'resumen'->>'ahorro_pool_anual')::numeric, 0) > 0) from public.analisis x
      where x.cliente_id = c.id and x.estado = 'listo' order by x.creado desc limit 1))
  from public.cuentas_cliente u join public.clientes c on c.id = u.cliente_id where u.id = (select auth.uid())
$$;

create or replace function public.srv_aviso(p_analisis uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('empresa', c.nombre, 'contacto', c.contacto, 'telefono', c.telefono, 'email', c.email,
    'resumen', a.resultado->'resumen', 'ahorro_desde', privado.ahorro_desde(a.resultado), 'ahorro_hasta', privado.ahorro_hasta(a.resultado))
  from public.analisis a join public.clientes c on c.id = a.cliente_id where a.id = p_analisis and a.pedido_por_cliente
$$;
