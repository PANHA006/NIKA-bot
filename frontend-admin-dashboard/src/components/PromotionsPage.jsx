import { useCallback, useEffect, useState } from 'react';
import { apiFetch, formatApiError, parseSafeJson } from '../api.js';

const EMPTY_FORM = {
  name: '',
  description: '',
  audience: 'ALL_USERS',
  monthlyPrice: '',
  lifetimePrice: '',
  startAt: '',
  endAt: '',
  isActive: true,
};

const FIELD_STYLE = {
  width: '100%',
  padding: '10px 12px',
  borderRadius: '6px',
  border: '1px solid #ddd',
  fontSize: '14px',
  boxSizing: 'border-box',
  backgroundColor: '#fff',
};

const toDatetimeLocal = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const getPromoStatusMeta = (promo) => {
  if (!promo.isActive) return { label: '⏸️ Paused', className: 'mat-chip-muted' };
  const now = Date.now();
  if (promo.startAt && new Date(promo.startAt).getTime() > now) {
    return { label: '🕒 Scheduled', className: 'mat-chip-amber' };
  }
  if (promo.endAt && new Date(promo.endAt).getTime() < now) {
    return { label: '⌛ Expired', className: 'mat-chip-danger' };
  }
  return { label: '✅ Active', className: 'mat-chip-success' };
};

export default function PromotionsPage({ onUnauthorized }) {
  const [promotions, setPromotions] = useState([]);
  const [basePrices, setBasePrices] = useState({ MONTHLY: 4, LIFETIME: 15 });
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [modalNotice, setModalNotice] = useState(null);
  const [modal, setModal] = useState({ open: false, mode: 'add', item: null });
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);

  const loadPromotions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/promotions', {}, { onUnauthorized });
      const data = await parseSafeJson(res);
      if (res.ok && data?.success) {
        setPromotions(data.data || []);
        if (data.basePrices) setBasePrices(data.basePrices);
      } else {
        setModalNotice({ type: 'error', text: formatApiError(res, data) });
      }
    } catch (err) {
      setModalNotice({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, [onUnauthorized]);

  useEffect(() => {
    loadPromotions();
  }, [loadPromotions]);

  const openAddModal = () => {
    setForm(EMPTY_FORM);
    setModalNotice(null);
    setModal({ open: true, mode: 'add', item: null });
  };

  const openEditModal = (item) => {
    setForm({
      name: item.name || '',
      description: item.description || '',
      audience: item.audience || 'ALL_USERS',
      monthlyPrice: item.monthlyPrice !== null ? String(item.monthlyPrice) : '',
      lifetimePrice: item.lifetimePrice !== null ? String(item.lifetimePrice) : '',
      startAt: toDatetimeLocal(item.startAt),
      endAt: toDatetimeLocal(item.endAt),
      isActive: Boolean(item.isActive),
    });
    setModalNotice(null);
    setModal({ open: true, mode: 'edit', item });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setModalNotice(null);
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim() || null,
        audience: form.audience,
        monthlyPrice: form.monthlyPrice === '' ? null : Number(form.monthlyPrice),
        lifetimePrice: form.lifetimePrice === '' ? null : Number(form.lifetimePrice),
        startAt: form.startAt ? new Date(form.startAt).toISOString() : null,
        endAt: form.endAt ? new Date(form.endAt).toISOString() : null,
        isActive: form.isActive,
      };

      const isEdit = modal.mode === 'edit' && modal.item?.id;
      const url = isEdit ? `/api/promotions/${modal.item.id}` : '/api/promotions';
      const method = isEdit ? 'PUT' : 'POST';

      const res = await apiFetch(
        url,
        {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
        { onUnauthorized }
      );
      const data = await parseSafeJson(res);
      if (res.ok && data?.success) {
        setModal({ open: false, mode: 'add', item: null });
        setNotice({
          type: 'success',
          text: isEdit ? 'បានកែប្រែ Promotion ជោគជ័យ!' : 'បានបង្កើត Promotion ថ្មីជោគជ័យ!',
        });
        await loadPromotions();
      } else {
        setModalNotice({ type: 'error', text: formatApiError(res, data) });
      }
    } catch (err) {
      setModalNotice({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (promo) => {
    try {
      const res = await apiFetch(
        `/api/promotions/${promo.id}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ isActive: !promo.isActive }),
        },
        { onUnauthorized }
      );
      const data = await parseSafeJson(res);
      if (res.ok && data?.success) {
        await loadPromotions();
      } else {
        setNotice({ type: 'error', text: formatApiError(res, data) });
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
  };

  const handleDelete = async (promo) => {
    if (!window.confirm(`លុប Promotion "${promo.name}"?`)) return;
    try {
      const res = await apiFetch(
        `/api/promotions/${promo.id}`,
        { method: 'DELETE' },
        { onUnauthorized }
      );
      const data = await parseSafeJson(res);
      if (res.ok && data?.success) {
        setNotice({ type: 'success', text: 'បានលុប Promotion ជោគជ័យ!' });
        await loadPromotions();
      } else {
        setNotice({ type: 'error', text: formatApiError(res, data) });
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <section className="stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', marginBottom: 0 }}>
        <div className="mat-card">
          <div className="stat-card-inner">
            <div className="stat-icon indigo">🌟</div>
            <div className="stat-info">
              <h3>Base Monthly Price</h3>
              <p>${Number(basePrices.MONTHLY).toFixed(2)}</p>
            </div>
          </div>
        </div>
        <div className="mat-card">
          <div className="stat-card-inner">
            <div className="stat-icon amber">👑</div>
            <div className="stat-info">
              <h3>Base Lifetime Price</h3>
              <p>${Number(basePrices.LIFETIME).toFixed(2)}</p>
            </div>
          </div>
        </div>
        <div className="mat-card">
          <div className="stat-card-inner">
            <div className="stat-icon emerald">🏷️</div>
            <div className="stat-info">
              <h3>Active Promotions</h3>
              <p>{promotions.filter((p) => p.isActive).length}</p>
            </div>
          </div>
        </div>
      </section>

      {notice && (
        <div
          className="mat-card"
          style={{
            padding: '12px 16px',
            borderColor: notice.type === 'error' ? '#fca5a5' : '#86efac',
            backgroundColor: notice.type === 'error' ? '#fef2f2' : '#f0fdf4',
            color: notice.type === 'error' ? '#b91c1c' : '#15803d',
            fontWeight: 500,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Close notice"
            style={{
              background: 'transparent',
              border: 'none',
              color: 'inherit',
              fontSize: '16px',
              cursor: 'pointer',
              lineHeight: 1,
              padding: '2px 4px',
            }}
          >
            ✕
          </button>
        </div>
      )}

      <section className="mat-table-container" style={{ marginTop: 0 }}>
        <div className="mat-table-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <h2>🏷️ Promotion Management</h2>
            <span className="mat-chip mat-chip-primary">{promotions.length} Promotions</span>
          </div>
          <button type="button" className="mat-btn mat-btn-primary" onClick={openAddModal}>
            + បន្ថែម Promotion
          </button>
        </div>

        <table className="mat-table">
            <thead>
              <tr>
                <th>ឈ្មោះ PROMOTION</th>
                <th>ក្រុមគោលដៅ</th>
                <th>MONTHLY</th>
                <th>LIFETIME</th>
                <th>រយៈពេល</th>
                <th>ស្ថានភាព</th>
                <th>ប្រើប្រាស់</th>
                <th>សកម្មភាព</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '36px' }}>
                    កំពុងទាញទិន្នន័យ...
                  </td>
                </tr>
              ) : promotions.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '36px' }}>
                    មិនទាន់មាន Promotion នៅឡើយទេ — ចុច &quot;+ បន្ថែម Promotion&quot; ដើម្បីបង្កើត
                  </td>
                </tr>
              ) : (
                promotions.map((p) => {
                  const statusMeta = getPromoStatusMeta(p);
                  return (
                    <tr key={p.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{p.name}</div>
                        {p.description && (
                          <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{p.description}</div>
                        )}
                      </td>
                      <td>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            whiteSpace: 'nowrap',
                            fontWeight: 600,
                            fontSize: '13px',
                            color: p.audience === 'FIRST_TIME_ONLY' ? '#4f46e5' : 'var(--text-secondary)',
                          }}
                        >
                          {p.audience === 'FIRST_TIME_ONLY' ? '🆕 First-Time Only' : '👥 All Users'}
                        </span>
                      </td>
                      <td style={{ fontWeight: 600 }}>
                        {p.monthlyPrice !== null ? (
                          <span>
                            <s style={{ color: 'var(--text-muted)', fontWeight: 400 }}>${basePrices.MONTHLY}</s>{' '}
                            <span style={{ color: '#15803d' }}>➜ ${p.monthlyPrice.toFixed(2)}</span>
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>-</span>
                        )}
                      </td>
                      <td style={{ fontWeight: 600 }}>
                        {p.lifetimePrice !== null ? (
                          <span>
                            <s style={{ color: 'var(--text-muted)', fontWeight: 400 }}>${basePrices.LIFETIME}</s>{' '}
                            <span style={{ color: '#15803d' }}>➜ ${p.lifetimePrice.toFixed(2)}</span>
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>-</span>
                        )}
                      </td>
                      <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                        <div>{p.startAt ? `ចាប់ពី: ${new Date(p.startAt).toLocaleDateString('km-KH')}` : 'ចាប់ផ្ដើមភ្លាម'}</div>
                        <div>{p.endAt ? `ដល់: ${new Date(p.endAt).toLocaleDateString('km-KH')}` : 'គ្មានថ្ងៃផុតកំណត់'}</div>
                      </td>
                      <td>
                        <span className={`mat-chip ${statusMeta.className}`}>{statusMeta.label}</span>
                      </td>
                      <td>{p.usageCount || 0} ដង</td>
                      <td>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            type="button"
                            className="mat-btn"
                            onClick={() => handleToggleActive(p)}
                            title={p.isActive ? 'បិទបណ្ដោះអាសន្ន' : 'បើកដំណើរការ'}
                            style={{ padding: '6px 10px', fontSize: '12px', border: '1px solid var(--border-divider)' }}
                          >
                            {p.isActive ? '⏸️' : '▶️'}
                          </button>
                          <button
                            type="button"
                            className="mat-btn"
                            onClick={() => openEditModal(p)}
                            title="Edit Promotion"
                            style={{ padding: '6px 10px', fontSize: '12px', border: '1px solid var(--border-divider)' }}
                          >
                            ✏️
                          </button>
                          <button
                            type="button"
                            className="mat-btn"
                            onClick={() => handleDelete(p)}
                            title="Delete Promotion"
                            style={{ padding: '6px 10px', fontSize: '12px', border: '1px solid #fca5a5', backgroundColor: '#fee2e2', color: '#dc2626' }}
                          >
                            🗑️
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
      </section>

      {modal.open && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setModal({ open: false, mode: 'add', item: null })}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            zIndex: 1000,
          }}
        >
          <div
            className="mat-card"
            style={{ width: '100%', maxWidth: '520px', padding: '24px', maxHeight: '90vh', overflowY: 'auto', boxShadow: 'var(--elevation-3)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>
                {modal.mode === 'edit' ? '✏️ កែប្រែ Promotion' : '🏷️ បង្កើត Promotion ថ្មី'}
              </h2>
              <button
                type="button"
                onClick={() => setModal({ open: false, mode: 'add', item: null })}
                aria-label="Close modal"
                style={{ border: 'none', background: 'transparent', fontSize: '18px', cursor: 'pointer', color: '#64748b' }}
              >
                ✕
              </button>
            </div>

            {modalNotice && (
              <div
                role="alert"
                style={{
                  marginBottom: '14px',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  backgroundColor: modalNotice.type === 'error' ? '#fef2f2' : '#f0fdf4',
                  border: `1px solid ${modalNotice.type === 'error' ? '#fca5a5' : '#86efac'}`,
                  color: modalNotice.type === 'error' ? '#b91c1c' : '#15803d',
                  fontSize: '13px',
                  fontWeight: 500,
                }}
              >
                {modalNotice.text}
              </div>
            )}
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  ឈ្មោះ Promotion *
                </label>
                <input
                  type="text"
                  style={FIELD_STYLE}
                  required
                  placeholder="ឧ. First Month $1 ឬ 2-Month Deploy Promo"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  ការពិពណ៌នា (Optional)
                </label>
                <input
                  type="text"
                  style={FIELD_STYLE}
                  placeholder="បរិយាយខ្លីៗ..."
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  ក្រុមគោលដៅ (Audience)
                </label>
                <select
                  style={FIELD_STYLE}
                  value={form.audience}
                  onChange={(e) => setForm((f) => ({ ...f, audience: e.target.value }))}
                >
                  <option value="ALL_USERS">👥 All Users (គ្រប់ User ទាំងអស់)</option>
                  <option value="FIRST_TIME_ONLY">🆕 First-Time Only (User ទិញលើកដំបូង)</option>
                </select>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                    តម្លៃ Monthly ថ្មី (ដើម ${basePrices.MONTHLY})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    style={FIELD_STYLE}
                    placeholder="ទុកទទេបើមិនបញ្ចុះ"
                    value={form.monthlyPrice}
                    onChange={(e) => setForm((f) => ({ ...f, monthlyPrice: e.target.value }))}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                    តម្លៃ Lifetime ថ្មី (ដើម ${basePrices.LIFETIME})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    style={FIELD_STYLE}
                    placeholder="ទុកទទេបើមិនបញ្ចុះ"
                    value={form.lifetimePrice}
                    onChange={(e) => setForm((f) => ({ ...f, lifetimePrice: e.target.value }))}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                    ថ្ងៃចាប់ផ្ដើម (Optional)
                  </label>
                  <input
                    type="datetime-local"
                    style={FIELD_STYLE}
                    value={form.startAt}
                    onChange={(e) => setForm((f) => ({ ...f, startAt: e.target.value }))}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                    ថ្ងៃបញ្ចប់ (Optional)
                  </label>
                  <input
                    type="datetime-local"
                    style={FIELD_STYLE}
                    value={form.endAt}
                    onChange={(e) => setForm((f) => ({ ...f, endAt: e.target.value }))}
                  />
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
                />
                <span>បើកដំណើរការភ្លាម (Active)</span>
              </label>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                <button
                  type="button"
                  className="mat-btn"
                  onClick={() => setModal({ open: false, mode: 'add', item: null })}
                  style={{ border: '1px solid var(--border-divider)' }}
                >
                  បោះបង់
                </button>
                <button type="submit" className="mat-btn mat-btn-primary" disabled={submitting}>
                  {submitting ? 'កំពុងរក្សាទុក...' : 'រក្សាទុក Promotion'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
