import { Router } from 'express';
import { clearLogEntries, queryLogEntries } from '../../services/logBufferService.js';
import { sendServerError } from '../../utils/httpError.js';

const router = Router();

// GET /api/logs - ទាញបញ្ជី Logs តាម Category (ALL, USER, ADMIN, TOOL, ERROR)
router.get('/', (req, res) => {
  try {
    const { category = 'ALL', level = 'ALL', search = '', limit = '100' } = req.query;
    const result = queryLogEntries({ category, level, search, limit });
    return res.json({
      success: true,
      data: result.items,
      counts: result.counts,
    });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// DELETE /api/logs - សម្អាត Logs ក្នុង Buffer
router.delete('/', (req, res) => {
  try {
    const cleared = clearLogEntries();
    return res.json({
      success: true,
      message: `បានសម្អាត Logs ចំនួន ${cleared} ជោគជ័យ`,
      cleared,
    });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

export default router;
