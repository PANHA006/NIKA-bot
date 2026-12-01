/**
 * Parse and clamp pagination & search query parameters for Admin list endpoints.
 */
export function parsePaginationParams(query = {}, { defaultLimit = 20, maxLimit = 100 } = {}) {
  const parsedPage = Number.parseInt(query.page, 10);
  const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

  const parsedLimit = Number.parseInt(query.limit, 10);
  const limit =
    Number.isFinite(parsedLimit) && parsedLimit >= 1
      ? Math.min(maxLimit, parsedLimit)
      : defaultLimit;

  const skip = (page - 1) * limit;
  const search = typeof query.search === 'string' ? query.search.trim() : '';

  return { page, limit, skip, search };
}

/**
 * Build standard pagination metadata for API responses.
 */
export function buildPaginationMeta(page, limit, total) {
  const safeTotal = Number.isFinite(total) && total >= 0 ? total : 0;
  const totalPages = Math.max(1, Math.ceil(safeTotal / limit));
  return {
    page,
    limit,
    total: safeTotal,
    totalPages,
  };
}
