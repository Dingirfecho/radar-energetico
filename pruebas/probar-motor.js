var motor = require('../n8n/codigo/motor.js');
var r = motor.analizar(require('./generar-ejemplo.js')(), 'Cliente de prueba');
console.log(JSON.stringify(r, function (k, v) { return k === 'meses' ? '[' + v.length + ' meses]' : v; }, 2));
