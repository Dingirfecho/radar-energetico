// Arma el código del workflow (n8n Workflow SDK) pegando el motor y el informe en los nodos de código.
// Uso: node n8n/construir.js > n8n/workflow-sdk.ts
var fs = require('fs'), path = require('path');
var leer = function (f) { return fs.readFileSync(path.join(__dirname, f), 'utf8').replace(/\nif \(typeof module[^\n]*\n?/, '\n'); };
var perfil = process.argv[2] === "--liviano" ? "// El código completo se carga desde n8n/codigo (motor.js + informe.js + nodos/perfil-final.js)\nreturn $input.all();" : leer("codigo/motor.js") + "\n" + leer("codigo/informe.js") + "\n" + leer("nodos/perfil-final.js");
var J = JSON.stringify;
var DRIVE = "{ googleDriveOAuth2Api: { id: '1ruRAJUtUVwVXYTH', name: 'franciscoandino@ai-q.fit' } }";
var GEMINI = "{ googlePalmApi: { id: '1hhEA57CLZty6fM9', name: 'Google Gemini(PaLM) Api account' } }";
var code = `import { workflow, node, trigger, sticky, ifElse, expr } from '@n8n/workflow-sdk';

const recibir = trigger({
  type: 'n8n-nodes-base.webhook', version: 2.1,
  config: { name: 'Pedido de análisis (POST)', parameters: { httpMethod: 'POST', path: 'radar-energetico', responseMode: 'responseNode', options: { allowedOrigins: '*' } } },
  output: [{ body: { cliente: 'Supermercados Ejemplo SA', carpeta: 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp' } }]
});

const preparar = node({
  type: 'n8n-nodes-base.code', version: 2,
  config: { name: 'Preparar pedido', parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: ${J(fs.readFileSync(path.join(__dirname, 'nodos/preparar-pedido.js'), 'utf8'))} } },
  output: [{ run_id: 'RE-1', t0: 0, recibido: '2026-12-18T00:00:00.000Z', cliente: 'Supermercados Ejemplo SA', email: '', carpeta: 'x', folderId: '1AbCdEfGhIjKlMnOp', query: 'q' }]
});

const carpetaOk = ifElse({
  version: 2.2,
  config: { name: '¿Hay carpeta?', parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ leftValue: expr('{{ $json.folderId }}'), operator: { type: 'string', operation: 'notEmpty', singleValue: true }, rightValue: '' }], combinator: 'and' } } }
});

const listar = node({
  type: 'n8n-nodes-base.googleDrive', version: 3,
  config: {
    name: 'Listar facturas de la carpeta', alwaysOutputData: true,
    parameters: { resource: 'fileFolder', operation: 'search', searchMethod: 'query', queryString: expr('{{ $json.query }}'), returnAll: true, filter: {}, options: { fields: ['id', 'name', 'mimeType', 'webViewLink'] } },
    credentials: ${DRIVE}
  },
  output: [{ id: 'f1', name: 'factura_2026-01.pdf', mimeType: 'application/pdf', webViewLink: 'https://drive.google.com/file/d/f1/view' }]
});

const hayFacturas = ifElse({
  version: 2.2,
  config: { name: '¿Hay facturas?', parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ leftValue: expr('{{ $json.id || "" }}'), operator: { type: 'string', operation: 'notEmpty', singleValue: true }, rightValue: '' }], combinator: 'and' } } }
});

const limitar = node({
  type: 'n8n-nodes-base.limit', version: 1,
  config: { name: 'Tomar hasta 24 facturas', parameters: { maxItems: 24 } },
  output: [{ id: 'f1', name: 'factura_2026-01.pdf', mimeType: 'application/pdf', webViewLink: 'https://drive.google.com/file/d/f1/view' }]
});

const descargar = node({
  type: 'n8n-nodes-base.googleDrive', version: 3,
  config: {
    name: 'Descargar factura', onError: 'continueRegularOutput',
    parameters: { resource: 'file', operation: 'download', fileId: { __rl: true, mode: 'id', value: expr('{{ $json.id }}') }, options: {} },
    credentials: ${DRIVE}
  },
  output: [{ id: 'f1', name: 'factura_2026-01.pdf' }]
});

const armar = node({
  type: 'n8n-nodes-base.code', version: 2,
  config: { name: 'Armar lectura', parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: ${J(fs.readFileSync(path.join(__dirname, 'nodos/armar-lectura.js'), 'utf8'))} } },
  output: [{ archivo: 'factura_2026-01.pdf', link: '', tiene_archivo: true, req: {} }]
});

const leer = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: {
    name: 'LLM lee la factura', retryOnFail: true, maxTries: 3, waitBetweenTries: 3000, onError: 'continueRegularOutput',
    parameters: {
      method: 'POST', url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent',
      authentication: 'predefinedCredentialType', nodeCredentialType: 'googlePalmApi',
      sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.req) }}'),
      options: { timeout: 90000, batching: { batch: { batchSize: 3, batchInterval: 1500 } } }
    },
    credentials: ${GEMINI}
  },
  output: [{ candidates: [{ content: { parts: [{ text: '{}' }] } }] }]
});

const perfil = node({
  type: 'n8n-nodes-base.code', version: 2,
  config: { name: 'Perfil, mejoras y pool', parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: ${J(perfil)} } },
  output: [{ resultado: {}, nombre: 'Radar Energetico - x.html', folderId: '1AbCdEfGhIjKlMnOp', fila: {} }]
});

const guardar = node({
  type: 'n8n-nodes-base.googleDrive', version: 3,
  config: {
    name: 'Guardar informe en la carpeta', onError: 'continueRegularOutput',
    parameters: { resource: 'file', operation: 'upload', inputDataFieldName: 'data', name: expr('{{ $json.nombre }}'), driveId: { __rl: true, mode: 'list', value: 'My Drive' }, folderId: { __rl: true, mode: 'id', value: expr('{{ $json.folderId }}') }, options: { simplifyOutput: false } },
    credentials: ${DRIVE}
  },
  output: [{ id: 'inf1', name: 'Radar Energetico - x.html', webViewLink: 'https://drive.google.com/file/d/inf1/view' }]
});

const responder = node({
  type: 'n8n-nodes-base.respondToWebhook', version: 1.5,
  config: { name: 'Devolver resultado', parameters: { respondWith: 'json', responseBody: expr("{{ JSON.stringify(Object.assign({}, $('Perfil, mejoras y pool').first().json.resultado, { informe_url: $json.webViewLink || null })) }}"), options: { responseCode: 200 } } },
  output: [{ ok: true }]
});

const registrar = node({
  type: 'n8n-nodes-base.dataTable', version: 1.1,
  config: {
    name: 'Registrar en el tablero',
    parameters: {
      resource: 'row', operation: 'insert', dataTableId: { __rl: true, mode: 'id', value: '2ugl8RBzBw53Uvk3' },
      columns: { mappingMode: 'defineBelow', value: {
        run_id: expr("{{ $('Perfil, mejoras y pool').first().json.fila.run_id }}"),
        recibido: expr("{{ $('Perfil, mejoras y pool').first().json.fila.recibido }}"),
        cliente: expr("{{ $('Perfil, mejoras y pool').first().json.fila.cliente }}"),
        cuit: expr("{{ $('Perfil, mejoras y pool').first().json.fila.cuit }}"),
        carpeta: expr("{{ $('Perfil, mejoras y pool').first().json.fila.carpeta }}"),
        facturas: expr("{{ $('Perfil, mejoras y pool').first().json.fila.facturas }}"),
        suministros: expr("{{ $('Perfil, mejoras y pool').first().json.fila.suministros }}"),
        demanda_kw: expr("{{ $('Perfil, mejoras y pool').first().json.fila.demanda_kw }}"),
        importe_anual: expr("{{ $('Perfil, mejoras y pool').first().json.fila.importe_anual }}"),
        ahorro_mejoras: expr("{{ $('Perfil, mejoras y pool').first().json.fila.ahorro_mejoras }}"),
        ahorro_pool: expr("{{ $('Perfil, mejoras y pool').first().json.fila.ahorro_pool }}"),
        ahorro_total: expr("{{ $('Perfil, mejoras y pool').first().json.fila.ahorro_total }}"),
        recupero_unico: expr("{{ $('Perfil, mejoras y pool').first().json.fila.recupero_unico }}"),
        pool: expr("{{ $('Perfil, mejoras y pool').first().json.fila.pool }}"),
        elegibilidad: expr("{{ $('Perfil, mejoras y pool').first().json.fila.elegibilidad }}"),
        estado: expr("{{ $('Perfil, mejoras y pool').first().json.fila.estado }}"),
        informe_url: expr("{{ $('Guardar informe en la carpeta').first().json.webViewLink || '' }}"),
        ms: expr("{{ $('Perfil, mejoras y pool').first().json.fila.ms }}")
      }, schema: ${J(['run_id','recibido','cliente','cuit','carpeta','facturas','suministros','demanda_kw','importe_anual','ahorro_mejoras','ahorro_pool','ahorro_total','recupero_unico','pool','elegibilidad','estado','informe_url','ms'].map(function (c) { return { id: c, displayName: c, required: false, defaultMatch: false, display: true, type: ['facturas','suministros','demanda_kw','importe_anual','ahorro_mejoras','ahorro_pool','ahorro_total','recupero_unico','ms'].indexOf(c) >= 0 ? 'number' : 'string', canBeUsedToMatch: true }; }))} }
    }
  },
  output: [{ id: 1 }]
});

const error = node({
  type: 'n8n-nodes-base.respondToWebhook', version: 1.5,
  config: { name: 'Avisar que faltan facturas', parameters: { respondWith: 'json', responseBody: expr("{{ JSON.stringify({ estado: 'Sin facturas', motivo: $('Preparar pedido').first().json.folderId ? 'No encontramos facturas (PDF o imagen) en la carpeta, o la cuenta de Drive no tiene acceso. Compartí la carpeta y volvé a intentar.' : 'Falta el link de la carpeta de Google Drive (campo carpeta).' }) }}"), options: { responseCode: 400 } } },
  output: [{ ok: false }]
});

const nota = sticky('## Radar Energético (Eticorp)\\nEl cliente comparte una carpeta de Google Drive con 12 o más facturas de luz o gas (PDF o foto). El LLM solo lee cada factura; el perfil, la estacionalidad, las mejoras y la recomendación de pool los calculan reglas fijas (nodo Perfil, mejoras y pool, parámetros en PARAM). El informe HTML queda en la misma carpeta y el resumen en la tabla radar_energetico.\\n\\n**POST** /webhook/radar-energetico con { "cliente": "...", "carpeta": "link de Drive" }', [], { color: 4, width: 620, height: 240 });

export default workflow('radar-energetico', 'Eticorp · Radar Energético (facturas de Drive → perfil → pool)', { settings: { executionTimeout: 900, timezone: 'America/Argentina/Buenos_Aires' } })
  .add(recibir)
  .to(preparar)
  .to(carpetaOk
    .onTrue(listar.to(hayFacturas
      .onTrue(limitar.to(descargar).to(armar).to(leer).to(perfil).to(guardar).to(responder).to(registrar))
      .onFalse(error)))
    .onFalse(error))
  .add(nota)
  .group('Leer las facturas', [limitar, descargar, armar, leer], { description: 'Descarga cada PDF o imagen de la carpeta y el LLM extrae los datos de cada factura' })
  .group('Analizar y entregar', [perfil, guardar, responder, registrar], { description: 'Perfil anual, estacionalidad, mejoras con ahorro y pool recomendado; guarda el informe en Drive y en el tablero' });
`;
process.stdout.write(code);
