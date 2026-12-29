import { forwardCheckTransactionByMd5 } from '../../lib/forwardBakong.js';

export default async function handler(req, res) {
  const result = await forwardCheckTransactionByMd5({
    method: req.method,
    headers: req.headers,
    body: req.body,
  });

  for (const [k, v] of Object.entries(result.headers)) {
    res.setHeader(k, v);
  }
  res.status(result.status).send(result.body);
}
