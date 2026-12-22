// ---------- Uso en el nodo "Perfil, mejoras y pool" ----------
const base = $('Preparar pedido').first().json;
const lect = $('Armar lectura').all();
const lista = [];
$input.all().forEach((r, i) => {
  const L = (lect[i] || {}).json || {};
  let d = null;
  try {
    const t = r.json.candidates[0].content.parts.map(p => p.text || '').join('');
    d = JSON.parse(t.replace(/^\s*```(json)?/, '').replace(/```\s*$/, '').trim());
  } catch (e) { d = null; }
  // El LLM devuelve {facturas: [...]}; se aceptan también un objeto suelto o una lista
  let fs = !d ? [] : Array.isArray(d) ? d : Array.isArray(d.facturas) ? d.facturas : [d];
  fs = fs.filter(x => x && typeof x === 'object' && Object.keys(x).length);
  if (!fs.length) { lista.push({ archivo: L.archivo, link: L.link, leida: false, datos: {} }); return; }
  fs.forEach((x, j) => lista.push({ archivo: L.archivo + (fs.length > 1 ? ' · ' + (j + 1) + '/' + fs.length : ''), link: L.link, leida: true, datos: x }));
});
const R = analizar(lista, base.cliente);
R.run_id = base.run_id; R.recibido = base.recibido; R.ms = Date.now() - base.t0;
const fecha = new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });
const html = informeHTML(R, fecha);
const nombre = 'Radar Energetico - ' + String(R.cliente || 'cliente').replace(/[\\/:*?"<>|]/g, '').slice(0, 80) + ' - ' + base.recibido.slice(0, 10) + '.html';
const bin = await this.helpers.prepareBinaryData(Buffer.from(html, 'utf8'), nombre, 'text/html');
const elec = R.suministros.filter(s => s.pool);
const principal = elec.sort((a, b) => b.perfil.demanda_maxima_kw - a.perfil.demanda_maxima_kw)[0];
const fila = {
  run_id: R.run_id, recibido: R.recibido, cliente: R.cliente, cuit: R.cuit, carpeta: base.carpeta,
  facturas: R.resumen.facturas_analizadas, suministros: R.resumen.suministros, demanda_kw: R.resumen.demanda_total_kw,
  importe_anual: R.resumen.importe_anual, ahorro_mejoras: R.resumen.ahorro_mejoras_anual, ahorro_pool: R.resumen.ahorro_pool_anual,
  ahorro_total: R.resumen.ahorro_total_anual, recupero_unico: R.resumen.recupero_unico,
  pool: principal ? principal.pool.nombre : '', elegibilidad: principal ? principal.pool.elegibilidad : '', estado: R.estado, ms: R.ms
};
return [{ json: { resultado: R, nombre, folderId: base.folderId, fila }, binary: { data: bin } }];
