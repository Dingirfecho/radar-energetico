import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { sb, type MiEstado, type Perfil } from './api'
import { Activar, Entrar, Registro } from './Acceso'
import { Clientes } from './Clientes'
import { FichaCliente } from './FichaCliente'
import { Informe } from './Informe'
import { Equipo } from './Equipo'
import { Portal } from './Portal'
import { Error_ } from './ui'

function useRuta() {
  const leer = () => location.hash.replace(/^#\/?/, '').split('/')
  const [ruta, setRuta] = useState(leer)
  useEffect(() => {
    const f = () => { setRuta(leer()); scrollTo(0, 0) }
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  return ruta
}

export function App() {
  const [pagina, id] = useRuta()
  const [sesion, setSesion] = useState<Session | null>()
  const [perfil, setPerfil] = useState<Perfil | null>()
  const [cliente, setCliente] = useState<MiEstado | null>()
  const [error, setError] = useState('')

  useEffect(() => {
    const { data } = sb.auth.onAuthStateChange((_, s) => setSesion(s))
    return () => data.subscription.unsubscribe()
  }, [])
  const uid = sesion?.user.id
  useEffect(() => {
    setPerfil(undefined); setCliente(undefined); setError('')
    if (!uid) return
    let vivo = true
    const cargar = async () => {
      const p = await sb.from('perfiles').select('*').eq('id', uid).maybeSingle()
      const c = !p.error && !p.data ? await sb.rpc('mi_estado') : null
      if (!vivo) return
      if (p.error || c?.error) return setError('No pudimos cargar tu cuenta. Revisá la conexión y recargá la página.')
      setCliente(c?.data as MiEstado ?? null); setPerfil(p.data)
    }
    cargar()
    return () => { vivo = false }
  }, [uid])

  if (pagina === 'activar') return <Activar token={id ?? ''} />
  if (sesion === undefined) return null
  if (!sesion) return pagina === 'registro' ? <Registro /> : <Entrar />
  if (error) return <main><Error_>{error}</Error_></main>
  if (perfil === undefined) return <p className="cargando">Cargando…</p>
  if (cliente) return <Portal key={cliente.cliente_id} inicial={cliente} />
  if (!perfil?.activo) {
    return <main><Error_>Tu cuenta no tiene acceso al Radar. Pedíselo a un administrador.</Error_>
      <button onClick={() => sb.auth.signOut()}>Salir</button></main>
  }

  return <>
    <nav>
      <a href="#/" className="marca"><b>Radar Energético</b> <span>Eticorp</span></a>
      <a href="#/" aria-current={pagina !== 'equipo' ? 'page' : undefined}>Clientes</a>
      {perfil.rol === 'admin' && <a href="#/equipo" aria-current={pagina === 'equipo' ? 'page' : undefined}>Equipo</a>}
      <button className="plano" onClick={() => sb.auth.signOut()}>Salir</button>
    </nav>
    <main>
      {pagina === 'cliente' && id ? <FichaCliente key={id} id={id} esAdmin={perfil.rol === 'admin'} />
        : pagina === 'informe' && id ? <Informe key={id} id={id} />
        : pagina === 'equipo' && perfil.rol === 'admin' ? <Equipo yo={perfil.id} />
        : <Clientes />}
    </main>
  </>
}
