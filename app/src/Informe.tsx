import { useRef } from 'react'
import { fecha, pedir, sb } from './api'
import { Error_, useAccion, useDatos } from './ui'

type Fila = { cliente_id: string; creado: string; aprobado: string | null; informe_html: string; clientes: { nombre: string } }

export function Informe({ id }: { id: string }) {
  const { datos: a, error, recargar } = useDatos(() => pedir(
    sb.from('analisis').select('cliente_id, creado, aprobado, informe_html, clientes(nombre)').eq('id', id).eq('estado', 'listo').single<Fila>()), [id])
  const accion = useAccion()
  const marco = useRef<HTMLIFrameElement>(null)
  if (error) return <Error_>{error}</Error_>
  if (!a) return <p>Cargando…</p>
  const ajustar = () => { const d = marco.current?.contentDocument; if (d) marco.current!.style.height = d.documentElement.scrollHeight + 'px' }
  return <>
    <a href={`#/cliente/${a.cliente_id}`} className="volver">← {a.clientes.nombre}</a>
    <div className="titulo">
      <div><h1>Informe</h1><p className="suave">{fecha(a.creado)} · {a.aprobado ? `Aprobado el ${fecha(a.aprobado)}` : 'Sin aprobar'}</p></div>
      <div className="acciones">
        <button onClick={() => marco.current!.contentWindow!.print()}>Imprimir o guardar PDF</button>
        <button className={a.aprobado ? '' : 'primario'} disabled={accion.ocupado} onClick={() => accion.correr(async () => {
          const { error } = await sb.rpc('aprobar_informe', { informe: id, aprobar: !a.aprobado })
          if (error) throw new Error(error.message)
          await recargar()
        })}>{a.aprobado ? 'Quitar aprobación' : 'Aprobar'}</button>
      </div>
    </div>
    <Error_>{accion.error}</Error_>
    {/* Sin allow-scripts: el informe se muestra pero no puede ejecutar nada */}
    <iframe ref={marco} title={`Informe de ${a.clientes.nombre}`} srcDoc={a.informe_html} sandbox="allow-same-origin allow-modals" onLoad={ajustar} />
  </>
}
