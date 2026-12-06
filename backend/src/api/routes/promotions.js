import { Router } from 'express';
import { prisma } from '../../database/prisma.js';
import { BASE_PRICES } from '../../config/pricing.js';
import { sendServerError } from '../../utils/httpError.js';

const router = Router();
const VALID_AUDIENCES = new Set(['ALL_USERS', 'FIRST_TIME_ONLY']);

const parseOptionalPrice = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return Number.NaN;
  return Number(num.toFixed(2));
};

const parseOptionalDate = (value) => {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? 'INVALID' : d;
};

// GET /api/promotions - List all promotions + base prices
router.get('/', async (req, res) => {
  try {
    const promotions = await prisma.promotion.findMany({
      orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
      include: {
        _count: { select: { payments: true } },
      },
    });

    const data = promotions.map((p) => ({
      ...p,
      monthlyPrice: p.monthlyPrice !== null ? Number(p.monthlyPrice) : null,
      lifetimePrice: p.lifetimePrice !== null ? Number(p.lifetimePrice) : null,
      usageCount: p._count?.payments ?? 0,
    }));

    return res.json({
      success: true,
      basePrices: BASE_PRICES,
      data,
    });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// POST /api/promotions - Create a new promotion
router.post('/', async (req, res) => {
  try {
    const {
      name,
      description = null,
      audience = 'ALL_USERS',
      monthlyPrice = null,
      lifetimePrice = null,
      isActive = true,
      startAt = null,
      endAt = null,
    } = req.body || {};

    const cleanName = String(name || '').trim();
    const cleanAudience = String(audience || 'ALL_USERS').trim().toUpperCase();
    const parsedMonthly = parseOptionalPrice(monthlyPrice);
    const parsedLifetime = parseOptionalPrice(lifetimePrice);
    const parsedStart = parseOptionalDate(startAt);
    const parsedEnd = parseOptionalDate(endAt);

    if (!cleanName) {
      return res.status(400).json({ success: false, error: 'សូមបញ្ចូលឈ្មោះ Promotion' });
    }
    if (!VALID_AUDIENCES.has(cleanAudience)) {
      return res.status(400).json({ success: false, error: 'Audience មិនត្រឹមត្រូវទេ' });
    }
    if (Number.isNaN(parsedMonthly) || Number.isNaN(parsedLifetime)) {
      return res.status(400).json({ success: false, error: 'តម្លៃ Promotion ត្រូវតែធំជាង 0' });
    }
    if (parsedMonthly === null && parsedLifetime === null) {
      return res.status(400).json({
        success: false,
        error: 'សូមបញ្ចូលតម្លៃបញ្ចុះសម្រាប់ Monthly ឬ Lifetime យ៉ាងតិច ១',
      });
    }
    if (parsedStart === 'INVALID' || parsedEnd === 'INVALID') {
      return res.status(400).json({ success: false, error: 'ទម្រង់កាលបរិច្ឆេទមិនត្រឹមត្រូវទេ' });
    }
    if (parsedStart && parsedEnd && parsedStart > parsedEnd) {
      return res.status(400).json({
        success: false,
        error: 'ថ្ងៃចាប់ផ្ដើមមិនអាចធំជាងថ្ងៃបញ្ចប់បានទេ',
      });
    }

    const created = await prisma.promotion.create({
      data: {
        name: cleanName,
        description: description ? String(description).trim() : null,
        audience: cleanAudience,
        monthlyPrice: parsedMonthly,
        lifetimePrice: parsedLifetime,
        isActive: Boolean(isActive),
        startAt: parsedStart,
        endAt: parsedEnd,
      },
    });

    return res.status(201).json({
      success: true,
      data: {
        ...created,
        monthlyPrice: created.monthlyPrice !== null ? Number(created.monthlyPrice) : null,
        lifetimePrice: created.lifetimePrice !== null ? Number(created.lifetimePrice) : null,
      },
    });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// PUT /api/promotions/:id - Update or toggle a promotion
router.put('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, error: 'Invalid promotion ID' });
    }

    const existing = await prisma.promotion.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, error: 'រកមិនឃើញ Promotion នេះទេ' });
    }

    const body = req.body || {};
    const updateData = {};

    if (body.name !== undefined) {
      const cleanName = String(body.name || '').trim();
      if (!cleanName) {
        return res.status(400).json({ success: false, error: 'សូមបញ្ចូលឈ្មោះ Promotion' });
      }
      updateData.name = cleanName;
    }
    if (body.description !== undefined) {
      updateData.description = body.description ? String(body.description).trim() : null;
    }
    if (body.audience !== undefined) {
      const cleanAudience = String(body.audience || '').trim().toUpperCase();
      if (!VALID_AUDIENCES.has(cleanAudience)) {
        return res.status(400).json({ success: false, error: 'Audience មិនត្រឹមត្រូវទេ' });
      }
      updateData.audience = cleanAudience;
    }
    if (body.monthlyPrice !== undefined) {
      const parsed = parseOptionalPrice(body.monthlyPrice);
      if (Number.isNaN(parsed)) {
        return res.status(400).json({ success: false, error: 'តម្លៃ Monthly ត្រូវតែធំជាង 0' });
      }
      updateData.monthlyPrice = parsed;
    }
    if (body.lifetimePrice !== undefined) {
      const parsed = parseOptionalPrice(body.lifetimePrice);
      if (Number.isNaN(parsed)) {
        return res.status(400).json({ success: false, error: 'តម្លៃ Lifetime ត្រូវតែធំជាង 0' });
      }
      updateData.lifetimePrice = parsed;
    }
    if (body.isActive !== undefined) {
      updateData.isActive = Boolean(body.isActive);
    }
    if (body.startAt !== undefined) {
      const parsed = parseOptionalDate(body.startAt);
      if (parsed === 'INVALID') {
        return res.status(400).json({ success: false, error: 'ថ្ងៃចាប់ផ្ដើមមិនត្រឹមត្រូវទេ' });
      }
      updateData.startAt = parsed;
    }
    if (body.endAt !== undefined) {
      const parsed = parseOptionalDate(body.endAt);
      if (parsed === 'INVALID') {
        return res.status(400).json({ success: false, error: 'ថ្ងៃបញ្ចប់មិនត្រឹមត្រូវទេ' });
      }
      updateData.endAt = parsed;
    }

    const nextMonthly =
      updateData.monthlyPrice !== undefined ? updateData.monthlyPrice : existing.monthlyPrice;
    const nextLifetime =
      updateData.lifetimePrice !== undefined ? updateData.lifetimePrice : existing.lifetimePrice;
    if (nextMonthly === null && nextLifetime === null) {
      return res.status(400).json({
        success: false,
        error: 'សូមបញ្ចូលតម្លៃបញ្ចុះសម្រាប់ Monthly ឬ Lifetime យ៉ាងតិច ១',
      });
    }

    const nextStart = updateData.startAt !== undefined ? updateData.startAt : existing.startAt;
    const nextEnd = updateData.endAt !== undefined ? updateData.endAt : existing.endAt;
    if (nextStart && nextEnd && nextStart > nextEnd) {
      return res.status(400).json({
        success: false,
        error: 'ថ្ងៃចាប់ផ្ដើមមិនអាចធំជាងថ្ងៃបញ្ចប់បានទេ',
      });
    }

    const updated = await prisma.promotion.update({
      where: { id },
      data: updateData,
    });

    return res.json({
      success: true,
      data: {
        ...updated,
        monthlyPrice: updated.monthlyPrice !== null ? Number(updated.monthlyPrice) : null,
        lifetimePrice: updated.lifetimePrice !== null ? Number(updated.lifetimePrice) : null,
      },
    });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// DELETE /api/promotions/:id - Delete a promotion
router.delete('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, error: 'Invalid promotion ID' });
    }

    const existing = await prisma.promotion.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, error: 'រកមិនឃើញ Promotion នេះទេ' });
    }

    await prisma.promotion.delete({ where: { id } });
    return res.json({ success: true, message: 'បានលុប Promotion ជោគជ័យ' });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

export default router;
