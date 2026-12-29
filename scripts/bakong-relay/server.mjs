import http from 'node:http';
import { forwardCheckTransactionByMd5 } from './lib/forwardBakong.js';

const PORT = Number(process.env.PORT || 8787);

const readBody = (req) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });

const server = http.createServer(async (req, res) => {
  const url = (req.url || '').split('?')[0];

  if (req.method === 'GET' && (url === '/health' || url === '/api/health')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: 'bakong-verify-relay', timestamp: new Date().toISOString() }));
    return;
  }

  if (url === '/v1/check_transaction_by_md5' || url === '/api/v1/check_transaction_by_md5') {
    const rawBody = await readBody(req).catch(() => '');
    const result = await forwardCheckTransactionByMd5({
      method: req.method,
      headers: req.headers,
      body: rawBody,
    });
    res.writeHead(result.status, result.headers);
    res.end(result.body);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not Found' }));
});

server.listen(PORT, () => {
  console.log(`Bakong Verify Relay listening on http://0.0.0.0:${PORT}`);
});
