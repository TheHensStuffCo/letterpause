'use strict';

// Starts the pretend engine and then waits to be killed, like an app that crashes.
const { pretendEngine } = require('./pretend-app');

pretendEngine(process.argv[2]).start().then((result) => process.send(result));
setInterval(() => {}, 1000);
