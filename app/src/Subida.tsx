import { useRef, useState } from 'react'
import { ACEPTA, subir } from './api'
import { Error_ } from './ui'

/** Botón y zona para soltar facturas. Sube de a tres y avisa cuáles no entraron. */
export function Subida({ cliente, cargadas, subiendo, listo }: {
  cliente: string; cargadas: string[]; subiendo: (si: boolean) => void; listo: () => void
}) {
  const [avance, setAvance] = useState<{ hechos: number; total: number } | null>(null)
  const [fallas, setFallas] = useState<string[]>([])
  const [encima, setEncima] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  async function agregar(lista: FileList | null) {
    if (!lista?.length || avance) return
    const nombres = new Set(cargadas)
    const malas: string[] = []
    const fs = [...lista].filter(f => { if (!nombres.has(f.name)) return nombres.add(f.name), true; malas.push(`${f.name}: ya estaba cargada`); return false })
    let hechos = 0
    setAvance({ hechos, total: fs.length }); subiendo(true)
    const cola = [...fs]
    await Promise.all([1, 2, 3].map(async () => {
      for (let f = cola.shift(); f; f = cola.shift()) {
        const e = await subir(cliente, f).catch(() => `${f!.name}: se cortó la conexión`)
        if (e) malas.push(e)
        setAvance({ hechos: ++hechos, total: fs.length })
      }
    }))
    setFallas(malas); setAvance(null); subiendo(false)
    if (input.current) input.current.value = ''
    listo()
  }

  return <>
    <div className={'soltar' + (encima ? ' encima' : '')}
      onDragOver={e => { e.preventDefault(); setEncima(true) }} onDragLeave={() => setEncima(false)}
      onDrop={e => { e.preventDefault(); setEncima(false); agregar(e.dataTransfer.files) }}>
      <button onClick={() => input.current!.click()} disabled={!!avance}>{avance ? `Subiendo ${avance.hechos} de ${avance.total}…` : 'Subir PDF o fotos'}</button>
      <small>Un PDF puede traer varias facturas. Hasta 14 MB por archivo.</small>
      <input ref={input} type="file" multiple accept={ACEPTA} hidden onChange={e => agregar(e.target.files)} />
    </div>
    {fallas.length > 0 && <Error_>{fallas.map(f => <span key={f} className="linea">{f}</span>)}</Error_>}
  </>
}
