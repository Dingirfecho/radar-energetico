// Radar Energético · motor de análisis (reglas fijas, sin LLM)
// Recibe las facturas ya leídas (un objeto por factura) y devuelve:
// perfil de consumo por punto de suministro, estacionalidad, mejoras con ahorro
// estimado y la recomendación de pool. Este mismo código va pegado en el nodo
// "Perfil, mejoras y pool" del workflow de n8n: si se cambia una regla, cambiarla en los dos lados.

var PARAM = {
  umbral_conf: 0.75,          // lectura por debajo de esto queda para revisar
  margen_potencia: 1.05,      // margen sobre la demanda máxima de los últimos 12 meses
  recargo_exceso: 1.5,        // el kW excedido se paga 1,5 veces el precio del kW contratado
  precio_kw_ref: 8500,        // $/kW-mes si la factura no trae el cargo unitario (referencia)
  cos_phi_min: 0.95,
  pico_max: 0.35,             // más de 35% del consumo en pico activa la palanca de horarios
  corrimiento: 0.20,          // se supone mover el 20% del consumo pico a valle
  recorte_pico: 0.10,         // gestión de demanda: meta de bajar 10% el pico en los meses más altos
  desvio_costo: 0.25,         // un mes con $/kWh de energía 25% sobre sus meses vecinos se marca para revisar
  umbral_gudi_kw: 300,        // compra directa en el MEM desde 300 kW por punto (Res. SE 400/2025)
  umbral_espera_kw: 100,      // entre 100 y 300 kW: lista de espera del pool
  // Generación distribuida (Ley 27.424): usuario-generador mediano hasta 300 kW, tope = potencia contratada
  horas_valle: 6,             // de 23 a 5 h
  solar_kwh_kwp: 1500,        // kWh por año por kWp instalado (conservador para el centro y norte del país)
  solar_cobertura: 0.6,       // la instalación cubre el 60% del consumo diurno (franja resto) para autoconsumir casi todo
  ugme_max_kw: 300,
  // Ahorro de referencia sobre el componente energía, a validar con cotizaciones reales
  pools: {
    base:      { nombre: 'Pool Base · contrato térmico a plazo (MEM)', ahorro_pct: 0.15 },
    renovable: { nombre: 'Pool Renovable · MATER (solar y eólica)', ahorro_pct: 0.10 },
    mixto:     { nombre: 'Pool Mixto estacional · base a plazo + picos al spot', ahorro_pct: 0.12 }
  }
};

var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
var ESTACION = { 12: 'verano', 1: 'verano', 2: 'verano', 3: 'otoño', 4: 'otoño', 5: 'otoño', 6: 'invierno', 7: 'invierno', 8: 'invierno', 9: 'primavera', 10: 'primavera', 11: 'primavera' };

function num(x) { var v = Number(x); return isFinite(v) ? v : 0; }
function r0(x) { return Math.round(x); }
function r2(x) { return Math.round(x * 100) / 100; }
function suma(a) { return a.reduce(function (s, x) { return s + x; }, 0); }
function prom(a) { return a.length ? suma(a) / a.length : 0; }
function mediana(a) { if (!a.length) return 0; var b = a.slice().sort(function (x, y) { return x - y; }); var m = Math.floor(b.length / 2); return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
function percentil(a, p) { if (!a.length) return 0; var b = a.slice().sort(function (x, y) { return x - y; }); var i = Math.min(b.length - 1, Math.max(0, Math.ceil(p * b.length) - 1)); return b[i]; }
function fmt(x) { return Number(x || 0).toLocaleString('es-AR', { maximumFractionDigits: 0 }); }

function mesRef(d) {
  var s = String(d.mes_referencia || '');
  var m = s.match(/(20\d\d)[-\/.](\d{1,2})/);
  if (m) return m[1] + '-' + ('0' + m[2]).slice(-2);
  var h = String(d.periodo_hasta || d.periodo || '');
  m = h.match(/(\d{1,2})[-\/.](\d{1,2})[-\/.](20\d\d)/);
  if (m) return m[3] + '-' + ('0' + m[2]).slice(-2);
  m = h.match(/(20\d\d)[-\/.](\d{1,2})/);
  if (m) return m[1] + '-' + ('0' + m[2]).slice(-2);
  return '';
}

// Fecha AAAA-MM-DD o DD/MM/AA(AA) a milisegundos
function fechaMs(x) {
  var s = String(x || ''), m = s.match(/(20\d\d)[-\/.](\d{1,2})[-\/.](\d{1,2})/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})/);
  if (m) { var a = +m[3]; if (a < 100) a += 2000; return Date.UTC(a, +m[2] - 1, +m[1]); }
  return 0;
}
function diasPeriodo(d) {
  var n = num(d.dias);
  if (n >= 10 && n <= 70) return n;
  var a = fechaMs(d.periodo_desde), b = fechaMs(d.periodo_hasta);
  var x = a && b ? Math.round((b - a) / 864e5) : 0;
  return x >= 10 && x <= 70 ? x : 30;
}
// Factor de potencia: algunas facturas muestran tangente fi o porcentaje
function cosPhi(v) {
  v = num(v);
  if (!v) return 0;
  if (v > 1 && v <= 100) v = v / 100;
  if (v > 0 && v < 0.5) v = 1 / Math.sqrt(1 + v * v);
  return v > 0 && v <= 1 ? r2(v) : 0;
}
function soloDigitos(x) { return String(x || '').replace(/\D/g, '').replace(/^0+/, ''); }
function textoClave(x) { return String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }

// ---------- 1. Normalizar y agrupar ----------
// Une facturas del mismo punto aunque el LLM lea el número distinto algún mes:
// 1) mismo servicio y (mismo nro de suministro o mismo nro de cliente);
// 2) grupos con igual titular, distribuidora y potencia contratada, sin meses en común.
function agrupar(fs) {
  var padre = fs.map(function (_, i) { return i; });
  function raiz(i) { while (padre[i] !== i) { padre[i] = padre[padre[i]]; i = padre[i]; } return i; }
  function unir(a, b) { a = raiz(a); b = raiz(b); if (a !== b) padre[b] = a; }
  var porId = {};
  fs.forEach(function (f, i) {
    [f.id_sum && 's' + f.id_sum, f.id_cli && 'c' + f.id_cli].forEach(function (k) {
      if (!k) return; k = f.servicio + k;
      if (porId[k] === undefined) porId[k] = i; else unir(porId[k], i);
    });
  });
  function grupos() { var g = {}; fs.forEach(function (f, i) { var r = raiz(i); (g[r] = g[r] || []).push(i); }); return g; }
  function firma(i) { var f = fs[i]; return f.servicio + '|' + textoClave(f.titular) + '|' + textoClave(f.distribuidora) + '|' + Math.round(f.pc); }
  var cambio = true;
  while (cambio) {
    cambio = false;
    var g = grupos(), ks = Object.keys(g);
    for (var a = 0; a < ks.length && !cambio; a++) for (var b = a + 1; b < ks.length && !cambio; b++) {
      var A = g[ks[a]], B = g[ks[b]];
      if (firma(A[0]) !== firma(B[0]) || !textoClave(fs[A[0]].titular)) continue;
      var mesesA = {}; A.forEach(function (i) { mesesA[fs[i].mes] = 1; });
      if (B.some(function (i) { return mesesA[fs[i].mes]; })) continue;
      unir(+ks[a], +ks[b]); cambio = true;
    }
  }
  // Nombre del grupo: el número de suministro más repetido
  var g2 = grupos();
  Object.keys(g2).forEach(function (r) {
    var cuenta = {};
    g2[r].forEach(function (i) { var n = fs[i].suministro; cuenta[n] = (cuenta[n] || 0) + 1; });
    var nombre = Object.keys(cuenta).sort(function (x, y) { return cuenta[y] - cuenta[x]; })[0];
    g2[r].forEach(function (i) { fs[i].grupo = r; fs[i].suministro = nombre; });
  });
}


function normalizar(lista, P) {
  var ok = [], revisar = [];
  lista.forEach(function (it) {
    var d = it.datos || {};
    var serv = String(d.servicio || 'electricidad').toLowerCase().indexOf('gas') >= 0 ? 'gas' : 'electricidad';
    var mes = mesRef(d);
    var conf = Math.max(0, Math.min(1, num(d.confianza)));
    var dias = diasPeriodo(d);
    var f = {
      archivo: it.archivo || '', link: it.link || '', servicio: serv, mes: mes,
      suministro: String(d.punto_suministro || d.nro_cliente || 'principal').replace(/\s+/g, ''),
      id_sum: soloDigitos(d.punto_suministro), id_cli: soloDigitos(d.nro_cliente),
      distribuidora: d.distribuidora || '', titular: d.titular || '', cuit: d.cuit || '', tarifa: String(d.tarifa || '').toUpperCase(),
      dias: dias, k: 30 / dias,
      pc: num(d.potencia_contratada_kw), pr: num(d.potencia_registrada_kw),
      kwh: num(d.energia_kwh_total), pico: num(d.energia_pico_kwh), valle: num(d.energia_valle_kwh), resto: num(d.energia_resto_kwh),
      pp: num(d.precio_pico), pv: num(d.precio_valle), pres: num(d.precio_resto),
      cargo_energia: num(d.cargo_energia_total), pkw: num(d.cargo_potencia_unit), cargo_potencia: num(d.cargo_potencia_total),
      cos: cosPhi(d.cos_phi), kvarh: num(d.energia_reactiva_kvarh),
      rfp: num(d.recargo_factor_potencia), rex: num(d.recargo_exceso_potencia),
      impuestos: num(d.impuestos_total), importe: num(d.importe_total),
      estimada: d.lectura_estimada === true || String(d.lectura_estimada).toLowerCase() === 'true',
      m3: num(d.consumo_m3), conf: conf
    };
    var bandas = f.pico + f.valle + f.resto;
    // Las tres bandas y el total se leen aparte: si no cierran, vale la suma de las bandas
    if (bandas > 0 && (!f.kwh || (f.pico && f.valle && f.resto && Math.abs(f.kwh - bandas) > f.kwh * 0.02))) f.kwh = bandas;
    // Sin cargo unitario de potencia: se deduce del total cobrado por potencia
    if (!f.pkw && f.cargo_potencia > 0 && f.pc > 0) f.pkw = r2(f.cargo_potencia / f.pc);
    var motivo = !it.leida ? 'No se pudo leer el archivo' : conf < P.umbral_conf ? 'Lectura con confianza baja (' + conf.toFixed(2) + ')' : !mes ? 'No se identificó el mes de la factura' : (serv === 'electricidad' ? !f.kwh : !f.m3) ? 'No se encontró el consumo' : '';
    if (motivo) revisar.push({ archivo: f.archivo, link: f.link, motivo: motivo }); else ok.push(f);
  });
  // Agrupar por punto de suministro: mismo número de suministro o mismo número de cliente
  agrupar(ok);
  // Duplicados: mismo suministro, servicio y mes
  var vistos = {}, unicas = [], duplicadas = [];
  ok.forEach(function (f) {
    var key = f.servicio + '|' + f.grupo + '|' + f.mes;
    if (vistos[key]) duplicadas.push({ archivo: f.archivo, igual_a: vistos[key].archivo, mes: f.mes, mismo_importe: Math.abs(vistos[key].importe - f.importe) < 1 });
    else { vistos[key] = f; unicas.push(f); }
  });
  return { facturas: unicas, revisar: revisar, duplicadas: duplicadas };
}

// Un PDF con muchos meses a veces se lee copiando el cargo de una factura en las demás. Un importe idéntico
// en 3 meses o más con consumos distintos no es real: ese cargo se descarta en todo el suministro.
function descartarCargosCopiados(fs) {
  function copiado(cargo, medida) {
    var g = {};
    fs.forEach(function (f) { if (f[cargo] > 0) (g[f[cargo]] = g[f[cargo]] || {})[f[medida]] = 1; });
    return Object.keys(g).some(function (k) { return Object.keys(g[k]).length >= 3; });
  }
  if (copiado('cargo_energia', 'kwh')) fs.forEach(function (f) { f.cargo_energia = 0; });
  // Con potencia contratada fija es normal pagar siempre lo mismo
  if (!fs.some(function (f) { return f.pc > 0; }) && copiado('cargo_potencia', 'pr')) fs.forEach(function (f) { f.cargo_potencia = 0; f.pkw = 0; });
}

// Algunas distribuidoras imprimen cruzadas las bandas valle y resto. El valle dura 6 horas (23 a 5 h): si en dos
// meses o más el consumo "valle" no entra en esas horas ni a la demanda máxima, incluye consumo diurno.
function corregirBandas(fs, P) {
  var imposibles = fs.filter(function (f) { return f.pr > 0 && f.resto > 0 && f.valle > f.resto && f.valle > P.horas_valle * f.dias * f.pr; });
  if (imposibles.length < 2) return false;
  fs.forEach(function (f) { var v = f.valle, p = f.pv; f.valle = f.resto; f.resto = v; f.pv = f.pres; f.pres = p; });
  return true;
}

// ---------- 2. Perfil de un punto de suministro eléctrico ----------
function perfilElectrico(fs, P) {
  fs.sort(function (a, b) { return a.mes < b.mes ? -1 : 1; });
  descartarCargosCopiados(fs);
  var bandas_corregidas = corregirBandas(fs, P);
  var n = fs.length;
  var meses = fs.map(function (f) {
    var m = Number(f.mes.slice(5, 7));
    return {
      mes: f.mes, etiqueta: MESES[m - 1] + ' ' + f.mes.slice(2, 4), estacion: ESTACION[m],
      kwh: r0(f.kwh * f.k), kw: f.pr, importe: r0(f.importe * f.k),
      precio_kwh: f.kwh ? r2(f.importe / f.kwh) : 0, estimada: f.estimada, archivo: f.archivo
    };
  });
  var kwhs = meses.map(function (m) { return m.kwh; });
  var regs = fs.map(function (f) { return f.pr; }).filter(function (x) { return x > 0; });
  var kwh_anual = n >= 12 ? suma(kwhs.slice(-12)) : prom(kwhs) * 12;
  var importe_anual = n >= 12 ? suma(meses.slice(-12).map(function (m) { return m.importe; })) : prom(meses.map(function (m) { return m.importe; })) * 12;
  var kw_max = regs.length ? Math.max.apply(null, regs) : 0;
  var kw_p50 = mediana(regs);
  var ultima = fs[n - 1];
  var pc = ultima.pc;
  var pkw = ultima.pkw || prom(fs.map(function (f) { return f.pkw; }).filter(Boolean)) || P.precio_kw_ref;

  // Factor de carga: energía del mes / (demanda máxima del mes x 730 h)
  var fcs = fs.filter(function (f) { return f.pr > 0 && f.kwh > 0; }).map(function (f) { return (f.kwh * f.k) / (f.pr * 730); });
  var factor_carga = r2(Math.min(1, prom(fcs)));

  // Estacionalidad
  var media = prom(kwhs) || 1;
  var porEst = {};
  meses.forEach(function (m) { (porEst[m.estacion] = porEst[m.estacion] || []).push(m.kwh); });
  var indices = {};
  Object.keys(porEst).forEach(function (e) { indices[e] = r2(prom(porEst[e]) / media); });
  var amplitud = Math.min.apply(null, kwhs) > 0 ? r2(Math.max.apply(null, kwhs) / Math.min.apply(null, kwhs)) : 0;
  var ver = indices['verano'] || 0, inv = indices['invierno'] || 0;
  var tipo_est = n < 6 ? 'Sin datos suficientes (menos de 6 meses)'
    : amplitud < 1.25 ? 'Plano: consume parecido todo el año'
    : ver >= inv && ver > 1.08 ? 'Pico de verano (climatización)'
    : inv > ver && inv > 1.08 ? 'Pico de invierno (calefacción o procesos)'
    : 'Variable sin estación dominante';
  var mesPico = meses.reduce(function (a, b) { return b.kwh > a.kwh ? b : a; }, meses[0]);
  var mesValle = meses.reduce(function (a, b) { return b.kwh < a.kwh ? b : a; }, meses[0]);

  // Franjas horarias (ponderado por energía)
  var tPico = suma(fs.map(function (f) { return f.pico * f.k; })), tValle = suma(fs.map(function (f) { return f.valle * f.k; })), tResto = suma(fs.map(function (f) { return f.resto * f.k; }));
  var tFr = tPico + tValle + tResto;
  var franjas = tFr > 0 ? { pico: r2(tPico / tFr), valle: r2(tValle / tFr), resto: r2(tResto / tFr) } : null;

  // Costo y tendencia
  var precios = meses.map(function (m) { return m.precio_kwh; }).filter(Boolean);
  var precio_medio = kwh_anual ? r2(importe_anual / kwh_anual) : 0;
  var tendencia = null;
  if (precios.length >= 6) {
    var ini = prom(precios.slice(0, 3)), fin = prom(precios.slice(-3));
    tendencia = ini ? r2((fin - ini) / ini) : null;
  }
  var energiaFs = fs.filter(function (f) { return f.cargo_energia > 0 && f.kwh > 0; });
  var precio_energia = energiaFs.length ? prom(energiaFs.map(function (f) { return f.cargo_energia / f.kwh; })) : precio_medio * 0.6;
  // Si la factura trae precios por banda, se usa el menor de los dos cálculos (el cargo total a veces se lee mal)
  var bandaFs = fs.filter(function (f) { return f.pp > 0 && f.pv > 0 && f.pres > 0 && f.pico + f.valle + f.resto > 0; });
  if (bandaFs.length) {
    var pBanda = prom(bandaFs.map(function (f) { return (f.pico * f.pp + f.valle * f.pv + f.resto * f.pres) / (f.pico + f.valle + f.resto); }));
    precio_energia = energiaFs.length ? Math.min(precio_energia, pBanda) : pBanda;
  }

  var perfil = {
    meses_analizados: n, anualizado: n < 12,
    tarifa: ultima.tarifa, distribuidora: ultima.distribuidora,
    consumo_anual_kwh: r0(kwh_anual), consumo_anual_mwh: r2(kwh_anual / 1000),
    consumo_mensual_promedio_kwh: r0(media), importe_anual: r0(importe_anual),
    potencia_contratada_kw: pc, demanda_maxima_kw: kw_max, demanda_mediana_kw: kw_p50,
    factor_carga: factor_carga, precio_medio_kwh: precio_medio, precio_energia_kwh: r2(precio_energia),
    tendencia_precio: tendencia, franjas: franjas, bandas_corregidas: bandas_corregidas,
    estacionalidad: { tipo: tipo_est, indices: indices, amplitud: amplitud, mes_pico: mesPico.etiqueta, mes_valle: mesValle.etiqueta },
    meses: meses
  };

  // ---------- 3. Mejoras ----------
  var M = [];
  // 3.1 Potencia: la contratada tiene que cubrir el pico estacional (el mes más alto del año) con un margen chico
  if (pc > 0 && regs.length >= 3) {
    var ult12 = fs.slice(-12).map(function (f) { return f.pr; }).filter(function (x) { return x > 0; });
    var pico12 = Math.max.apply(null, ult12);
    var sug = Math.ceil(pico12 * P.margen_potencia);
    var fPico = fs.slice(-12).reduce(function (a, b) { return b.pr > a.pr ? b : a; });
    var etqPico = MESES[Number(fPico.mes.slice(5, 7)) - 1] + ' ' + fPico.mes.slice(2, 4) + ', ' + ESTACION[Number(fPico.mes.slice(5, 7))];
    var meses_exceso = fs.filter(function (f) { return f.pr > pc; });
    var rexTot = suma(fs.map(function (f) { return f.rex * f.k; }));
    if (pc > sug * 1.03) {
      M.push({
        palanca: 'Potencia', titulo: 'Bajar la potencia contratada',
        detalle: 'Contrata ' + pc + ' kW y en los últimos ' + ult12.length + ' meses la demanda máxima fue de ' + fmt(pico12) + ' kW (' + etqPico + '). El resto del año registra entre ' + fmt(Math.min.apply(null, ult12)) + ' y ' + fmt(pico12) + ' kW.',
        accion: 'Pedir a la distribuidora bajar la potencia contratada a ' + sug + ' kW: cubre el pico estacional con un 5% de margen.',
        ahorro_anual: r0((pc - sug) * pkw * 12), inversion: 'Ninguna', plazo: 'Inmediato'
      });
    } else if (meses_exceso.length || rexTot > 0) {
      var multa = rexTot > 0 ? rexTot * 12 / n : suma(meses_exceso.map(function (f) { return (f.pr - pc) * pkw * (P.recargo_exceso - 1); })) * 12 / n;
      M.push({
        palanca: 'Potencia', titulo: 'Subir la potencia contratada para evitar multas',
        detalle: 'En ' + meses_exceso.length + ' mes(es) la demanda superó los ' + pc + ' kW contratados (máximo ' + fmt(pico12) + ' kW)' + (rexTot ? ' y se pagaron $ ' + fmt(rexTot) + ' de recargo' : '') + '.',
        accion: 'Ajustar la potencia contratada a ' + sug + ' kW antes del próximo ' + (ver >= inv ? 'verano' : 'invierno') + '.',
        ahorro_anual: r0(Math.max(0, multa)), inversion: 'Ninguna', plazo: 'Inmediato'
      });
    }
  }
  // 3.2 Energía reactiva
  var rfpTot = suma(fs.map(function (f) { return f.rfp * f.k; }));
  var cosVals = fs.map(function (f) { return f.cos; }).filter(Boolean);
  var cosMin = cosVals.length ? Math.min.apply(null, cosVals) : 0;
  if (rfpTot > 0 || (cosMin > 0 && cosMin < P.cos_phi_min)) {
    var kvar = cosMin > 0 && cosMin < P.cos_phi_min && kw_max ? r0(kw_max * (Math.tan(Math.acos(cosMin)) - Math.tan(Math.acos(P.cos_phi_min)))) : null;
    M.push({
      palanca: 'Energía reactiva', titulo: 'Corregir el factor de potencia',
      detalle: 'Coseno fi mínimo de ' + (cosMin || 's/d') + ' (se exige ' + P.cos_phi_min + '). Recargos en ' + fs.filter(function (f) { return f.rfp > 0; }).length + ' de ' + n + ' facturas.' + (kvar ? ' Hace falta compensar unos ' + kvar + ' kVAr.' : ''),
      accion: 'Cotizar un banco de capacitores' + (kvar ? ' de ~' + kvar + ' kVAr' : '') + '. Se repaga con el recargo evitado.',
      ahorro_anual: r0(rfpTot * (12 / n)), inversion: 'Baja (a cotizar)', plazo: '1 a 2 meses'
    });
  }
  // 3.3 Tarifa
  var tar = ultima.tarifa;
  if (/T2/.test(tar) && kw_max > 0 && kw_max < 10) M.push({ palanca: 'Tarifa', titulo: 'Pasar a T1 (pequeñas demandas)', detalle: 'Está en ' + tar + ' con una demanda máxima de ' + kw_max + ' kW en todo el año.', accion: 'Solicitar el recambio de categoría a T1.', ahorro_anual: r0(pc * pkw * 0.5 * 12), inversion: 'Ninguna', plazo: 'Inmediato' });
  if (/T1/.test(tar) && kw_max >= 10) M.push({ palanca: 'Tarifa', titulo: 'Riesgo de recategorización', detalle: 'Está en ' + tar + ' pero registró ' + kw_max + ' kW: la distribuidora puede recategorizar con retroactivo.', accion: 'Regularizar la categoría antes de que la cambien de oficio.', ahorro_anual: 0, inversion: 'Ninguna', plazo: 'Inmediato' });
  if (/T2/.test(tar) && kw_max >= 50) M.push({ palanca: 'Tarifa', titulo: 'Encuadre en T3 (grandes demandas)', detalle: 'Está en ' + tar + ' con ' + kw_max + ' kW de demanda máxima: corresponde T3, con precios por banda horaria.', accion: 'Revisar el encuadre con la distribuidora y simular T3 con este perfil horario.', ahorro_anual: 0, inversion: 'Ninguna', plazo: '1 mes' });
  // 3.4 Horarios
  var ppm = prom(fs.map(function (f) { return f.pp; }).filter(Boolean)), pvm = prom(fs.map(function (f) { return f.pv; }).filter(Boolean));
  if (franjas && franjas.pico > P.pico_max && ppm > pvm && pvm > 0) {
    M.push({
      palanca: 'Horarios', titulo: 'Mover consumo del horario pico',
      detalle: r0(franjas.pico * 100) + '% del consumo cae en pico (18 a 23 h). Mover el ' + r0(P.corrimiento * 100) + '% de ese consumo a valle baja el costo de energía' + (ver > 1.08 ? '; en verano conviene pre-enfriar en valle' : '') + '.',
      accion: 'Revisar turnos, hornos, bombas y climatización que se puedan programar en valle.',
      ahorro_anual: r0(tPico * (12 / n) * P.corrimiento * (ppm - pvm)), inversion: 'Ninguna', plazo: '1 mes'
    });
  }
  // 3.4b Picos de demanda: si la factura no trae potencia contratada y cobra la potencia según
  // la demanda registrada de cada mes (el cargo sigue a la demanda), bajar los picos ahorra en cada factura.
  var extraO = [];
  if (!(pc > 0)) {
    var fd = fs.slice(-12).filter(function (f) { return f.pr > 0 && f.cargo_potencia > 0; });
    var rec = fd.slice(-6), ratios = rec.map(function (f) { return f.cargo_potencia / f.pr; });
    var mr = prom(ratios), cv = mr ? Math.sqrt(prom(ratios.map(function (x) { return (x - mr) * (x - mr); }))) / mr : 1;
    var prs = rec.map(function (f) { return f.pr; }), cps = rec.map(function (f) { return f.cargo_potencia; });
    var varia = prs.length && Math.max.apply(null, prs) > Math.min.apply(null, prs) * 1.1;
    // Correlación entre la demanda registrada y lo cobrado por potencia: si el cargo sigue a la demanda, se cobra por kW registrado
    var mp = prom(prs), mc = prom(cps);
    var cov = prom(rec.map(function (f) { return (f.pr - mp) * (f.cargo_potencia - mc); }));
    var sp = Math.sqrt(prom(prs.map(function (x) { return (x - mp) * (x - mp); }))), sc = Math.sqrt(prom(cps.map(function (x) { return (x - mc) * (x - mc); })));
    var corr = sp && sc ? cov / (sp * sc) : 0;
    var medKw = mediana(fd.map(function (f) { return f.pr; }));
    var altos = fd.filter(function (f) { return f.pr > medKw; });
    var maxAlto = altos.length ? Math.max.apply(null, altos.map(function (f) { return f.pr; })) : 0;
    if (fd.length >= 6 && varia && cv < 0.12 && corr > 0.7) {
      var pkwReg = mediana(fd.slice(-3).map(function (f) { return f.cargo_potencia / f.pr; }));
      var kwEv = suma(altos.map(function (f) { return Math.min(f.pr - medKw, f.pr * P.recorte_pico); }));
      if (kwEv > 0) M.push({
        palanca: 'Potencia', titulo: 'Bajar los picos de demanda',
        detalle: 'La factura cobra la potencia según la demanda registrada de cada mes (hoy unos $ ' + fmt(pkwReg) + ' por kW). En ' + altos.length + ' de ' + fd.length + ' meses la demanda pasó la mediana de ' + fmt(medKw) + ' kW, con un máximo de ' + fmt(maxAlto) + ' kW.',
        accion: 'Escalonar el arranque de los equipos grandes (frío, compresores, bombas) y fijar un límite de demanda. Meta: bajar un ' + r0(P.recorte_pico * 100) + '% el pico en esos meses.',
        ahorro_anual: r0(kwEv * pkwReg * 12 / fd.length), inversion: 'Baja', plazo: '1 a 2 meses'
      });
    } else if (regs.length >= 6 && kw_max > kw_p50 * 1.1) {
      // No se puede medir cuánto cobra por kW, pero el pico existe: se ofrece igual, sin inventar el ahorro
      extraO.push({ tipo: 'Gestión', titulo: 'Control de los picos de demanda', detalle: 'La demanda máxima sube a ' + fmt(kw_max) + ' kW en algunos meses, contra una mediana de ' + fmt(kw_p50) + ' kW. Con la factura sola no se puede ver si la potencia se cobra por la demanda de cada mes o por el máximo del año.', accion: 'Eticorp confirma con la distribuidora cómo se factura la potencia y propone escalonar el arranque de los equipos grandes y fijar un límite de demanda.', ahorro_anual: 0, inversion: 'Baja' });
    }
  }
  // 3.5 Errores y desvíos
  // Se compara el $/kWh de energía (sin el cargo fijo de potencia, que pesa más en los meses de poco consumo)
  // contra los meses vecinos (dos antes y dos después), para no confundir aumentos de tarifa con errores.
  var pe = fs.map(function (f) { return f.kwh ? (f.cargo_energia > 0 ? f.cargo_energia : f.importe) / f.kwh : 0; });
  var raros = [];
  meses.forEach(function (m, i) {
    var vec = pe.slice(Math.max(0, i - 2), i).concat(pe.slice(i + 1, i + 3)).filter(Boolean);
    var ref = vec.length >= 2 ? mediana(vec) : 0;
    if (ref && pe[i] > ref * (1 + P.desvio_costo)) raros.push({ etiqueta: m.etiqueta, precio_kwh: r2(pe[i]), ref: ref, kwh: fs[i].kwh });
  });
  var estimadas = meses.filter(function (m) { return m.estimada; });
  if (raros.length || estimadas.length) {
    M.push({
      palanca: 'Errores', titulo: 'Revisar facturas con desvíos',
      detalle: (estimadas.length ? estimadas.length + ' factura(s) con lectura estimada (' + estimadas.map(function (m) { return m.etiqueta; }).join(', ') + '). ' : '') + (raros.length ? 'Meses con $/kWh de energía muy por encima de los meses vecinos: ' + raros.map(function (m) { return m.etiqueta + ' ($ ' + m.precio_kwh + ')'; }).join(', ') + '.' : ''),
      accion: 'Reclamar a la distribuidora la refacturación con lectura real y revisar los conceptos de esos meses.',
      ahorro_anual: 0, recupero_unico: r0(suma(raros.map(function (m) { return (m.precio_kwh - m.ref) * m.kwh; }))), inversion: 'Ninguna', plazo: 'Inmediato'
    });
  }
  // 3.6 Estacionalidad
  if (ver > 1.15) M.push({ palanca: 'Estacionalidad', titulo: 'Preparar el pico de verano', detalle: 'El consumo de verano es ' + r0((ver - 1) * 100) + '% mayor al promedio. La climatización define la potencia máxima del año.', accion: 'Mantenimiento de equipos de frío antes de diciembre, setpoint de 24 °C y pre-enfriamiento en valle.', ahorro_anual: r0((ver - 1) * media * 3 * 0.10 * precio_energia), inversion: 'Baja', plazo: 'Antes del verano' });
  if (inv > 1.15) M.push({ palanca: 'Estacionalidad', titulo: 'Bajar el pico de invierno', detalle: 'El consumo de invierno es ' + r0((inv - 1) * 100) + '% mayor al promedio.', accion: 'Revisar calefacción eléctrica, aislación y escalonar el arranque de equipos.', ahorro_anual: r0((inv - 1) * media * 3 * 0.10 * precio_energia), inversion: 'Baja', plazo: 'Antes del invierno' });

  M.sort(function (a, b) { var ia = a.inversion === 'Ninguna' ? 0 : 1, ib = b.inversion === 'Ninguna' ? 0 : 1; return ia - ib || (b.ahorro_anual + (b.recupero_unico || 0)) - (a.ahorro_anual + (a.recupero_unico || 0)); });

  // ---------- 4. Pool ----------
  var pool = recomendarPool(perfil, P);
  return { perfil: perfil, mejoras: M, pool: pool, ofertas: ofertasEticorp(perfil, pool, M, P).concat(extraO) };
}

function recomendarPool(p, P) {
  var kw = p.demanda_maxima_kw, fc = p.factor_carga, amp = p.estacionalidad.amplitud || 1;
  var dia = p.franjas ? p.franjas.resto : 0.5; // la franja resto (5 a 18 h) es la que coincide con la generación solar
  var eleg = kw >= P.umbral_gudi_kw ? 'Elegible' : kw >= P.umbral_espera_kw ? 'Lista de espera' : 'No elegible hoy';
  var motivoEleg = eleg === 'Elegible' ? 'Demanda máxima de ' + fmt(kw) + ' kW: supera los ' + P.umbral_gudi_kw + ' kW por punto de suministro y puede comprar directo en el mercado mayorista (Gran Usuario).'
    : eleg === 'Lista de espera' ? 'Demanda máxima de ' + fmt(kw) + ' kW: todavía no llega a los ' + P.umbral_gudi_kw + ' kW. Conviene sumarlo a la lista de espera del pool y ejecutar ahora las palancas sin inversión.'
    : 'Demanda máxima de ' + fmt(kw) + ' kW: todavía no puede comprar en el mercado mayorista (pide ' + P.umbral_gudi_kw + ' kW por punto). Abajo está lo que Eticorp le ofrece hoy.';
  var puntajes = {
    base: r0(100 * (0.6 * Math.min(1, fc / 0.6) + 0.4 * Math.max(0, 1 - (amp - 1) / 0.8))),
    renovable: r0(100 * (0.7 * Math.min(1, dia / 0.55) + 0.3 * Math.min(1, fc / 0.5))),
    mixto: r0(100 * (0.7 * Math.min(1, (amp - 1) / 0.6) + 0.3 * Math.min(1, fc / 0.4)))
  };
  var orden = Object.keys(puntajes).sort(function (a, b) { return puntajes[b] - puntajes[a]; });
  var elegido = orden[0];
  var kwhs = p.meses.map(function (m) { return m.kwh; });
  var base = percentil(kwhs, 0.2) * 12;
  var cobertura = elegido === 'mixto' ? base : elegido === 'base' ? Math.min(p.consumo_anual_kwh, percentil(kwhs, 0.5) * 12) : p.consumo_anual_kwh * 0.7;
  var porque = {
    base: 'Consumo parejo (factor de carga ' + fc + ', amplitud estacional ' + amp + '): un contrato a plazo por bloque fijo se aprovecha casi entero.',
    renovable: r0(dia * 100) + '% del consumo es diurno (franja resto): calza con la generación solar del MATER y suma certificado de energía renovable.',
    mixto: 'Consumo estacional (amplitud ' + amp + ', ' + p.estacionalidad.tipo.toLowerCase() + '): conviene contratar a plazo solo la base y comprar los picos al spot.'
  };
  return {
    elegibilidad: eleg, motivo_elegibilidad: motivoEleg,
    recomendado: elegido, nombre: P.pools[elegido].nombre, por_que: porque[elegido],
    puntajes: puntajes, alternativa: P.pools[orden[1]].nombre,
    volumen_contrato_mwh: r2(cobertura / 1000), potencia_bloque_kw: r0(cobertura / 8760),
    ahorro_anual_estimado: eleg === 'No elegible hoy' ? 0 : r0(cobertura * p.precio_energia_kwh * P.pools[elegido].ahorro_pct),
    supuesto: 'Ahorro de referencia del ' + r0(P.pools[elegido].ahorro_pct * 100) + '% sobre el componente energía, a validar con las cotizaciones del pool.'
  };
}

// ---------- 5. Oferta Eticorp: siempre hay algo para ofrecer ----------
// Regla: ningún informe sale sin una oferta concreta. Sin datos suficientes no se inventa el ahorro (queda en 0 y se dice qué falta).
function ofertasEticorp(p, pool, M, P) {
  var O = [];
  var kw = p.demanda_maxima_kw, pc = p.potencia_contratada_kw;
  if (pool.elegibilidad === 'Elegible') {
    O.push({ tipo: 'Pool', titulo: pool.nombre, detalle: 'Puede comprar en el mercado mayorista como Gran Usuario (' + fmt(kw) + ' kW por punto). Eticorp negocia el contrato en bloque con otros clientes.', accion: 'Firmar la carta de intención para cotizar ' + fmt(pool.volumen_contrato_mwh) + ' MWh/año en el próximo pool.', ahorro_anual: pool.ahorro_anual_estimado, inversion: 'Ninguna' });
  }
  // Generación solar en el lugar (usuario-generador, Ley 27.424): sirve para cualquier tamaño hasta 300 kW
  var diurno = p.franjas ? p.consumo_anual_kwh * p.franjas.resto : p.consumo_anual_kwh * 0.5;
  var tope = Math.min(P.ugme_max_kw, pc > 0 ? pc : kw > 0 ? kw : P.ugme_max_kw);
  var kwp = Math.min(tope, Math.round(diurno * P.solar_cobertura / P.solar_kwh_kwp));
  if (kwp >= 3) {
    var gen = kwp * P.solar_kwh_kwp;
    O.push({
      tipo: 'Solar', titulo: 'Generación solar propia de ~' + kwp + ' kWp',
      detalle: (p.franjas ? r0(p.franjas.resto * 100) + '% del consumo es de día' + (p.bandas_corregidas ? ' (la factura lo rotula como valle, pero supera lo que se puede consumir en las 6 horas de la noche: confirmar las bandas con la distribuidora)' : '') : 'Sin franjas horarias en las facturas: se supone la mitad del consumo de día') + '. Una instalación de ~' + kwp + ' kWp generaría unos ' + fmt(gen / 1000) + ' MWh/año (' + r0(gen / (p.consumo_anual_kwh || 1) * 100) + '% del consumo), casi todo para autoconsumo; el excedente se inyecta a la red como usuario-generador (Ley 27.424).',
      accion: 'Eticorp cotiza la instalación en compra conjunta con otros clientes (equipos e instalación en bloque). Verificar la adhesión provincial y el trámite con ' + String(p.distribuidora || 'la distribuidora').replace(/\.+$/, '') + '.',
      ahorro_anual: p.precio_energia_kwh ? r0(gen * p.precio_energia_kwh) : 0,
      inversion: 'Media (a cotizar)', supuesto: P.solar_kwh_kwp + ' kWh/kWp por año; ahorro sobre el cargo de energía, sin contar los impuestos que también bajan.'
    });
  }
  // Camino al pool para los que no llegan a 300 kW
  if (pool.elegibilidad !== 'Elegible') {
    O.push({
      tipo: 'Pool', titulo: 'Reserva de lugar en el pool de Eticorp',
      detalle: 'Hoy demanda ' + fmt(kw) + ' kW por punto y la compra directa en el mercado mayorista pide ' + P.umbral_gudi_kw + ' kW por punto (Res. SE 400/2025). Queda registrado con su perfil: si suma potencia, unifica suministros en el mismo predio o cambia la norma, entra en el próximo cierre.',
      accion: 'Sumarlo sin costo a la lista del pool y revisar el perfil cada 6 meses con sus facturas.',
      ahorro_anual: 0, inversion: 'Ninguna'
    });
  }
  // Datos que faltan para medir la palanca de potencia
  if (!(pc > 0) && kw > 0) {
    O.push({ tipo: 'Gestión', titulo: 'Revisión de la potencia contratada', detalle: 'Las facturas no muestran la potencia contratada y la demanda máxima varió entre ' + fmt(Math.min.apply(null, p.meses.map(function (m) { return m.kw || kw; }))) + ' y ' + fmt(kw) + ' kW: puede estar pagando potencia de más o multas por exceso.', accion: 'Eticorp pide el dato a la distribuidora y calcula la potencia justa con el pico estacional.', ahorro_anual: 0, inversion: 'Ninguna' });
  }
  return O;
}

// ---------- Gas (perfil simple) ----------
function perfilGas(fs, P) {
  fs.sort(function (a, b) { return a.mes < b.mes ? -1 : 1; });
  var n = fs.length;
  var meses = fs.map(function (f) { var m = Number(f.mes.slice(5, 7)); return { mes: f.mes, etiqueta: MESES[m - 1] + ' ' + f.mes.slice(2, 4), estacion: ESTACION[m], m3: r0(f.m3 * f.k), importe: r0(f.importe * f.k), estimada: f.estimada, archivo: f.archivo }; });
  var m3s = meses.map(function (m) { return m.m3; });
  var anual = n >= 12 ? suma(m3s.slice(-12)) : prom(m3s) * 12;
  var media = prom(m3s) || 1, porEst = {}, indices = {};
  meses.forEach(function (m) { (porEst[m.estacion] = porEst[m.estacion] || []).push(m.m3); });
  Object.keys(porEst).forEach(function (e) { indices[e] = r2(prom(porEst[e]) / media); });
  var tar = fs[n - 1].tarifa, M = [];
  var cat = /SGP\s*3/.test(tar) ? 3 : /SGP\s*2/.test(tar) ? 2 : /SGP\s*1/.test(tar) ? 1 : 0;
  var corr = anual > 108000 ? 3 : anual > 9000 ? 2 : 1;
  var importe_anual = n >= 12 ? suma(meses.slice(-12).map(function (m) { return m.importe; })) : prom(meses.map(function (m) { return m.importe; })) * 12;
  if (cat && corr < cat) M.push({ palanca: 'Tarifa', titulo: 'Recategorizar el gas a SGP' + corr, detalle: 'Está en SGP' + cat + ' con ' + fmt(anual) + ' m³ al año: corresponde SGP' + corr + '.', accion: 'Solicitar la recategorización.', ahorro_anual: r0(importe_anual * 0.08), inversion: 'Ninguna', plazo: 'Inmediato' });
  var rcap = suma(fs.map(function (f) { return f.rex * f.k; }));
  if (rcap > 0) M.push({ palanca: 'Potencia', titulo: 'Ajustar la capacidad reservada', detalle: 'Se pagaron $ ' + fmt(rcap) + ' por exceso sobre la capacidad reservada.', accion: 'Ajustar la capacidad al consumo real de invierno.', ahorro_anual: r0(rcap * 12 / n), inversion: 'Ninguna', plazo: 'Inmediato' });
  return { perfil: { meses_analizados: n, anualizado: n < 12, tarifa: tar, consumo_anual_m3: r0(anual), importe_anual: r0(importe_anual), estacionalidad: { indices: indices, tipo: (indices['invierno'] || 0) > 1.2 ? 'Pico de invierno (calefacción)' : 'Parejo' }, meses: meses }, mejoras: M, pool: null, ofertas: [{ tipo: 'Gestión', titulo: 'Revisión de la categoría y la capacidad de gas', detalle: 'Consumo anual de ' + fmt(anual) + ' m³ en ' + (tar || 'su categoría') + '.', accion: 'Eticorp revisa cada factura de gas contra la categoría y la capacidad reservada y gestiona los reclamos.', ahorro_anual: 0, inversion: 'Ninguna' }] };
}

// ---------- Análisis completo ----------
function analizar(lista, cliente, P) {
  P = P || PARAM;
  var norm = normalizar(lista, P);
  var grupos = {};
  norm.facturas.forEach(function (f) { var k = f.servicio + '|' + f.grupo; (grupos[k] = grupos[k] || []).push(f); });
  var suministros = Object.keys(grupos).map(function (k) {
    var fs = grupos[k], s = fs[0].servicio;
    var r = s === 'gas' ? perfilGas(fs, P) : perfilElectrico(fs, P);
    r.servicio = s; r.suministro = fs[0].suministro; r.distribuidora = fs[0].distribuidora; r.titular = fs[0].titular;
    return r;
  });
  // Varios suministros del mismo titular que juntos pasan los 300 kW: unificarlos abre el pool
  var elecS = suministros.filter(function (s) { return s.servicio === 'electricidad'; });
  var sumaKw = suma(elecS.map(function (s) { return s.perfil.demanda_maxima_kw; }));
  if (elecS.length > 1 && sumaKw >= P.umbral_gudi_kw && elecS.every(function (s) { return s.perfil.demanda_maxima_kw < P.umbral_gudi_kw; })) {
    elecS[0].ofertas.unshift({ tipo: 'Pool', titulo: 'Unificar suministros para entrar al pool', detalle: 'Entre los ' + elecS.length + ' suministros suman ' + fmt(sumaKw) + ' kW, pero el umbral es por punto. Si están en el mismo predio, unificarlos en un solo punto de ' + P.umbral_gudi_kw + ' kW o más permite comprar en el mercado mayorista.', accion: 'Eticorp evalúa con la distribuidora la unificación y el costo de la obra.', ahorro_anual: 0, inversion: 'A evaluar' });
  }
  var mejoras = [];
  suministros.forEach(function (s) { s.mejoras.forEach(function (m) { mejoras.push(Object.assign({ suministro: s.suministro, servicio: s.servicio }, m)); }); });
  var ahorroMejoras = suma(mejoras.map(function (m) { return m.ahorro_anual; }));
  var recupero = suma(mejoras.map(function (m) { return m.recupero_unico || 0; }));
  var ahorroPool = suma(suministros.map(function (s) { return s.pool ? s.pool.ahorro_anual_estimado : 0; }));
  var importeAnual = suma(suministros.map(function (s) { return s.perfil.importe_anual || 0; }));
  var elec = suministros.filter(function (s) { return s.servicio === 'electricidad'; });
  var kwTotal = suma(elec.map(function (s) { return s.perfil.demanda_maxima_kw; }));
  var titular = (suministros[0] || {}).titular || '';
  var estado = !norm.facturas.length ? 'Sin facturas legibles' : norm.revisar.length ? 'Revisar' : suministros.some(function (s) { return s.perfil.meses_analizados < 12; }) ? 'Informe parcial' : 'Informe listo';
  var res = {
    cliente: cliente || titular, titular: titular, cuit: (norm.facturas[0] || {}).cuit || '',
    estado: estado,
    resumen: {
      facturas_recibidas: lista.length, facturas_analizadas: norm.facturas.length,
      suministros: suministros.length, importe_anual: r0(importeAnual),
      ahorro_mejoras_anual: r0(ahorroMejoras), ahorro_pool_anual: r0(ahorroPool),
      ahorro_total_anual: r0(ahorroMejoras + ahorroPool), recupero_unico: r0(recupero),
      ahorro_ofrecido_anual: 0, pct_ofrecido: 0,
      pct_sobre_factura: importeAnual ? r2((ahorroMejoras + ahorroPool) / importeAnual * 100) : 0,
      demanda_total_kw: kwTotal,
      ofertas: suma(suministros.map(function (s) { return (s.ofertas || []).length; })),
      ahorro_solar_anual: r0(suma(suministros.map(function (s) { return suma((s.ofertas || []).filter(function (o) { return o.tipo === 'Solar'; }).map(function (o) { return o.ahorro_anual; })); })))
    },
    suministros: suministros, mejoras: mejoras,
    a_revisar: norm.revisar, duplicadas: norm.duplicadas
  };
  // Lo que se le ofrece al cliente: mejoras + pool + solar (el solar requiere inversión)
  var rr = res.resumen;
  rr.ahorro_ofrecido_anual = rr.ahorro_total_anual + rr.ahorro_solar_anual;
  rr.pct_ofrecido = importeAnual ? r2(rr.ahorro_ofrecido_anual / importeAnual * 100) : 0;
  return res;
}

if (typeof module !== 'undefined') module.exports = { analizar: analizar, PARAM: PARAM };
