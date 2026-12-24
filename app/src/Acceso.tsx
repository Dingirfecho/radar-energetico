import type { ReactNode } from 'react'
import { radar, sb } from './api'
import { Campo, Error_, useAccion, useDatos, valores } from './ui'

function Tarjeta({ children }: { children: ReactNode }) {
  return <main className="acceso"><div className="tarjeta">
    <img src="./icono.svg" alt="" width="56" height="56" />
    <h1>Radar Energético</h1><p className="suave">Eticorp</p>
    {children}
  </div></main>
}

async function entrar(email: string, password: string) {
  const { error } = await sb.auth.signInWithPassword({ email, password })
  if (error) throw new Error(error.code === 'invalid_credentials' ? 'El mail o la contraseña no coinciden' : 'No pudimos entrar: ' + error.message)
}

export function Entrar() {
  const { ocupado, error, correr } = useAccion()
  return <Tarjeta>
    <form onSubmit={e => { const v = valores(e); correr(() => entrar(v.email, v.clave)) }}>
      <Campo etiqueta="Mail" name="email" type="email" autoComplete="username" required />
      <Campo etiqueta="Contraseña" name="clave" type="password" autoComplete="current-password" required />
      <Error_>{error}</Error_>
      <button className="primario" disabled={ocupado}>{ocupado ? 'Entrando…' : 'Entrar'}</button>
    </form>
    <p className="suave chico">¿No tenés cuenta u olvidaste la contraseña? Pedile un link a un administrador.</p>
  </Tarjeta>
}

export function Activar({ token }: { token: string }) {
  const { datos, error: vencido } = useDatos(() => radar<{ nombre: string; email: string | null }>('ver_invitacion', { token }), [token])
  const { ocupado, error, correr } = useAccion()
  if (vencido) return <Tarjeta><Error_>{vencido}</Error_><a href="#/">Ir a la entrada</a></Tarjeta>
  if (!datos) return <Tarjeta><p>Cargando…</p></Tarjeta>
  return <Tarjeta>
    <p>Hola, {datos.nombre}. {datos.email ? 'Elegí tu nueva contraseña.' : 'Elegí con qué mail y contraseña vas a entrar.'}</p>
    <form onSubmit={e => {
      const v = valores(e)
      correr(async () => {
        if (v.clave !== v.clave2) throw new Error('Las contraseñas no coinciden')
        const { email } = await radar<{ email: string }>('activar', { token, email: v.email, clave: v.clave })
        await entrar(email, v.clave)
        location.hash = '#/'
      })
    }}>
      <Campo etiqueta="Mail" name="email" type="email" autoComplete="username" required defaultValue={datos.email ?? ''} readOnly={!!datos.email} />
      <Campo etiqueta="Contraseña (10 caracteres o más)" name="clave" type="password" minLength={10} autoComplete="new-password" required />
      <Campo etiqueta="Repetí la contraseña" name="clave2" type="password" autoComplete="new-password" required />
      <Error_>{error}</Error_>
      <button className="primario" disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar y entrar'}</button>
    </form>
  </Tarjeta>
}
