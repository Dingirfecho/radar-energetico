var motor = require('../n8n/codigo/motor.js'), inf = require('../n8n/codigo/informe.js');
var r = motor.analizar(require('./generar-ejemplo.js')(), 'Supermercados Ejemplo SA');
require('fs').writeFileSync(__dirname + '/informe-ejemplo.html', inf.informeHTML(r, '18/12/2026'));
console.log('ok');
