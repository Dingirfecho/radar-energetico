// Prueba con datos ficticios: el número de suministro viene mal leído algunos meses,
// el factor de potencia viene como tangente fi y faltan los días y el $/kW unitario.
var assert = require('assert');
var analizar = require('../n8n/codigo/motor.js').analizar;
var lista = [];
for (var m = 1; m <= 12; m++) {
  var mes = '2026-' + ('0' + m).slice(-2);
  lista.push({ archivo: 'f' + m + '.pdf', leida: true, datos: {
    servicio: 'electricidad', distribuidora: 'Distribuidora Ficticia SA', titular: 'Comercio Ejemplo SA',
    nro_cliente: m === 4 ? '00029-0099' : '012345678-9',
    punto_suministro: m % 3 === 0 ? 'FAC-' + (9000 + m) : null, // número de factura mal leído
    mes_referencia: mes, periodo_desde: mes + '-01', periodo_hasta: mes + '-28', dias: null,
    tarifa: 'T3 BT', potencia_contratada_kw: 100, potencia_registrada_kw: 50 + (m === 1 ? 28 : m),
    energia_kwh_total: 20000 + m * 100, cargo_energia_total: (20000 + m * 100) * (80 + m * 5),
    cargo_potencia_total: 4500000, cos_phi: 0.25, importe_total: 9000000, confianza: 0.95
  } });
}
var R = analizar(lista, 'Comercio Ejemplo');
var s = R.suministros;
assert.strictEqual(s.length, 1, 'tiene que quedar un solo suministro');
assert.strictEqual(s[0].perfil.meses_analizados, 12);
var pot = R.mejoras.filter(function (x) { return x.palanca === 'Potencia'; })[0];
assert.ok(pot && pot.ahorro_anual > 5000000, 'el $/kW sale del cargo total de potencia');
assert.ok(!R.mejoras.some(function (x) { return x.palanca === 'Energía reactiva'; }), 'tg fi 0,25 = cos fi 0,97: no hay que corregir');
assert.ok(!R.mejoras.some(function (x) { return x.palanca === 'Errores'; }), 'los aumentos graduales de tarifa no son errores');
console.log('OK: 1 suministro, 12 meses, ahorro de potencia $', pot.ahorro_anual);
