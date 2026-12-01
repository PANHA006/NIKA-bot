import { Router } from 'express';
import {
  createAdminToken,
  isAdminPasswordConfigured,
  verifyAdminCredentials,
} from '../../services/authService.js';
import { requireAdminAuth } from '../../middlewares/auth.js';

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
