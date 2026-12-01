import { verifyAdminToken } from '../services/authService.js';

/**
 * Middleware សម្រាប់ការពារ Admin API routes ដោយតម្រូវឱ្យមាន Bearer token ត្រឹមត្រូវ។
 */
export function requireAdminAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : '';

  const result = verifyAdminToken(token);
  if (!result.valid) {
    return res.status(401).json({
      success: false,
      error: 'Unauthorized',
    });
  }

  req.admin = result.payload;
  return next();
}
