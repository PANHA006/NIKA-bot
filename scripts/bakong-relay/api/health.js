export default function handler(req, res) {
  res.status(200).json({
    ok: true,
    service: 'bakong-verify-relay',
    timestamp: new Date().toISOString(),
  });
}
