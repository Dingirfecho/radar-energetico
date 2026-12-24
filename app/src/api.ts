import { createClient } from '@supabase/supabase-js'

export const URL_BASE = import.meta.env.VITE_SUPABASE_URL as string
export const sb = createClient(URL_BASE, import.meta.env.VITE_SUPABASE_KEY as string)

export type Perfil = { id: string; nombre: string; email: string; rol: 'admin' | 'asesor'; activo: boolean }
export type Cliente = { id: string; nombre: string; cuit: string | null; contacto: string | null; notas: string | null
  telefono: string | null; email: string | null; origen: 'equipo' | 'web' }
export type Datos = Record<string, string | number | boolean | null>
export type Lectura = { id: string; orden: number; datos: Datos; correcciones: Datos; corregida: string | null }
export type Archivo = {
  id: string; nombre: string; ruta: string; mime: string; estado: 'pendiente' | 'leida' | 'error'; error: string | null; lecturas: Lectura[]
}
export type Resumen = {
  facturas_analizadas: number; facturas_recibidas: number; suministros: number; importe_anual: number
  ahorro_ofrecido_anual: number; pct_ofrecido: number
}
export type Analisis = {
  id: string; estado: 'en_cola' | 'leyendo' | 'listo' | 'error'; mensaje: string | null; ronda: number
  creado: string; actualizado: string; aprobado: string | null; resumen: Resumen | null
}
export const COLUMNAS_ANALISIS = 'id, estado, mensaje, ronda, creado, actualizado, aprobado, resumen:resultado->resumen'

/** Lo que ve un cliente que se registró solo. */
export type MiEstado = {
  cliente_id: string; empresa: string; nombre: string
  archivos: { id: string; nombre: string; ruta: string; estado: Archivo['estado'] }[]
  analisis: Pick<Analisis, 'estado' | 'actualizado'> | null
  listo: { creado: string; ahorro_desde: number | null; ahorro_hasta: number | null; solar: boolean; pool: boolean } | null
}

/** Un análisis que no avanza en 16 minutos se da por caído: la base deja pedir otro. */
export const enCurso = (a?: Pick<Analisis, 'estado' | 'actualizado'> | null) =>
  !!a && (a.estado === 'en_cola' || a.estado === 'leyendo') && Date.now() - Date.parse(a.actualizado) < 16 * 60e3

/** Devuelve los datos de una consulta o lanza el error con un texto para mostrar. */
export async function pedir<T>(q: PromiseLike<{ data: T; error: { message: string; code?: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await q
  if (error) throw new Error(error.code === '42501' ? 'No tenés permiso para hacer esto' : error.message)
  return data as NonNullable<T>
}

/** Llama a la función "radar" del servidor. */
export async function radar<T>(accion: string, datos: object = {}): Promise<T> {
  const { data } = await sb.auth.getSession()
  const headers: Record<string, string> = { 'Content-Type': 'application/json', apikey: import.meta.env.VITE_SUPABASE_KEY }
  if (data.session) headers.Authorization = `Bearer ${data.session.access_token}`
  const r = await fetch(`${URL_BASE}/functions/v1/radar`, { method: 'POST', headers, body: JSON.stringify({ accion, ...datos }) })
    .catch(() => { throw new Error('No hay conexión. Probá de nuevo.') })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || 'Error del servidor')
  return j
}

const TIPOS: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif',
}
export const ACEPTA = Object.keys(TIPOS).map(e => '.' + e).join(',')

/** Sube un archivo y lo registra. Devuelve el motivo si no se pudo. */
export async function subir(cliente: string, f: File): Promise<string | null> {
  const mime = TIPOS[f.name.split('.').pop()!.toLowerCase()]
  if (!mime) return `${f.name}: solo PDF o fotos`
  if (f.size > 14 * 1024 * 1024) return `${f.name}: pesa más de 14 MB`
  const id = crypto.randomUUID()
  const ruta = `${cliente}/${id}`
  const { error } = await sb.storage.from('facturas').upload(ruta, new Blob([f], { type: mime }), { contentType: mime })
  if (error) return `${f.name}: ${/row-level security/.test(error.message) ? 'llegaste al máximo de archivos' : error.message}`
  const { error: e2 } = await sb.from('archivos').insert({ id, cliente_id: cliente, nombre: f.name, ruta, mime, tamano: f.size })
  if (e2) {
    await sb.storage.from('facturas').remove([ruta])
    return `${f.name}: ${e2.message}`
  }
  return null
}

export const pesos = (n: number) => '$ ' + Math.round(n || 0).toLocaleString('es-AR')
export const fecha = (s: string) =>
  new Date(s).toLocaleString('es-AR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
