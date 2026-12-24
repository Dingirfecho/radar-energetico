import { useState } from 'react'
import { pedir, radar, sb, type Perfil } from './api'
import { Campo, Error_, useAccion, useDatos, valores } from './ui'

export function Equipo({ yo }: { yo: string }) {
  const { datos, error, recargar } = useDatos(() => pedir(sb.from('perfiles').select('*').order('nombre').returns<Perfil[]>()), [])
  const accion = useAccion()
  const [link, setLink] = useState<{ para: string; url: string } | null>(null)
  const [copiado, setCopiado] = useState(false)
  const invitar = (para: string, pedido: object) => accion.correr(async () => {
    const { token } = await radar<{ token: string }>('invitar', pedido)
    setCopiado(false)
    setLink({ para, url: `${location.origin}${location.pathname}#/activar/${token}` })
  })
  return <>
    <h1>Equipo</h1>
    <Error_>{accion.error || error}</Error_>
    {link && <div className="aviso">
      <p>Mandale este link a <b>{link.para}</b>. Sirve una sola vez y vence en 7 días.</p>
      <input readOnly value={link.url} aria-label="Link de acceso" onFocus={e => e.target.select()} />
      <button onClick={() => navigator.clipboard.writeText(link.url).then(() => setCopiado(true))}>{copiado ? 'Copiado' : 'Copiar'}</button>
    </div>}
    <section>
      <h2>Sumar a alguien</h2>
      <form className="enlinea" onSubmit={e => { const f = e.currentTarget, v = valores(e); invitar(v.nombre, v).then(ok => ok && f.reset()) }}>
        <Campo etiqueta="Nombre" name="nombre" required maxLength={120} />
        <label className="campo"><span>Rol</span><select name="rol"><option value="asesor">Asesor</option><option value="admin">Administrador</option></select></label>
        <button className="primario" disabled={accion.ocupado}>Crear link</button>
      </form>
      <p className="suave chico">El asesor trabaja con clientes e informes. El administrador, además, maneja el equipo y puede borrar clientes.</p>
    </section>
    <ul className="lista">
      {datos?.map(p => <li key={p.id} className="fila">
        <span className="nombre"><b>{p.nombre}</b><small>{p.email} · {p.rol === 'admin' ? 'Administrador' : 'Asesor'}{p.activo ? '' : ' · Sin acceso'}</small></span>
        {p.activo && <button onClick={() => invitar(p.nombre, { usuario_id: p.id })} disabled={accion.ocupado}>Link para cambiar contraseña</button>}
        {p.id !== yo && <button onClick={() => accion.correr(async () => { await radar('cambiar_acceso', { usuario_id: p.id, activo: !p.activo }); await recargar() })} disabled={accion.ocupado}>{p.activo ? 'Quitar acceso' : 'Dar acceso'}</button>}
      </li>)}
    </ul>
  </>
}
