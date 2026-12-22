// Nodo "Armar lectura": un pedido al LLM por archivo (PDF o imagen). Un archivo puede traer varias facturas.
const files = $('Tomar hasta 24 facturas').all();
const items = $input.all();
const OK = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif'];
const CLAVES = 'servicio (electricidad|gas), distribuidora, titular, cuit, nro_cliente, punto_suministro, mes_referencia, periodo_desde, periodo_hasta, dias, tarifa, potencia_contratada_kw, potencia_registrada_kw, energia_kwh_total, energia_pico_kwh, energia_valle_kwh, energia_resto_kwh, precio_pico, precio_valle, precio_resto, cargo_energia_total, cargo_potencia_unit, cargo_potencia_total, cos_phi, energia_reactiva_kvarh, recargo_factor_potencia, recargo_exceso_potencia, impuestos_total, importe_total, lectura_estimada, consumo_m3, confianza';
const SIS = 'Sos un analista de facturas de energía de Argentina (electricidad y gas). El archivo adjunto puede traer UNA factura o VARIAS (por ejemplo, un PDF con las facturas de muchos meses): extraé los datos de cada factura por separado, una por período, sin repetir la misma factura. No uses las tablas de consumos históricos como si fueran facturas. No inventes: si un dato no está, devolvé null. Números sin símbolos ni separador de miles, con punto decimal. mes_referencia es el mes de consumo en formato AAAA-MM (si el período abarca dos meses, el que tenga más días). periodo_desde y periodo_hasta en formato AAAA-MM-DD; dias es la cantidad de días del período. punto_suministro es el número de suministro, NIS, cuenta o medidor que identifica el punto y se repite igual todos los meses; NUNCA el número de factura, de comprobante o de liquidación, que cambia cada mes. nro_cliente: número de cliente o de cuenta, también fijo entre meses. La tarifa como figura (T1R, T1G, T2 BT, T3 MT, SGP2, etc.). potencia_contratada_kw y potencia_registrada_kw: si hay valores separados para pico y fuera de pico, usá el mayor; la registrada es la demanda máxima del período. energia_pico_kwh, energia_valle_kwh y energia_resto_kwh: consumo por banda horaria; precio_pico, precio_valle y precio_resto: pesos por kWh de cada banda. cargo_energia_total: suma de los cargos variables por energía. cargo_potencia_unit: pesos por kW de potencia (si no figura el unitario, null); cargo_potencia_total: total cobrado por potencia. cos_phi: factor de potencia como coseno fi, entre 0 y 1 (si la factura muestra tangente fi, convertila: cos = 1 / raíz(1 + tg²)). recargo_factor_potencia: monto cobrado por bajo factor de potencia o energía reactiva. recargo_exceso_potencia: monto cobrado por exceso de potencia (en gas, por exceso sobre la capacidad reservada). impuestos_total: suma de impuestos, tasas y contribuciones. lectura_estimada: true si la factura indica lectura estimada. consumo_m3: solo gas. confianza (0 a 1): tu certeza honesta para esa factura; bajala si está borrosa, cortada o no es una factura de energía. Respondé solo un objeto JSON {"facturas": [ ... ]} donde cada elemento tiene estas claves: ' + CLAVES + '.';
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
  const partes = [{ text: 'Archivo: ' + (meta.name || '') + (conArchivo ? '' : ' [el archivo no se pudo adjuntar: devolvé {"facturas": []}]') }];
  if (conArchivo) partes.push({ inline_data: { mime_type: mime, data: b64 } });
  out.push({ json: {
    archivo: meta.name || ('archivo ' + (i + 1)), link: meta.webViewLink || '', tiene_archivo: conArchivo,
    req: { systemInstruction: { parts: [{ text: SIS }] }, contents: [{ role: 'user', parts: partes }], generationConfig: { temperature: 0.1, maxOutputTokens: 32768, responseMimeType: 'application/json', thinkingConfig: { thinkingBudget: 0 } } }
  } });
}
return out;
