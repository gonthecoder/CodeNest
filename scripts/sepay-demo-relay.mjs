import { createServer, request } from 'node:http';

const apiPort = Number(process.env.PORT || 3000);
const relayPort = Number(process.env.SEPAY_RELAY_PORT || 8787);

createServer((incoming, outgoing) => {
  const path = incoming.url?.split('?')[0];
  const ipn = incoming.method === 'POST' && path === '/payments/sepay/ipn';
  const callback =
    incoming.method === 'GET' && path === '/payments/sepay/return';
  if (!ipn && !callback) {
    outgoing.writeHead(404).end();
    return;
  }

  const headers = {};
  for (const key of ['content-type', 'content-length', 'x-secret-key']) {
    if (incoming.headers[key]) headers[key] = incoming.headers[key];
  }
  const upstream = request(
    {
      hostname: '127.0.0.1',
      port: apiPort,
      method: incoming.method,
      path: incoming.url,
      headers,
      timeout: 15_000,
    },
    (response) => {
      outgoing.writeHead(response.statusCode, response.headers);
      response.pipe(outgoing);
    },
  );
  upstream.on('timeout', () => upstream.destroy());
  upstream.on('error', () => {
    if (outgoing.headersSent) outgoing.destroy();
    else outgoing.writeHead(502).end();
  });
  incoming.on('aborted', () => upstream.destroy());
  incoming.pipe(upstream);
}).listen(relayPort, '127.0.0.1', () => {
  console.log(`SePay relay listening at http://127.0.0.1:${relayPort}`);
});
