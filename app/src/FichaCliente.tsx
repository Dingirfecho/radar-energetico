import { useEffect, useRef, useState } from 'react'
import { ACEPTA, COLUMNAS_ANALISIS, enCurso, fecha, pedir, pesos, radar, sb, subir, type Analisis, type Archivo, type Cliente } from './api'
import { Dialogo, Error_, useAccion, useDatos } from './ui'
import { FormCliente } from './Clientes'
import { Lecturas, porRevisar } from './Lecturas'

async function cargar(id: string) {
  const [cliente, archivos, analisis] = await Promise.all([
    pedir(sb.from('clientes').select('*').eq('id', id).single<Cliente>()),
    pedir(sb.from('archivos').select('*, lecturas(*)').eq('cliente_id', id).order('nombre').returns<Archivo[]>()),
    pedir(sb.from('analisis').select(COLUMNAS_ANALISIS).eq('cliente_id', id).order('creado', { ascending: false }).limit(30).returns<Analisis[]>()),
  ])
  archivos.forEach(a => a.lecturas.sort((x, y) => x.orden - y.orden))
  return { cliente, archivos, analisis }
}

function estadoArchivo(a: Archivo) {
  if (a.estado === 'pendiente') return <span className="chip">Sin leer</span>
  if (a.estado === 'error') return <span className="chip mal">{a.error || 'No se pudo leer'}</span>
  const n = a.lecturas.filter(porRevisar).length
  return n ? <span className="chip duda">{n === 1 ? 'Revisar 1 factura' : `Revisar ${n} facturas`}</span>
    : <span className="chip bien">{a.lecturas.length === 1 ? 'Leída' : `${a.lecturas.length} facturas leídas`}</span>
}

export function FichaCliente({ id, esAdmin }: { id: string; esAdmin: boolean }) {
  const { datos, error, recargar } = useDatos(() => cargar(id), [id])
  const accion = useAccion()
  const [subida, setSubida] = useState<{ hechos: number; total: number } | null>(null)
  const [fallas, setFallas] = useState<string[]>([])
  const [editar, setEditar] = useState(false)
  const [abierto, setAbierto] = useState<string | null>(null)
  const [encima, setEncima] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const corriendo = enCurso(datos?.analisis[0])

  useEffect(() => {
    if (!corriendo) return
    const t = setInterval(recargar, 4000)
    return () => clearInterval(t)
  }, [corriendo, recargar])

  if (error && !datos) return <Error_>{error}</Error_>
  if (!datos) return <p>Cargando…</p>
  const { cliente, archivos, analisis } = datos
  const ultimo = analisis[0]
  const nuevas = archivos.filter(a => a.estado === 'pendiente').length
  const ultimoListo = analisis.find(a => a.estado === 'listo')
  const corregidas = ultimoListo && archivos.some(a => a.lecturas.some(l => l.corregida && l.corregida > ultimoListo.creado))

  async function agregar(lista: FileList | null) {
    if (!lista?.length || subida) return
    const nombres = new Set(archivos.map(a => a.nombre))
    const malas: string[] = []
    const fs = [...lista].filter(f => { if (!nombres.has(f.name)) return nombres.add(f.name), true; malas.push(`${f.name}: ya estaba cargada`); return false })
    let hechos = 0
    setSubida({ hechos, total: fs.length })
    const cola = [...fs]
    await Promise.all([1, 2, 3].map(async () => {
      for (let f = cola.shift(); f; f = cola.shift()) {
        const e = await subir(id, f).catch(() => `${f!.name}: se cortó la conexión`)
        if (e) malas.push(e)
        setSubida({ hechos: ++hechos, total: fs.length })
      }
    }))
    setFallas(malas); setSubida(null)
    if (input.current) input.current.value = ''
    recargar()
  }
  const borrar = (a: Archivo) => confirm(`¿Borrar ${a.nombre}?`) && accion.correr(async () => {
    await pedir(sb.from('archivos').delete().eq('id', a.id).select('id'))
    await sb.storage.from('facturas').remove([a.ruta])
    await recargar()
  })
  const borrarCliente = () => confirm(`¿Borrar a ${cliente.nombre} con todas sus facturas e informes? No se puede deshacer.`) && accion.correr(async () => {
    if (archivos.length) await pedir(sb.storage.from('facturas').remove(archivos.map(a => a.ruta)))
    await pedir(sb.from('clientes').delete().eq('id', id).select('id'))
    location.hash = '#/'
  })
  const analizar = () => accion.correr(async () => { try { await radar('analizar', { cliente_id: id }) } finally { await recargar() } })

  const abiertoArchivo = archivos.find(a => a.id === abierto)
  return <>
    <a href="#/" className="volver">← Clientes</a>
    <div className="titulo">
      <div><h1>{cliente.nombre}</h1><p className="suave">{[cliente.cuit, cliente.contacto].filter(Boolean).join(' · ')}</p></div>
      <div className="acciones">
        <button onClick={() => setEditar(true)}>Editar</button>
        {esAdmin && <button className="peligro" onClick={borrarCliente} disabled={accion.ocupado}>Borrar</button>}
      </div>
    </div>
    {cliente.notas && <p className="notas">{cliente.notas}</p>}
    <Error_>{accion.error || error}</Error_>

    <section>
      <div className="titulo"><h2>Informes</h2>
        <button className="primario" onClick={analizar} disabled={accion.ocupado || corriendo || !!subida || !archivos.length}>
          {corriendo ? 'Analizando…' : ultimoListo ? 'Actualizar informe' : 'Generar informe'}</button>
      </div>
      {corriendo && <p className="aviso" role="status">Leyendo las facturas y calculando. Suele tardar entre 1 y 3 minutos. Podés salir y volver.</p>}
      {!corriendo && ultimo && ultimo.estado !== 'listo' && <Error_>{ultimo.mensaje || 'El análisis tardó demasiado. Volvé a intentar.'}</Error_>}
      {!corriendo && ultimoListo && (nuevas > 0 || corregidas) && <p className="aviso">Hay facturas nuevas o corregidas desde el último informe. Actualizalo para incluirlas.</p>}
      {!analisis.some(a => a.estado === 'listo') && !corriendo && <p className="suave">{archivos.length ? 'Todavía no hay informes.' : 'Subí las facturas para generar el primero. Lo ideal son 12 meses.'}</p>}
      <ul className="lista">
        {analisis.filter(a => a.estado === 'listo').map(a => <li key={a.id}><a href={`#/informe/${a.id}`}>
          <span><b>{fecha(a.creado)}</b><small>{a.resumen?.facturas_analizadas} facturas · {a.aprobado ? 'Aprobado' : 'Sin aprobar'}</small></span>
          <span className="cifra"><b>{pesos(a.resumen?.ahorro_ofrecido_anual ?? 0)}</b><small>ahorro ofrecido por año</small></span>
        </a></li>)}
      </ul>
    </section>

    <section>
      <h2>Facturas {archivos.length > 0 && <small>({archivos.length})</small>}</h2>
      <div className={'soltar' + (encima ? ' encima' : '')}
        onDragOver={e => { e.preventDefault(); setEncima(true) }} onDragLeave={() => setEncima(false)}
        onDrop={e => { e.preventDefault(); setEncima(false); agregar(e.dataTransfer.files) }}>
        <button onClick={() => input.current!.click()} disabled={!!subida}>{subida ? `Subiendo ${subida.hechos} de ${subida.total}…` : 'Subir PDF o fotos'}</button>
        <small>Un PDF puede traer varias facturas. Hasta 14 MB por archivo.</small>
        <input ref={input} type="file" multiple accept={ACEPTA} hidden onChange={e => agregar(e.target.files)} />
      </div>
      {fallas.length > 0 && <Error_>{fallas.map(f => <span key={f} className="linea">{f}</span>)}</Error_>}
      <ul className="lista">
        {archivos.map(a => <li key={a.id} className="fila">
          <button className="plano nombre" disabled={a.estado !== 'leida'} onClick={() => setAbierto(a.id)}>{a.nombre}</button>
          {estadoArchivo(a)}
          <button className="plano" aria-label={`Borrar ${a.nombre}`} onClick={() => borrar(a)} disabled={corriendo || accion.ocupado}>✕</button>
        </li>)}
      </ul>
    </section>

    {editar && <Dialogo titulo="Editar cliente" cerrar={() => setEditar(false)}><FormCliente cliente={cliente} listo={() => { setEditar(false); recargar() }} /></Dialogo>}
    {abiertoArchivo && <Dialogo titulo={abiertoArchivo.nombre} cerrar={() => setAbierto(null)}><Lecturas archivo={abiertoArchivo} guardado={recargar} /></Dialogo>}
  </>
}
