# Radar Energético

Solución de Eticorp para bajar el costo de energía de una empresa a partir de sus facturas.
El cliente comparte una carpeta de Google Drive con 12 o más facturas de luz o gas (PDF o foto) y el flujo de n8n:

1. **Lee las facturas** de la carpeta. Un LLM extrae los datos de cada una (tarifa, potencia contratada y registrada, kWh por franja, precios, factor de potencia, recargos, importe, lectura estimada).
2. **Arma el perfil** de cada punto de suministro: consumo anual, demanda máxima, factor de carga, franjas horarias, precio por kWh y su tendencia, y la **estacionalidad** (índice por estación, amplitud, pico de verano o de invierno).
3. **Propone mejoras** con ahorro anual estimado, ordenadas primero las que no requieren inversión:
   - Potencia contratada ajustada al pico estacional real (el mes más alto de los últimos 12, con 5% de margen), o subirla si hay multas por exceso.
   - Energía reactiva: recargos por bajo coseno fi y los kVAr a compensar.
   - Tarifa mal asignada (T2 con menos de 10 kW, T1 con más de 10 kW, T2 con más de 50 kW, categorías de gas SGP).
   - Consumo en horario pico que se puede pasar a valle.
   - Errores: lecturas estimadas, meses con $/kWh fuera de lo normal y facturas duplicadas (recupero único).
   - Preparación del pico de verano o de invierno.
4. **Ayuda a elegir el pool** de energía de Eticorp:
   - Elegibilidad: compra directa en el mercado mayorista desde 300 kW por punto de suministro (Res. SE 400/2025 y 293/2026). Entre 100 y 300 kW queda en lista de espera.
   - Puntaje de ajuste del perfil para tres pools: **Base** (contrato térmico a plazo, para consumo parejo), **Renovable** (MATER, para consumo diurno) y **Mixto estacional** (base a plazo y picos al spot, para consumo estacional).
   - Volumen a contratar en MWh/año y ahorro de referencia, a validar con las cotizaciones del pool.
5. **Entrega**: guarda un informe HTML con la marca Eticorp en la misma carpeta de Drive, devuelve el resultado en JSON y registra una fila en la tabla `radar_energetico` de n8n.

![Informe de ejemplo](docs/informe-ejemplo.png)

## Cómo se usa

```
POST https://fedeandino.app.n8n.cloud/webhook/radar-energetico-api
{ "cliente": "Nombre de la empresa", "carpeta": "https://drive.google.com/drive/folders/..." }
```

La carpeta tiene que estar compartida con la cuenta de Google Drive que usa el flujo. Si la carpeta no tiene facturas o no hay acceso, responde `400` con el motivo.

## Estructura

| Ruta | Qué es |
| --- | --- |
| `n8n/codigo/motor.js` | Reglas de análisis: perfil, estacionalidad, mejoras y pool. Parámetros en `PARAM`. |
| `n8n/codigo/informe.js` | Informe HTML con la marca Eticorp. |
| `n8n/nodos/*.js` | Código de los otros nodos (preparar pedido, armar la lectura del LLM, cierre del nodo de análisis). |
| `pruebas/` | Facturas ficticias y scripts para probar el motor y el informe sin n8n. |

El workflow vive solo en n8n (no se versiona acá). El nodo **Perfil, mejoras y pool** contiene `motor.js` + `informe.js` + `nodos/perfil-final.js` tal cual. Si se cambia una regla, hay que cambiarla en los dos lados.

## Cómo lee las facturas

- Un archivo puede traer una factura o varias (por ejemplo, un PDF con todo el año): el LLM devuelve una por período.
- Las facturas se agrupan por punto de suministro: mismo número de suministro o de cliente. Si el LLM lee mal el número algún mes, se unen los grupos con igual titular, distribuidora y potencia contratada que no repiten meses.
- Si la factura muestra tangente fi o porcentaje, se convierte a coseno fi.
- Los días del período salen de las fechas si la factura no los trae.
- Un mes se marca como desvío si su $/kWh de energía supera en 25% a sus meses vecinos (así los aumentos de tarifa no cuentan como errores).
- Si el LLM no responde a un archivo (por ejemplo, un timeout por alta demanda), el workflow lo reintenta de a uno antes de armar el informe. Solo queda "Para revisar" si falla también el reintento.

## Oferta Eticorp (siempre hay una)

Cada informe termina con "Qué le ofrece Eticorp", también para clientes de menos de 300 kW o sin mejoras:

- **300 kW o más por punto:** el pool (compra en el mercado mayorista, Res. SE 400/2025).
- **Generación solar propia** (usuario-generador, Ley 27.424, hasta 300 kW y hasta la potencia contratada), cotizada en compra conjunta.
- **Reserva de lugar en el pool** para los que no llegan a 300 kW.
- **Unificar suministros** si el mismo titular suma 300 kW entre varios puntos.
- **Revisión de la potencia contratada** si las facturas no la muestran.

Si falta un dato, el ahorro queda "a definir": no se inventa.

El encabezado del informe muestra primero el **ahorro anual que le ofrece Eticorp**: mejoras + pool + solar (el solar aclara que requiere inversión). Las tarjetas en $ 0 no se muestran.

**Picos de demanda:** si la factura no trae la potencia contratada y lo cobrado por potencia sigue a la demanda registrada de cada mes (correlación > 0,7 y $/kW parejo en los últimos 6 meses), se propone bajar un 10% el pico en los meses que superan la mediana, con el $/kW de las últimas facturas. Si no se puede confirmar cómo se cobra la potencia, se ofrece "Control de los picos de demanda" sin ahorro calculado.

## Correrlo

- **Formulario:** `https://fedeandino.app.n8n.cloud/form/radar-energetico` (con el workflow publicado). Se completa el cliente y el link de la carpeta; el informe aparece en la misma carpeta en 1 a 3 minutos.
- **API:** el `POST` de arriba.

## Probar sin n8n

```
node pruebas/probar-motor.js     # imprime el análisis de 22 facturas ficticias
node pruebas/probar-informe.js   # genera pruebas/informe-ejemplo.html
```

## Supuestos a validar

Los valores de referencia están en `PARAM` (motor.js) y se cambian ahí:

- Ahorro del pool sobre el componente energía: Base 15%, Renovable 10%, Mixto 12%. Reemplazar por cotizaciones reales.
- Precio del kW: el unitario de la factura; si no figura, cargo total de potencia ÷ potencia contratada; si tampoco, $ 8.500 por kW-mes de referencia.
- Corrimiento de consumo pico a valle: 20%.
- Solar: 1.500 kWh por kWp al año y cobertura del 60% del consumo diurno; ahorro solo sobre el cargo de energía.
- Umbrales: 300 kW para comprar en el mercado mayorista, 100 kW para la lista de espera, coseno fi mínimo 0,95.
