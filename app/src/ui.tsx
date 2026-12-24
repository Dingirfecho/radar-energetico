import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'

export function Error_({ children }: { children: ReactNode }) {
  return children ? <p className="aviso error" role="alert">{children}</p> : null
}

/** Carga datos al entrar y permite volver a pedirlos. */
export function useDatos<T>(cargar: () => Promise<T>, claves: unknown[]) {
  const [datos, setDatos] = useState<T>()
  const [error, setError] = useState('')
  const vez = useRef(0)
  const recargar = useCallback(async () => {
    const esta = ++vez.current
    try {
      const d = await cargar()
      if (esta === vez.current) { setDatos(d); setError('') }
    } catch (e) {
      if (esta === vez.current) setError((e as Error).message)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, claves)
  useEffect(() => { setDatos(undefined); recargar(); return () => { vez.current++ } }, [recargar])
  return { datos, error, recargar }
}

/** Corre una acción mostrando que está en marcha y el error si falla. */
export function useAccion() {
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const correr = async (f: () => Promise<unknown>) => {
    setOcupado(true); setError('')
    try { await f(); return true } catch (e) { setError((e as Error).message); return false } finally { setOcupado(false) }
  }
  return { ocupado, error, correr }
}

export function Dialogo({ titulo, cerrar, children }: { titulo: string; cerrar: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} onClose={cerrar} aria-label={titulo}>
      <header><h2>{titulo}</h2><button className="plano" onClick={() => ref.current?.close()} aria-label="Cerrar">✕</button></header>
      {children}
    </dialog>
  )
}

export function Campo({ etiqueta, ...p }: { etiqueta: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return <label className="campo"><span>{etiqueta}</span><input {...p} /></label>
}

/** Valores de un formulario como texto. */
export function valores(e: FormEvent<HTMLFormElement>) {
  e.preventDefault()
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
}
