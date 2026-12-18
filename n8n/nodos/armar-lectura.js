// Nodo "Armar lectura": un pedido al LLM por factura, con el archivo adjunto (PDF o imagen).
const files = $('Tomar hasta 24 facturas').all();
const items = $input.all();
const OK = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif'];
const CLAVES = 'servicio (electricidad|gas), distribuidora, titular, cuit, nro_cliente, punto_suministro, mes_referencia, periodo_desde, periodo_hasta, dias, tarifa, potencia_contratada_kw, potencia_registrada_kw, energia_kwh_total, energia_pico_kwh, energia_valle_kwh, energia_resto_kwh, precio_pico, precio_valle, precio_resto, cargo_energia_total, cargo_potencia_unit, cargo_potencia_total, cos_phi, energia_reactiva_kvarh, recargo_factor_potencia, recargo_exceso_potencia, impuestos_total, importe_total, lectura_estimada, consumo_m3, confianza';
const SIS = 'Sos un analista de facturas de energía de Argentina (electricidad y gas). Leé la factura adjunta y extraé los datos. No inventes: si un dato no está, devolvé null. Números sin símbolos ni separador de miles, con punto decimal. mes_referencia es el mes de consumo en formato AAAA-MM (si el período abarca dos meses, el que tenga más días). punto_suministro es el número de suministro o de medidor que identifica el punto (si no figura, el número de cliente). La tarifa como figura (T1R, T1G, T2 BT, T3 MT, SGP2, etc.). potencia_contratada_kw y potencia_registrada_kw: si hay valores separados para pico y fuera de pico, usá el mayor; la registrada es la demanda máxima del período. energia_pico_kwh, energia_valle_kwh y energia_resto_kwh: consumo por banda horaria; precio_pico, precio_valle y precio_resto: pesos por kWh de cada banda. cargo_energia_total: suma de los cargos variables por energía. cargo_potencia_unit: pesos por kW de potencia contratada; cargo_potencia_total: total cobrado por potencia. cos_phi: factor de potencia (coseno fi). recargo_factor_potencia: monto cobrado por bajo factor de potencia o energía reactiva. recargo_exceso_potencia: monto cobrado por exceso de potencia (en gas, por exceso sobre la capacidad reservada). impuestos_total: suma de impuestos, tasas y contribuciones. lectura_estimada: true si la factura indica lectura estimada. consumo_m3: solo gas. confianza (0 a 1): tu certeza honesta; bajala si el archivo es borroso, está cortado o no es una factura de energía. Respondé solo un objeto JSON con estas claves: ' + CLAVES + '.';
const out = [];
for (let i = 0; i < items.length; i++) {
  const meta = (files[i] || {}).json || {};
  let b64 = null, mime = meta.mimeType || '';
  try {
    const bin = items[i].binary && items[i].binary.data;
    if (bin) {
      mime = bin.mimeType || mime;
      const buf = await this.helpers.getBinaryDataBuffer(i, 'data');
      if (buf.length < 15 * 1024 * 1024) b64 = buf.toString('base64');
    }
  } catch (e) { b64 = null; }
  const conArchivo = !!(b64 && OK.indexOf(mime) >= 0);
  const partes = [{ text: 'Archivo: ' + (meta.name || '') + (conArchivo ? '' : ' [el archivo no se pudo adjuntar: devolvé confianza 0]') }];
  if (conArchivo) partes.push({ inline_data: { mime_type: mime, data: b64 } });
  out.push({ json: {
    archivo: meta.name || ('archivo ' + (i + 1)), link: meta.webViewLink || '', tiene_archivo: conArchivo,
    req: { systemInstruction: { parts: [{ text: SIS }] }, contents: [{ role: 'user', parts: partes }], generationConfig: { temperature: 0.1, responseMimeType: 'application/json', thinkingConfig: { thinkingBudget: 0 } } }
  } });
}
return out;
