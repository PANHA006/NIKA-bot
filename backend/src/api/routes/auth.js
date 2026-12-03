import { Router } from 'express';
import {
  createAdminToken,
  isAdminPasswordConfigured,
  verifyAdminCredentials,
} from '../../services/authService.js';
import { requireAdminAuth } from '../../middlewares/auth.js';
import {
  ADMIN_COOKIE_NAME,
  isCookieSecure,
  serializeCookie,
} from '../../utils/cookies.js';

const router = Router();

/**
 * POST /api/auth/login - ចូលប្រើប្រាស់ Admin Dashboard
 */
router.post('/login', (req, res) => {
  const { username, password } = req.body || {};

  if (!username || !password) {
    return res.status(400).json({
      success: false,
      error: 'សូមបញ្ចូលឈ្មោះគណនី និងពាក្យសម្ងាត់',
    });
  }

  if (!isAdminPasswordConfigured()) {
    return res.status(503).json({
      success: false,
      error: 'ADMIN_PASSWORD មិនទាន់បានកំណត់នៅលើ Server ទេ',
    });
  }

  if (!verifyAdminCredentials(username, password)) {
    return res.status(401).json({
      success: false,
      error: 'ឈ្មោះគណនី ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវ',
    });
  }

  const normalizedUsername = String(username).trim();
  const { token, expiresAt } = createAdminToken(normalizedUsername);

  // httpOnly cookie សម្រាប់ Dashboard (JS អានមិនបាន → កាត់បន្ថយហានិភ័យ XSS លួច token)
  // នៅតែផ្ញើ token ក្នុង body ដើម្បីរក្សា API clients ចាស់ឱ្យដំណើរការ
  const maxAgeSeconds = Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
  res.setHeader(
    'Set-Cookie',
    serializeCookie(ADMIN_COOKIE_NAME, token, {
      maxAgeSeconds,
      secure: isCookieSecure(req),
    })
  );

  return res.json({
    success: true,
    token,
    expiresAt,
    user: {
      username: normalizedUsername,
      role: 'admin',
    },
  });
});

/**
 * POST /api/auth/logout - លុប cookie របស់ Admin
 * (Token ជា stateless — ការលុប cookie គឺគ្រប់គ្រាន់សម្រាប់ browser)
 */
router.post('/logout', (req, res) => {
  res.setHeader(
    'Set-Cookie',
    serializeCookie(ADMIN_COOKIE_NAME, '', { maxAgeSeconds: 0, secure: isCookieSecure(req) })
  );
  return res.json({ success: true });
});

/**
 * GET /api/auth/me - ពិនិត្យសុពលភាព Token បច្ចុប្បន្ន
 */
router.get('/me', requireAdminAuth, (req, res) => {
  return res.json({
    success: true,
    user: {
      username: req.admin.username,
      role: req.admin.role,
    },
  });
});

export default router;
