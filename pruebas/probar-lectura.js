// Un PDF con 12 meses (datos ficticios): bandas valle y resto cruzadas por la distribuidora
// y, en la segunda parte, cargos copiados de un mes a los demás por el LLM.
var assert = require('assert');
var analizar = require('../n8n/codigo/motor.js').analizar;
function lista(copiados, noche) {
  var out = [];
  for (var m = 1; m <= 12; m++) {
    var kw = [60, 60, 58, 56, 50, 45, 45, 45, 45, 48, 52, 58][m - 1];
    var valle = noche ? kw * 6 * 30 * 0.8 : kw * 6 * 30 * 1.02, pico = valle * 0.5, resto = valle * 0.35;
    out.push({ archivo: 'anual.pdf · ' + m + '/12', leida: true, datos: {
      servicio: 'electricidad', distribuidora: 'Cooperativa Ficticia', titular: 'Fábrica Ejemplo SA', punto_suministro: '100/001',
      mes_referencia: '2026-' + ('0' + m).slice(-2), dias: 30, tarifa: 'T3', potencia_registrada_kw: kw,
      energia_kwh_total: pico + valle + resto + (m === 7 ? 4000 : 0), energia_pico_kwh: pico, energia_valle_kwh: valle, energia_resto_kwh: resto,
      precio_pico: 150, precio_valle: 140, precio_resto: 142,
      cargo_energia_total: copiados ? 2000000 : pico * 150 + valle * 140 + resto * 142,
      cargo_potencia_total: copiados ? 1500000 : kw * 35000, importe_total: 5000000, confianza: 0.95 } });
  }
  return out;
}
var bien = analizar(lista(false), 'Ejemplo'), p = bien.suministros[0].perfil;
assert.strictEqual(p.bandas_corregidas, true);
assert.ok(p.franjas.resto > p.franjas.valle, 'el consumo grande es diurno');
assert.ok(Math.abs(p.meses[6].kwh - 45 * 6 * 30 * 1.02 * 1.85) < 2, 'el total que no cierra se reemplaza por la suma de bandas');
assert.ok(bien.mejoras.some(function (m) { return m.titulo === 'Bajar los picos de demanda' && m.ahorro_anual > 0; }));
var mal = analizar(lista(true), 'Ejemplo');
assert.ok(Math.abs(mal.suministros[0].perfil.precio_energia_kwh - p.precio_energia_kwh) < 0.5, 'sin el cargo copiado, el precio sale de las bandas');
assert.ok(!mal.mejoras.some(function (m) { return m.titulo === 'Bajar los picos de demanda'; }), 'no se calcula ahorro con cargos copiados');
var noche = analizar(lista(false, true), 'Ejemplo').suministros[0].perfil;
assert.strictEqual(noche.bandas_corregidas, false, 'un consumo nocturno posible no se toca');
console.log('OK: solar $', bien.resumen.ahorro_solar_anual, '· mejoras $', bien.resumen.ahorro_mejoras_anual);
