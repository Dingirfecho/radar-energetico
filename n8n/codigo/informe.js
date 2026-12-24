// Radar Energético · informe HTML con la marca Eticorp
// Recibe el resultado de analizar() y devuelve una página HTML autocontenida
// que el workflow guarda en la misma carpeta de Drive del cliente.

function informeHTML(R, fecha) {
  var esc = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var $ = function (x) { return '$ ' + Number(x || 0).toLocaleString('es-AR', { maximumFractionDigits: 0 }); };
  var n = function (x, d) { return Number(x || 0).toLocaleString('es-AR', { maximumFractionDigits: d || 0 }); };
  var pct = function (x) { return Math.round((x || 0) * 100) + '%'; };
  var COL = { verano: '#E8833A', otoño: '#7A8CA8', invierno: '#214478', primavera: '#4FA37B' };

  function grafico(meses, clave, unidad) {
    var W = 720, H = 220, pad = 34, bw = Math.min(56, Math.max(10, Math.floor((W - pad * 2) / meses.length) - 8));
    var max = Math.max.apply(null, meses.map(function (m) { return m[clave] || 0; })) || 1;
    var kwMax = Math.max.apply(null, meses.map(function (m) { return m.kw || 0; })) || 1;
    var barras = meses.map(function (m, i) {
      var h = Math.round((m[clave] || 0) / max * (H - 60)), x = pad + i * (bw + 8), y = H - 30 - h;
      return '<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + h + '" rx="3" fill="' + COL[m.estacion] + '"><title>' + esc(m.etiqueta) + ': ' + n(m[clave]) + ' ' + unidad + '</title></rect>' +
        '<text x="' + (x + bw / 2) + '" y="' + (H - 12) + '" font-size="10" text-anchor="middle" fill="#55607A">' + esc(m.etiqueta) + '</text>';
    }).join('');
    var linea = clave === 'kwh' && meses.some(function (m) { return m.kw; }) ? '<polyline fill="none" stroke="#0F148A" stroke-width="2" points="' + meses.map(function (m, i) { return (pad + i * (bw + 8) + bw / 2) + ',' + (H - 30 - Math.round((m.kw || 0) / kwMax * (H - 60))); }).join(' ') + '"/>' : '';
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Consumo mensual">' + barras + linea + '</svg>' +
      '<p class="ley"><span style="background:#E8833A"></span>verano <span style="background:#7A8CA8"></span>otoño <span style="background:#214478"></span>invierno <span style="background:#4FA37B"></span>primavera' + (linea ? ' &nbsp;<b style="color:#0F148A">—</b> demanda máxima (kW)' : '') + '</p>';
  }

  var r = R.resumen;
  var bloques = R.suministros.map(function (s) {
    var p = s.perfil, e = p.estacionalidad || {};
    var kpis = s.servicio === 'gas'
      ? '<div class="kpi"><b>' + n(p.consumo_anual_m3) + ' m³</b><span>consumo anual</span></div><div class="kpi"><b>' + $(p.importe_anual) + '</b><span>gasto anual</span></div><div class="kpi"><b>' + esc(e.tipo) + '</b><span>estacionalidad</span></div>'
      : '<div class="kpi"><b>' + n(p.consumo_anual_mwh, 1) + ' MWh</b><span>consumo anual' + (p.anualizado ? ' (proyectado)' : '') + '</span></div>' +
        '<div class="kpi"><b>' + n(p.demanda_maxima_kw) + ' kW</b><span>demanda máxima · ' + (p.potencia_contratada_kw > 0 ? 'contrata ' + n(p.potencia_contratada_kw) + ' kW' : 'contratada: sin dato') + '</span></div>' +
        '<div class="kpi"><b>' + $(p.importe_anual) + '</b><span>gasto anual · ' + $(p.precio_medio_kwh) + '/kWh</span></div>' +
        '<div class="kpi"><b>' + n(p.factor_carga, 2) + '</b><span>factor de carga</span></div>';
    var franjas = p.franjas ? '<p><b>Franjas horarias:</b> pico ' + pct(p.franjas.pico) + ' · valle ' + pct(p.franjas.valle) + ' · resto ' + pct(p.franjas.resto) + (p.bandas_corregidas ? '. La factura trae cruzadas las bandas valle y resto: a confirmar con la distribuidora' : '') + '</p>' : '';
    var tend = p.tendencia_precio != null ? '<p><b>Precio por kWh:</b> ' + (p.tendencia_precio >= 0 ? 'subió ' : 'bajó ') + pct(Math.abs(p.tendencia_precio)) + ' entre el inicio y el final del período.</p>' : '';
    var est = '<p><b>Estacionalidad:</b> ' + esc(e.tipo) + (e.mes_pico && e.amplitud >= 1.05 ? '. Mes más alto: ' + esc(e.mes_pico) + '; más bajo: ' + esc(e.mes_valle) + '.' : '') + '</p>';
    var mej = s.mejoras.length ? '<table><tr><th>Mejora</th><th>Qué vimos</th><th>Qué hacer</th><th>Ahorro anual</th><th>Inversión</th></tr>' + s.mejoras.map(function (m) {
      return '<tr><td><b>' + esc(m.titulo) + '</b><br><small>' + esc(m.palanca) + ' · ' + esc(m.plazo) + '</small></td><td>' + esc(m.detalle) + '</td><td>' + esc(m.accion) + '</td><td class="num">' + (m.recupero_unico ? $(m.recupero_unico) + '<br><small>recupero único</small>' : $(m.ahorro_anual)) + '</td><td>' + esc(m.inversion) + '</td></tr>';
    }).join('') + '</table>' : '<p>No encontramos mejoras en las facturas de este suministro.</p>';
    var pool = s.pool ? '<div class="pool ' + (s.pool.elegibilidad === 'Elegible' ? 'ok' : '') + '"><h3>' + (s.pool.elegibilidad === 'Elegible' ? 'Pool recomendado: ' : 'Pool que mejor calza con su perfil: ') + esc(s.pool.nombre) + '</h3>' +
      '<p><b>' + esc(s.pool.elegibilidad) + '.</b> ' + esc(s.pool.motivo_elegibilidad) + '</p>' +
      '<p>' + esc(s.pool.por_que) + '</p>' +
      '<p>Volumen a contratar: <b>' + n(s.pool.volumen_contrato_mwh) + ' MWh/año</b> (bloque de ~' + n(s.pool.potencia_bloque_kw) + ' kW). Alternativa: ' + esc(s.pool.alternativa) + '.</p>' +
      (s.pool.ahorro_anual_estimado ? '<p>Ahorro estimado: <b>' + $(s.pool.ahorro_anual_estimado) + ' por año</b>. <small>' + esc(s.pool.supuesto) + '</small></p>' : '') +
      '<p class="puntajes">Ajuste del perfil: Base ' + s.pool.puntajes.base + ' · Renovable ' + s.pool.puntajes.renovable + ' · Mixto ' + s.pool.puntajes.mixto + ' (sobre 100)</p></div>' : '';
    var oferta = (s.ofertas || []).length ? '<div class="oferta"><h3>Qué le ofrece Eticorp</h3><table><tr><th>Oferta</th><th>Por qué</th><th>Próximo paso</th><th>Ahorro anual</th><th>Inversión</th></tr>' + s.ofertas.map(function (o) {
      return '<tr><td><b>' + esc(o.titulo) + '</b><br><small>' + esc(o.tipo) + '</small></td><td>' + esc(o.detalle) + (o.supuesto ? '<br><small>' + esc(o.supuesto) + '</small>' : '') + '</td><td>' + esc(o.accion) + '</td><td class="num">' + (o.ahorro_anual ? $(o.ahorro_anual) : '<small>a definir</small>') + '</td><td>' + esc(o.inversion) + '</td></tr>';
    }).join('') + '</table></div>' : '';
    return '<section><h2>' + (s.servicio === 'gas' ? 'Gas' : 'Electricidad') + ' · suministro ' + esc(s.suministro) + '</h2><p class="sub">' + esc(s.distribuidora) + ' · tarifa ' + esc(p.tarifa) + ' · ' + p.meses_analizados + ' meses analizados</p>' +
      '<div class="kpis">' + kpis + '</div>' + grafico(p.meses, s.servicio === 'gas' ? 'm3' : 'kwh', s.servicio === 'gas' ? 'm³' : 'kWh') + est + franjas + tend +
      '<h3>Plan de ahorro</h3>' + mej + pool + oferta + '</section>';
  }).join('');

  var avisos = '';
  if (R.a_revisar.length || R.duplicadas.length) {
    avisos = '<section class="avisos"><h2>Para revisar</h2><ul>' +
      R.a_revisar.map(function (a) { return '<li>' + esc(a.archivo) + ': ' + esc(a.motivo) + '</li>'; }).join('') +
      R.duplicadas.map(function (d) { return '<li>' + esc(d.archivo) + ' repite el mes ' + esc(d.mes) + ' de ' + esc(d.igual_a) + (d.mismo_importe ? ' (mismo importe: posible archivo repetido)' : ' (importe distinto: posible cobro duplicado, reclamar)') + '</li>'; }).join('') + '</ul></section>';
  }

  return '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Radar Energético · ' + esc(R.cliente) + '</title>' +
    '<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@600;700&family=Open+Sans:wght@400;600&display=swap" rel="stylesheet">' +
    '<style>body{margin:0;background:#F4F6FA;color:#16213A;font:15px/1.5 "Open Sans",Arial,sans-serif}main{max-width:980px;margin:0 auto;padding:32px 24px}' +
    'header{background:#214478;color:#FBFBF8;padding:28px 32px;border-radius:16px}header h1{font:700 30px Montserrat,Arial;margin:0 0 4px}header p{margin:0;color:#C9D6EA}' +
    'h2,h3{font-family:Montserrat,Arial;color:#0F148A}h2{margin:0 0 4px}.sub{color:#55607A;margin:0 0 16px}section{background:#fff;border:1px solid #D5DDEA;border-radius:16px;padding:24px 28px;margin-top:20px}' +
    '.kpis{display:flex;flex-wrap:wrap;gap:12px;margin-bottom:12px}.kpi{flex:1;min-width:150px;background:#F4F6FA;border-radius:12px;padding:12px 16px}.kpi b{display:block;font:700 20px Montserrat,Arial;color:#16213A}.kpi span{color:#55607A;font-size:13px}' +
    '.total{display:flex;flex-wrap:wrap;gap:12px;margin-top:20px}.total .kpi{background:#fff;border:1px solid #D5DDEA}.total .kpi.big b{color:#0F148A;font-size:26px}' +
    'table{width:100%;border-collapse:collapse;font-size:14px}th{background:#214478;color:#fff;text-align:left;padding:8px}td{border-bottom:1px solid #E3E8F1;padding:8px;vertical-align:top}td.num{white-space:nowrap;font-weight:600}' +
    '.pool{margin-top:18px;border-left:6px solid #7A8CA8;background:#F4F6FA;border-radius:10px;padding:14px 18px}.pool.ok{border-color:#4FA37B}.pool h3{margin:0 0 6px}.puntajes{color:#55607A;font-size:13px}' +
    '.ley{font-size:12px;color:#55607A}.ley span{display:inline-block;width:10px;height:10px;border-radius:2px;margin:0 4px 0 10px}.avisos{border-color:#F2B544}.oferta{margin-top:18px;border:2px solid #0F148A;border-radius:12px;padding:14px 18px}.oferta h3{margin:0 0 8px}footer{color:#55607A;font-size:13px;margin:28px 0;text-align:center}small{color:#55607A}</style></head><body><main>' +
    '<header><h1>Radar Energético</h1><p>' + esc(R.cliente) + (R.cuit ? ' · CUIT ' + esc(R.cuit) : '') + ' · ' + esc(fecha || '') + '</p></header>' +
    '<div class="total">' + (r.ahorro_ofrecido_anual > 0
      ? '<div class="kpi big"><b>' + $(r.ahorro_ofrecido_anual) + '</b><span>ahorro anual que le ofrece Eticorp (' + n(r.pct_ofrecido, 1) + '% del gasto)' + (r.ahorro_solar_anual ? ', con y sin inversión' : '') + '</span></div>'
      : '<div class="kpi big"><b>' + r.ofertas + ' propuesta' + (r.ofertas === 1 ? '' : 's') + '</b><span>de Eticorp para este cliente; el ahorro se calcula con los datos que faltan</span></div>') +
    (r.ahorro_mejoras_anual ? '<div class="kpi"><b>' + $(r.ahorro_mejoras_anual) + '</b><span>mejoras en la factura (sin inversión o con inversión baja)</span></div>' : '') +
    (r.ahorro_pool_anual ? '<div class="kpi"><b>' + $(r.ahorro_pool_anual) + '</b><span>pool de energía</span></div>' : '') +
    (r.ahorro_solar_anual && r.ahorro_solar_anual !== r.ahorro_ofrecido_anual ? '<div class="kpi"><b>' + $(r.ahorro_solar_anual) + '</b><span>con generación solar (requiere inversión)</span></div>' : '') +
    (r.recupero_unico ? '<div class="kpi"><b>' + $(r.recupero_unico) + '</b><span>a reclamar por errores (único)</span></div>' : '') +
    '<div class="kpi"><b>' + r.facturas_analizadas + ' de ' + r.facturas_recibidas + '</b><span>facturas analizadas · ' + r.suministros + ' suministro(s)</span></div></div>' +
    bloques + avisos +
    '<footer>Eticorp · Negocios de calidad, al precio justo y para siempre · (011) 3535 4931 · info@eticorp.com.ar<br>Estimaciones con precios y umbrales de referencia, a confirmar con la distribuidora y las cotizaciones del pool.</footer></main></body></html>';
}

if (typeof module !== 'undefined') module.exports = { informeHTML: informeHTML };
