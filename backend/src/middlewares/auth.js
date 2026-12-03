import { verifyAdminToken } from '../services/authService.js';
import { ADMIN_COOKIE_NAME, parseCookie } from '../utils/cookies.js';

/**
 * Middleware សម្រាប់ការពារ Admin API routes។
 * ទទួល token ពី ២ កន្លែង៖
 *  ១. `Authorization: Bearer <token>` (API clients / backward compatible)
 *  ២. httpOnly cookie `nika_admin_token` (Admin Dashboard — ការពារ XSS លួច token)
 */
export function requireAdminAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const bearerToken = match ? match[1].trim() : '';
  const token = bearerToken || parseCookie(req.headers.cookie, ADMIN_COOKIE_NAME) || '';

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
