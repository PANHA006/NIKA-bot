import { logger } from './logger.js';

/**
 * ឆ្លើយតបកំហុស API ដោយមិនលាក់ព័ត៌មានខាងក្នុង (stack, ឈ្មោះ table, query) នៅ production។
 *
 * ហេតុអ្វីត្រូវការ៖ route នីមួយៗមាន catch ផ្ទាល់ខ្លួន ដែលឆ្លងកាត់ central error handler
 * របស់ Express។ បើវាផ្ញើ `error.message` ត្រង់ៗ នោះព័ត៌មានខាងក្នុងនឹងលេចទៅ client។
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {unknown} error
 * @param {{ field?: 'error'|'message', message?: string }} [options]
 */
export const sendServerError = (req, res, error, { field = 'error', message } = {}) => {
  const status = Number(error?.status || error?.statusCode) || 500;

  if (req?.log) {
    req.log.error({ err: error }, 'API route error');
  } else {
    logger.error({ err: error }, '❌ API route error');
  }

  const isProd = process.env.NODE_ENV === 'production';
  const fallback = message || 'មានបញ្ហាខាងក្នុង system';
  const detail = isProd ? fallback : error?.message || fallback;

  const payload = { success: false, [field]: detail };
  if (req?.id) payload.requestId = req.id;

  return res.status(status).json(payload);
};
