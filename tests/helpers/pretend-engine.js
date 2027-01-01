'use strict';

// Stands in for llama-server in tests. PRETEND_ENGINE says how it behaves.
const fs = require('node:fs');
const http = require('node:http');

const args = process.argv.slice(2);
const mode = process.env.PRETEND_ENGINE || 'normal';
const onProcessor = args.includes('--device');
const log = (line) => fs.appendFileSync(process.env.PRETEND_LOG, line + '\n');
log('start ' + (onProcessor ? 'processor ' : 'graphics ') + process.pid);
if (mode === 'no-graphics' && !onProcessor) process.exit(1);
if (mode === 'never-starts') process.exit(1);

http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(mode === 'slow-start' ? 503 : 200).end('{}');
    return;
  }
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    if (req.headers.authorization !== 'Bearer ' + process.env.LLAMA_API_KEY) {
      res.writeHead(401).end('{}');
      return;
    }
    log('ask ' + req.url);
    if (mode === 'graphics-fault' && !onProcessor) process.exit(1);
    if (mode === 'silent') return;
    const verdict = JSON.parse(body).prompt.includes('gift cards today') ? 'fraud' : 'genuine';
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ content: JSON.stringify({ verdict }), stop: true, stop_type: 'eos', truncated: false }));
  });
}).listen(Number(args[args.indexOf('--port') + 1]), args[args.indexOf('--host') + 1]);
