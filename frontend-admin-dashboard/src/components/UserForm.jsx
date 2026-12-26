import { useState, useEffect } from 'react';
import { apiFetch, parseSafeJson } from '../api.js';
import { validateUserInput } from '../utils/dashboardHelpers.js';

export default function UserForm({
  isOpen = false,
  mode = 'add',
  selectedUser = null,
  onClose,
  onUnauthorized,
  onSaved,
}) {
  const isEdit = mode === 'edit';
  const [telegramId, setTelegramId] = useState('');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [planType, setPlanType] = useState('NONE');
  const [isBanned, setIsBanned] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    setNotice(null);
    if (isEdit && selectedUser) {
      setTelegramId(selectedUser.telegramId || '');
      setName(selectedUser.name || '');
      setUsername(selectedUser.username || '');
      setPlanType(selectedUser.vipPlan || 'NONE');
      setIsBanned(Boolean(selectedUser.isBanned));
    } else {
      setTelegramId('');
      setName('');
      setUsername('');
      setPlanType('NONE');
      setIsBanned(false);
    }
  }, [isOpen, isEdit, selectedUser]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validation = validateUserInput({ telegramId, name, isEdit });
    if (!validation.valid) {
      setNotice({ type: 'error', text: validation.error });
      return;
    }

    try {
      setSubmitting(true);
      setNotice(null);

      const url = isEdit ? `/api/users/${selectedUser.id}` : '/api/users';
      const method = isEdit ? 'PUT' : 'POST';
      const body = isEdit
        ? { name: name.trim(), username: username.trim(), planType, isBanned }
        : { telegramId: telegramId.trim(), name: name.trim(), username: username.trim(), planType, isBanned };

      const res = await apiFetch(
        url,
        {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
        { onUnauthorized }
      );
      const data = await parseSafeJson(res);

      if (res.ok && data?.success) {
        onSaved();
        onClose();
      } else {
        setNotice({ type: 'error', text: data?.error || data?.message || 'ប្រតិបត្តិការបរាជ័យ' });
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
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
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '520px',
          padding: '24px',
          boxShadow: 'var(--elevation-3)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 700 }}>
            {isEdit ? '✏️ កែប្រែព័ត៌មាន User (Edit User)' : '➕ បន្ថែម User ថ្មី (Add User)'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            style={{
              background: 'transparent',
              border: 'none',
              fontSize: '18px',
              cursor: 'pointer',
              color: 'var(--text-secondary)',
              padding: '4px 8px',
            }}
          >
            ✕
          </button>
        </div>

        {notice && (
          <div
            role="status"
            style={{
              padding: '10px 14px',
              borderRadius: '8px',
              marginBottom: '16px',
              backgroundColor: '#ffebee',
              color: '#c62828',
              fontSize: '13px',
              fontWeight: 600,
            }}
          >
            {notice.text}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: '14px' }}>
            <label htmlFor="modal-telegram-id" style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
              Telegram ID *
            </label>
            <input
              id="modal-telegram-id"
              type="text"
              required={!isEdit}
              disabled={isEdit}
              placeholder="ឧ. 123456789"
              value={telegramId}
              onChange={(e) => setTelegramId(e.target.value)}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '6px',
                border: '1px solid #ddd',
                fontSize: '14px',
                backgroundColor: isEdit ? '#f8fafc' : '#fff',
              }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
            <div>
              <label htmlFor="modal-user-name" style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                ឈ្មោះ (Name) *
              </label>
              <input
                id="modal-user-name"
                type="text"
                required
                placeholder="ឧ. Sokha"
                value={name}
                onChange={(e) => setName(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px' }}
              />
            </div>

            <div>
              <label htmlFor="modal-user-username" style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                Username (Optional)
              </label>
              <input
                id="modal-user-username"
                type="text"
                placeholder="ឧ. sokha_dev"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px' }}
              />
            </div>
          </div>

          <div style={{ marginBottom: '16px' }}>
            <label htmlFor="modal-user-plan" style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
              កញ្ចប់សមាជិក (VIP Plan)
            </label>
            <select
              id="modal-user-plan"
              value={planType}
              onChange={(e) => setPlanType(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px', backgroundColor: '#fff' }}
            >
              <option value="NONE">⚪ Free User (គ្មាន VIP)</option>
              {planType === 'TRIAL' && (
                <option value="TRIAL">🎁 VIP Free Trial (រក្សាទុក Trial បច្ចុប្បន្ន)</option>
              )}
              <option value="MONTHLY">🌟 VIP Monthly (30 ថ្ងៃ)</option>
              <option value="LIFETIME">👑 VIP Lifetime</option>
            </select>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 600, color: '#b91c1c', marginBottom: '20px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={isBanned}
              onChange={(e) => setIsBanned(e.target.checked)}
            />
            <span>🚫 បិទសិទ្ធិអ្នកប្រើប្រាស់ (Ban User)</span>
          </label>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <button
              type="button"
              className="mat-btn"
              onClick={onClose}
              style={{ padding: '10px 18px', border: '1px solid var(--border-divider)' }}
            >
              បោះបង់
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="mat-btn mat-btn-primary"
              style={{ padding: '10px 22px' }}
            >
              {submitting ? 'កំពុងរក្សាទុក...' : isEdit ? 'រក្សាទុកការកែប្រែ' : 'បង្កើត User ថ្មី'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
