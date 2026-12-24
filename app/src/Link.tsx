import { useState } from 'react'

/** Link de un solo uso para que alguien elija su contraseña. */
export function Link({ para, token }: { para: string; token: string }) {
  const [copiado, setCopiado] = useState('')
  const url = `${location.origin}${location.pathname}#/activar/${token}`
  return <div className="aviso">
    <p>Mandale este link a <b>{para}</b>. Sirve una sola vez y vence en 7 días.</p>
    <input readOnly value={url} aria-label="Link de acceso" onFocus={e => e.target.select()} />
    <button onClick={() => navigator.clipboard.writeText(url).then(() => setCopiado(url))}>{copiado === url ? 'Copiado' : 'Copiar'}</button>
  </div>
}
