// Genera 14 facturas ficticias (lectura ya hecha por el LLM) para probar el motor.
function ejemplo() {
  var out = [];
  var est = [1.30, 1.25, 1.05, 0.90, 0.80, 0.85, 0.90, 0.88, 0.85, 0.95, 1.10, 1.25, 1.32, 1.28]; // oct-24 .. nov-25? ver meses abajo
  var meses = ['2025-11','2025-12','2026-01','2026-02','2026-03','2026-04','2026-05','2026-06','2026-07','2026-08','2026-09','2026-10','2026-11','2026-12'];
  var fac = {11:1.05,12:1.25,1:1.32,2:1.28,3:1.05,4:0.9,5:0.8,6:0.85,7:0.9,8:0.88,9:0.85,10:0.95};
  meses.forEach(function (m, i) {
    var f = fac[Number(m.slice(5))];
    var kwh = Math.round(160000 * f), kw = Math.round(330 * f);
    out.push({ archivo: 'factura_' + m + '.pdf', leida: true, datos: {
      servicio: 'electricidad', distribuidora: 'Edenor', titular: 'Supermercados Ejemplo SA', cuit: '30-00000000-0', nro_cliente: '0012345', punto_suministro: '0012345',
      mes_referencia: m, dias: 30, tarifa: 'T3 BT', potencia_contratada_kw: 480, potencia_registrada_kw: kw,
      energia_kwh_total: kwh, energia_pico_kwh: Math.round(kwh * 0.38), energia_valle_kwh: Math.round(kwh * 0.22), energia_resto_kwh: Math.round(kwh * 0.40),
      precio_pico: 145, precio_valle: 98, precio_resto: 120, cargo_energia_total: kwh * 120, cargo_potencia_unit: 8500,
      cos_phi: f > 1.1 ? 0.89 : 0.96, recargo_factor_potencia: f > 1.1 ? 950000 : 0, recargo_exceso_potencia: 0,
      importe_total: Math.round(kwh * 185 + 480 * 8500), lectura_estimada: m === '2026-06', confianza: 0.93 } });
  });
  // un mes con cobro raro
  out[9].datos.importe_total *= 1.4;
  // duplicado
  out.push(JSON.parse(JSON.stringify(out[3]))); out[out.length-1].archivo = 'factura_copia.pdf';
  // una ilegible
  out.push({ archivo: 'foto_borrosa.jpg', leida: true, datos: { confianza: 0.3 } });
  // suministro chico T2
  for (var j = 0; j < 6; j++) out.push({ archivo: 'local_' + j + '.pdf', leida: true, datos: { servicio: 'electricidad', distribuidora: 'Edenor', titular: 'Supermercados Ejemplo SA', nro_cliente: '0099999', mes_referencia: '2026-0' + (j + 1), dias: 30, tarifa: 'T2', potencia_contratada_kw: 30, potencia_registrada_kw: 8 + j % 2, energia_kwh_total: 2500, importe_total: 900000, confianza: 0.9 } });
  return out;
}
module.exports = ejemplo;
