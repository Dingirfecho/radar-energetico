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
    <p>¿Tu empresa todavía no tiene cuenta? <a href="#/registro">Registrala gratis</a></p>
    <p className="suave chico">¿Olvidaste la contraseña? Escribinos a <a href="mailto:info@eticorp.com.ar">info@eticorp.com.ar</a> y te mandamos un link para cambiarla.</p>
  </Tarjeta>
}

export function Registro() {
  const { ocupado, error, correr } = useAccion()
  return <Tarjeta>
    <p>Subí tus facturas de luz y gas y te decimos desde cuánto podés ahorrar por año. Es gratis.</p>
    <form onSubmit={e => {
      const v = valores(e)
      correr(async () => {
        const { email } = await radar<{ email: string }>('registrar', v)
        await entrar(email, v.clave)
        location.hash = '#/'
      })
    }}>
      <Campo etiqueta="Empresa" name="empresa" autoComplete="organization" maxLength={120} required />
      <Campo etiqueta="CUIT (opcional)" name="cuit" inputMode="numeric" maxLength={20} />
      <Campo etiqueta="Tu nombre" name="nombre" autoComplete="name" maxLength={120} required />
      <Campo etiqueta="Teléfono, con código de área" name="telefono" type="tel" autoComplete="tel" maxLength={40} required />
      <Campo etiqueta="Mail" name="email" type="email" autoComplete="username" maxLength={200} required />
      <Campo etiqueta="Contraseña (10 caracteres o más)" name="clave" type="password" minLength={10} autoComplete="new-password" required />
      <div className="trampa" aria-hidden="true"><Campo etiqueta="Sitio web" name="web" tabIndex={-1} autoComplete="off" /></div>
      <Error_>{error}</Error_>
      <p className="suave chico">Al crear la cuenta aceptás que Eticorp analice tus facturas y te llame para contarte el plan.</p>
      <button className="primario" disabled={ocupado}>{ocupado ? 'Creando la cuenta…' : 'Crear cuenta'}</button>
    </form>
    <p>¿Ya tenés cuenta? <a href="#/">Entrá</a></p>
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
