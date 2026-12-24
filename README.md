# Radar Energético

Solución de Eticorp para bajar el costo de energía de una empresa a partir de sus facturas.
Con 12 o más facturas de luz o gas (PDF o foto), el Radar:

1. **Lee las facturas.** Un LLM extrae los datos de cada una (tarifa, potencia contratada y registrada, kWh por franja, precios, factor de potencia, recargos, importe, lectura estimada).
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
5. **Entrega**: arma un informe con la marca Eticorp, que se ve en la app y se guarda en PDF.

![Informe de ejemplo](docs/informe-ejemplo.png)

## Cómo se usa

**App, para el cliente.** Se registra solo en `#/registro`, sube sus facturas y ve desde cuánto y hasta cuánto puede ahorrar por año. No ve el informe: cuando está listo, le llega un aviso al equipo con sus datos para llamarlo.

**App, para el equipo de Eticorp.** Entra con su cuenta, ve a los clientes que se registraron, puede cargar otros, corrige lecturas y ve los informes. Anda en la computadora y se instala en el celular desde el navegador.

**Formulario de n8n.** Para un análisis suelto desde una carpeta de Google Drive compartida con la cuenta del flujo. Pide usuario de n8n.

## Cómo funciona la app

1. Los archivos van a Supabase (depósito privado `facturas`) y se registran en la tabla `archivos`.
2. "Generar informe" llama a la función `radar`, que abre un análisis y le avisa a n8n con un pase de un solo uso.
3. n8n usa el pase para pedir las facturas, el LLM lee las nuevas (de a 20 por ronda) y las reglas calculan el resultado.
4. n8n entrega lecturas, resultado e informe con el mismo pase. Cada factura se lee una sola vez: las siguientes corridas usan la lectura guardada con las correcciones del equipo.

El webhook de n8n no tiene datos propios: sin un pase vigente, la app no le entrega nada.

**Lo que ve el cliente.** `mi_estado()` devuelve solo sus archivos y dos montos redondeados hacia abajo: "más de" (las mejoras calculadas con sus facturas) y "hasta" (suma paneles y pool, con la aclaración de que es una estimación; se oculta si pasa el 60% del gasto). El primero no se muestra si es menor a $ 100.000 o mayor al 30% del gasto, que suele ser un error de lectura. Los límites (60 archivos y 5 análisis por día por cliente, 60 análisis y 100 registros por día en total) están en `0002_registro_clientes.sql`.

**Cuentas del equipo.** Un administrador crea un link de un solo uso (vence en 7 días) y la persona elige su mail y contraseña. Con otro link se cambia la contraseña. Los permisos los aplica la base de datos (RLS): una cuenta sin perfil activo no ve nada.

**Primer administrador.** Se crea el link a mano, con un token largo al azar:

```sql
insert into public.invitaciones (nombre, rol, token_hash) values ('Nombre', 'admin', encode(sha256('TOKEN'), 'hex'));
```

y se abre `#/activar/TOKEN` en la app.

## Desarrollo

```
cd app && npm install && npm run dev   # local
npm run build                          # genera app/dist
```

`app/.env` apunta al proyecto de Supabase de pruebas. La rama `gh-pages` tiene la app compilada y se publica en `radar.ai-q.fit` (el dominio sale de `app/public/CNAME`).

## Estructura

| Ruta | Qué es |
| --- | --- |
| `app/` | App web (React). |
| `supabase/migrations/` | Tablas, permisos y funciones de la base. |
| `supabase/functions/radar/` | Servidor de la app: análisis, cuentas y la conexión con n8n. |
| `n8n/codigo/motor.js` | Reglas de análisis: perfil, estacionalidad, mejoras y pool. Parámetros en `PARAM`. |
| `n8n/codigo/informe.js` | Informe HTML con la marca Eticorp. |
| `pruebas/` | Facturas ficticias y scripts para probar el motor y el informe sin n8n. |

El workflow vive solo en n8n (no se versiona acá). El nodo **Perfil, mejoras y pool** contiene `motor.js` + `informe.js` y un cierre propio. Si se cambia una regla, hay que cambiarla en los dos lados.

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

**Control de la lectura:** el LLM copia cada renglón de energía y de potencia y la suma la hace el workflow; si lee menos facturas que las que encontró en el archivo, reintenta. El motor descarta un cargo idéntico repetido en 3 meses o más con consumos distintos, usa la suma de las bandas si el total no cierra y, si el consumo "valle" de dos meses o más no entra en 6 horas por noche a la demanda máxima, trata esa banda como diurna y lo deja aclarado en el informe para confirmarlo con la distribuidora. Prueba: `node pruebas/probar-lectura.js`.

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
