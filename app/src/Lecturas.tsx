import { useState } from 'react'
import { pedir, sb, type Archivo, type Datos, type Lectura } from './api'
import { Error_, useAccion, valores } from './ui'

const UMBRAL = 0.75 // mismo umbral que el motor (PARAM.umbral_conf)
const CAMPOS: [string, string, 'texto' | 'numero'][] = [
  ['mes_referencia', 'Mes (AAAA-MM)', 'texto'], ['distribuidora', 'Distribuidora', 'texto'], ['punto_suministro', 'Nro. de suministro', 'texto'],
  ['tarifa', 'Tarifa', 'texto'], ['dias', 'Días del período', 'numero'], ['importe_total', 'Importe total ($)', 'numero'],
  ['energia_kwh_total', 'Energía (kWh)', 'numero'], ['energia_pico_kwh', 'Pico (kWh)', 'numero'], ['energia_valle_kwh', 'Valle (kWh)', 'numero'],
  ['energia_resto_kwh', 'Resto (kWh)', 'numero'], ['cargo_energia_total', 'Cargo por energía ($)', 'numero'],
  ['potencia_contratada_kw', 'Potencia contratada (kW)', 'numero'], ['potencia_registrada_kw', 'Potencia registrada (kW)', 'numero'],
  ['cargo_potencia_total', 'Cargo por potencia ($)', 'numero'], ['cos_phi', 'Coseno fi', 'numero'],
  ['recargo_factor_potencia', 'Recargo por reactiva ($)', 'numero'], ['recargo_exceso_potencia', 'Recargo por exceso de potencia ($)', 'numero'],
  ['consumo_m3', 'Consumo de gas (m³)', 'numero'],
]
const confianza = (l: Lectura) => Number({ ...l.datos, ...l.correcciones }.confianza) || 0
export const porRevisar = (l: Lectura) => confianza(l) < UMBRAL

/** Acepta 1234,5 · 1.234,5 · 1234.5 */
function aNumero(s: string) {
  const t = s.trim()
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t)
  if (!Number.isFinite(n)) throw new Error(`"${s}" no es un número`)
  return n
}
const mostrar = (v: Datos[string] | undefined) => v == null ? '' : typeof v === 'number' ? String(v).replace('.', ',') : String(v)

function Factura({ l, guardado }: { l: Lectura; guardado: () => Promise<void> }) {
  const { ocupado, error, correr } = useAccion()
  const [ok, setOk] = useState(false)
  const actual = { ...l.datos, ...l.correcciones }
  return <form className="lectura" onChange={() => setOk(false)} onSubmit={async e => {
    const v = valores(e)
    setOk(await correr(async () => {
      const cambios: Datos = { ...l.correcciones }
      for (const [k, , tipo] of CAMPOS) {
        const t = v[k].trim()
        if (t === mostrar(actual[k])) continue
        const nuevo = !t ? null : tipo === 'numero' ? aNumero(t) : t
        if (nuevo === (l.datos[k] ?? null)) delete cambios[k]
        else cambios[k] = nuevo
      }
      // Una factura revisada por una persona entra al análisis aunque el LLM dudara
      cambios.confianza = 1
      const { error } = await sb.rpc('corregir_lectura', { lectura: l.id, cambios })
      if (error) throw new Error(error.message)
      await guardado()
    }))
  }}>
    <h3>{mostrar(actual.mes_referencia) || 'Sin mes'} · {mostrar(actual.distribuidora) || 'Sin distribuidora'} {porRevisar(l) && <span className="chip duda">Lectura dudosa</span>}{l.corregida && <span className="chip bien">Revisada</span>}</h3>
    <div className="campos">
      {CAMPOS.map(([k, etiqueta, tipo]) => <label key={k} className={'campo' + (k in l.correcciones ? ' corregido' : '')}>
        <span>{etiqueta}</span><input name={k} defaultValue={mostrar(actual[k])} inputMode={tipo === 'numero' ? 'decimal' : undefined} />
      </label>)}
    </div>
    <Error_>{error}</Error_>
    <button className="primario" disabled={ocupado}>{ok ? 'Guardada' : 'Guardar como revisada'}</button>
  </form>
}

export function Lecturas({ archivo, guardado }: { archivo: Archivo; guardado: () => Promise<void> }) {
  const { error, correr } = useAccion()
  const abrir = () => {
    const w = open('', '_blank') // se abre antes de pedir el link: si no, el navegador lo bloquea
    correr(async () => {
      try {
        const { signedUrl } = await pedir(sb.storage.from('facturas').createSignedUrl(archivo.ruta, 300))
        if (w) w.location.href = signedUrl; else location.href = signedUrl
      } catch (e) { w?.close(); throw e }
    })
  }
  return <>
    <p>Compará con el original y corregí lo que esté mal. Los cambios entran en el próximo informe. <button className="enlace" onClick={abrir}>Ver original</button></p>
    <Error_>{error}</Error_>
    {archivo.lecturas.map(l => <Factura key={l.id} l={l} guardado={guardado} />)}
  </>
}
