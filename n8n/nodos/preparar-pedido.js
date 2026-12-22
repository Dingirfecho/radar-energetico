// Nodo "Preparar pedido": toma el link (o el id) de la carpeta de Drive y arma la búsqueda.
// Entra por el webhook (JSON en body) o por el formulario (campos sueltos).
const j = $input.first().json || {};
const b = j.body || { cliente: j.cliente || j['Cliente'], carpeta: j.carpeta || j['Link de la carpeta de Drive'], email: j.email };
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);
const raw = clip(b.carpeta || b.carpeta_drive || b.folder || '', 400).trim();
const m = raw.match(/folders\/([A-Za-z0-9_-]{10,})/) || raw.match(/[?&]id=([A-Za-z0-9_-]{10,})/) || raw.match(/^([A-Za-z0-9_-]{10,})$/);
const folderId = m ? m[1] : '';
return [{ json: {
  run_id: 'RE-' + $execution.id, t0: Date.now(), recibido: new Date().toISOString(),
  cliente: clip(b.cliente, 120), email: clip(b.email, 120), carpeta: raw, folderId,
  query: folderId ? "'" + folderId + "' in parents and trashed = false and (mimeType = 'application/pdf' or mimeType contains 'image/')" : ''
} }];
