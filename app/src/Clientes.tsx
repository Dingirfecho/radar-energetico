import { useState } from 'react'
import { COLUMNAS_ANALISIS, enCurso, fecha, pedir, pesos, sb, type Analisis, type Cliente } from './api'
import { Campo, Dialogo, Error_, useAccion, useDatos, valores } from './ui'

type Fila = Cliente & { analisis: Analisis[] }

export function FormCliente({ cliente, listo }: { cliente?: Cliente; listo: (id: string) => void }) {
  const { ocupado, error, correr } = useAccion()
  return <form onSubmit={e => {
    const v = valores(e)
    const fila = { nombre: v.nombre.trim(), cuit: v.cuit.trim() || null, contacto: v.contacto.trim() || null, telefono: v.telefono.trim() || null,
      email: v.email.trim() || null, notas: v.notas.trim() || null }
    correr(async () => {
      const q = cliente ? sb.from('clientes').update(fila).eq('id', cliente.id) : sb.from('clientes').insert(fila)
      listo((await pedir(q.select('id').single())).id)
    })
  }}>
    <Campo etiqueta="Nombre" name="nombre" required maxLength={120} defaultValue={cliente?.nombre} autoFocus />
    <Campo etiqueta="CUIT" name="cuit" maxLength={20} defaultValue={cliente?.cuit ?? ''} />
    <Campo etiqueta="Contacto" name="contacto" maxLength={200} defaultValue={cliente?.contacto ?? ''} />
    <Campo etiqueta="Teléfono" name="telefono" type="tel" maxLength={40} defaultValue={cliente?.telefono ?? ''} />
    <Campo etiqueta="Mail" name="email" type="email" maxLength={200} defaultValue={cliente?.email ?? ''} />
    <label className="campo"><span>Notas</span><textarea name="notas" rows={3} maxLength={4000} defaultValue={cliente?.notas ?? ''} /></label>
    <Error_>{error}</Error_>
    <button className="primario" disabled={ocupado}>Guardar</button>
  </form>
}

export function Clientes() {
  const [busca, setBusca] = useState('')
  const [nuevo, setNuevo] = useState(false)
  const { datos, error } = useDatos(() => pedir(
    sb.from('clientes').select(`*, analisis(${COLUMNAS_ANALISIS})`).order('nombre')
      .order('creado', { referencedTable: 'analisis', ascending: false }).limit(5, { referencedTable: 'analisis' })
      .returns<Fila[]>()), [])
  const b = busca.trim().toLowerCase()
  const filas = datos?.filter(c => !b || c.nombre.toLowerCase().includes(b) || c.cuit?.includes(b))

  return <>
    <div className="titulo"><h1>Clientes</h1><button className="primario" onClick={() => setNuevo(true)}>Nuevo cliente</button></div>
    <Error_>{error}</Error_>
    {!datos && !error && <p>Cargando…</p>}
    {datos?.length === 0 && <div className="vacio"><p>Todavía no hay clientes. Aparecen acá cuando se registran, o podés crearlos vos.</p></div>}
    {!!datos?.length && <>
      <input type="search" placeholder="Buscar por nombre o CUIT" aria-label="Buscar clientes" value={busca} onChange={e => setBusca(e.target.value)} />
      <ul className="lista">
        {filas!.map(c => {
          const ultimo = c.analisis[0], listo = c.analisis.find(a => a.estado === 'listo')
          return <li key={c.id}><a href={`#/cliente/${c.id}`}>
            <span><b>{c.nombre}</b> {c.origen === 'web' && <span className="chip">Se registró en la web</span>}<small>{enCurso(ultimo) ? 'Analizando facturas…' : listo ? `Informe del ${fecha(listo.creado)}` : 'Sin informe'}</small></span>
            {listo?.resumen && <span className="cifra"><b>{pesos(listo.resumen.ahorro_ofrecido_anual)}</b><small>ahorro ofrecido por año</small></span>}
          </a></li>
        })}
      </ul>
      {filas!.length === 0 && <p>Ningún cliente coincide con la búsqueda.</p>}
    </>}
    {nuevo && <Dialogo titulo="Nuevo cliente" cerrar={() => setNuevo(false)}><FormCliente listo={id => { location.hash = `#/cliente/${id}` }} /></Dialogo>}
  </>
}
