// Serveur API local pour le développement (équivalent de la fonction Vercel api/index.js).
// Usage : DATABASE_URL=postgres://... JWT_SECRET=<32+ caractères> node scripts/dev-api.mjs
// Le frontend en `npm run dev` appelle http://localhost:8000 (VITE_API_URL).
import http from 'node:http';

import handler from '../api/index.js';

const port = Number(process.env.PORT || 8000);

http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', async () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    if (raw) {
      try { req.body = JSON.parse(raw); } catch { req.body = raw; }
    }
    try {
      await handler(req, res);
    } catch (error) {
      console.error(error);
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    }
  });
}).listen(port, '127.0.0.1', () => console.log(`API locale : http://127.0.0.1:${port}`));
