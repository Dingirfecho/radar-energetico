import { useEffect, useState } from 'react'
import { enCurso, pedir, pesos, radar, sb, type MiEstado } from './api'
import { Error_, useAccion, useDatos } from './ui'
import { Subida } from './Subida'

const leer = () => pedir(sb.rpc('mi_estado').returns<MiEstado>()) as Promise<MiEstado>

function Resultado({ listo, leidas }: { listo: NonNullable<MiEstado['listo']>; leidas: boolean }) {
  if (!leidas) return <p className="aviso" role="status">Recibimos tus facturas, pero no pudimos leerlas de forma automática. Las revisa una persona del equipo y te llamamos.</p>
  const { ahorro_desde: desde, ahorro_hasta: hasta, solar, pool } = listo
  const extra = [solar && 'paneles solares', pool && 'la compra de energía en grupo'].filter(Boolean).join(' y ')
  return <section className="resultado" role="status">
    {desde ? <>
      <p>Según tus facturas, tenés</p>
      <p className="monto">más de {pesos(desde)}</p>
      <p>de ahorro estimado por año.</p>
    </> : !hasta && <p className="monto">Ya revisamos tus facturas y tenemos una propuesta para vos.</p>}
    {hasta && <div className={desde ? 'hasta' : undefined}>
      <p>{desde ? `Y sumando ${extra}, podés llegar` : `Con ${extra}, podés ahorrar`}</p>
      <p className="monto">hasta {pesos(hasta)}</p>
      <p>por año.</p>
      <p className="nota">Es una estimación. {solar && 'Los paneles requieren una inversión. '}El número final sale de la cotización.</p>
    </div>}
    <p><b>Te vamos a llamar para contarte el plan.</b></p>
  </section>
}

/** Pantalla del cliente que se registró solo: sube sus facturas y ve desde cuánto puede ahorrar. */
export function Portal({ inicial }: { inicial: MiEstado }) {
  const { datos, error, recargar } = useDatos(leer, [])
  const accion = useAccion()
  const [subiendo, setSubiendo] = useState(false)
  const m = datos ?? inicial
  const corriendo = enCurso(m.analisis)
  useEffect(() => {
    if (!corriendo) return
    const t = setInterval(recargar, 4000)
    return () => clearInterval(t)
  }, [corriendo, recargar])

  const sinLeer = m.archivos.filter(a => a.estado === 'pendiente').length
  const fallo = !corriendo && !!m.analisis && m.analisis.estado !== 'listo'
  const conError = m.archivos.filter(a => a.estado === 'error').length
  const enviar = () => accion.correr(async () => { try { await radar('enviar') } finally { await recargar() } })
  const borrar = (a: MiEstado['archivos'][number]) => accion.correr(async () => {
    await pedir(sb.from('archivos').delete().eq('id', a.id).select('id'))
    await sb.storage.from('facturas').remove([a.ruta])
    await recargar()
  })

  return <>
    <nav>
      <span className="marca"><b>Radar Energético</b> <span>Eticorp</span></span>
      <button className="plano" onClick={() => sb.auth.signOut()}>Salir</button>
    </nav>
    <main>
      <h1>{m.empresa}</h1>
      <Error_>{accion.error || error}</Error_>
      {corriendo ? <p className="aviso" role="status">Estamos leyendo tus facturas. Suele tardar entre 1 y 3 minutos. Podés cerrar la página: te vamos a llamar igual.</p>
        : fallo ? <Error_>No pudimos terminar el análisis. Tus facturas quedaron guardadas: probá de nuevo en unos minutos.</Error_>
        : m.listo && <Resultado listo={m.listo} leidas={m.archivos.some(a => a.estado === 'leida')} />}

      <section>
        <h2>{m.listo ? 'Tus facturas' : 'Subí tus facturas de luz y gas'}</h2>
        {!m.listo && <p className="suave">Lo ideal son las de los últimos 12 meses. Cuantas más subas, más preciso es el plan.</p>}
        <Subida cliente={m.cliente_id} cargadas={m.archivos.map(a => a.nombre)} subiendo={setSubiendo} listo={recargar} />
        <ul className="lista">
          {m.archivos.map(a => <li key={a.id} className="fila">
            <span className="nombre">{a.nombre}</span>
            {a.estado === 'leida' ? <span className="chip bien">Leída</span>
              : a.estado === 'error' ? <span className="chip mal">No se pudo leer</span> : <span className="chip">Lista para enviar</span>}
            {a.estado !== 'leida' && <button className="plano" aria-label={`Quitar ${a.nombre}`} onClick={() => borrar(a)} disabled={corriendo || accion.ocupado}>✕</button>}
          </li>)}
        </ul>
        {conError > 0 && !corriendo && <p className="suave">Si una factura no se pudo leer, quitala y subí una foto más nítida o el PDF original.</p>}
        {(sinLeer > 0 || fallo || conError > 0) && !corriendo && <button className="primario ancho" onClick={enviar} disabled={accion.ocupado || subiendo}>
          {accion.ocupado ? 'Enviando…' : sinLeer ? `Enviar ${sinLeer === 1 ? '1 archivo' : `${sinLeer} archivos`}` : 'Probar de nuevo'}</button>}
      </section>
    </main>
  </>
}
