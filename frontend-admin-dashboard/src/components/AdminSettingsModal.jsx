import { useEffect, useState } from 'react';
import { apiFetch, formatApiError, parseSafeJson } from '../api.js';

const FIELD_STYLE = {
  width: '100%',
  padding: '10px 12px',
  borderRadius: '6px',
  border: '1px solid #ddd',
  fontSize: '14px',
  boxSizing: 'border-box',
  backgroundColor: '#fff',
};

export default function AdminSettingsModal({
  isOpen,
  adminUser,
  onClose,
  onLogout,
  onUnauthorized,
}) {
  const [supportUsername, setSupportUsername] = useState('');
  const [serviceHours, setServiceHours] = useState('');
  const [gatewayAccountId, setGatewayAccountId] = useState('');
  const [gatewayMerchantName, setGatewayMerchantName] = useState('');
  const [gatewayStoreLabel, setGatewayStoreLabel] = useState('');
  const [paymentMaintenanceEnabled, setPaymentMaintenanceEnabled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setNotice(null);
    setLoading(true);
    apiFetch('/api/settings/admin', {}, { onUnauthorized })
      .then(async (res) => {
        const data = await parseSafeJson(res);
        if (cancelled) return;
        if (res.ok && data?.success) {
          setSupportUsername(data.data?.supportUsername || '');
          setServiceHours(data.data?.serviceHours || '');
          setGatewayAccountId(data.data?.gatewayAccountId || '');
          setGatewayMerchantName(data.data?.gatewayMerchantName || '');
          setGatewayStoreLabel(data.data?.gatewayStoreLabel || '');
          setPaymentMaintenanceEnabled(Boolean(data.data?.paymentMaintenanceEnabled));
        } else {
          setNotice({ type: 'error', text: formatApiError(res, data) });
        }
      })
      .catch((err) => {
        if (!cancelled) setNotice({ type: 'error', text: err.message });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, onUnauthorized]);

  if (!isOpen) return null;

  const cleanPreviewUsername = supportUsername.trim().replace(/^@+/, '') || 'users_your_baby';

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const res = await apiFetch(
        '/api/settings/admin',
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            supportUsername: supportUsername.trim(),
            serviceHours: serviceHours.trim(),
            gatewayAccountId: gatewayAccountId.trim(),
            gatewayMerchantName: gatewayMerchantName.trim(),
            gatewayStoreLabel: gatewayStoreLabel.trim(),
            paymentMaintenanceEnabled,
          }),
        },
        { onUnauthorized }
      );
      const data = await parseSafeJson(res);
      if (res.ok && data?.success) {
        setSupportUsername(data.data?.supportUsername || supportUsername.trim());
        setServiceHours(data.data?.serviceHours || serviceHours.trim());
        setNotice({
          type: 'success',
          text: data.message || 'បានរក្សាទុកព័ត៌មាន Admin និងអាប់ដេតទៅ Telegram Bot ជោគជ័យ!',
        });
      } else {
        setNotice({ type: 'error', text: formatApiError(res, data) });
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setSaving(false);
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
        style={{ width: '100%', maxWidth: '520px', maxHeight: '90vh', overflowY: 'auto', padding: '24px', boxShadow: 'var(--elevation-3)' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>
            ⚙️ ការកំណត់គណនី Admin
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            style={{ background: 'transparent', border: 'none', fontSize: '18px', cursor: 'pointer', color: 'var(--text-secondary)' }}
          >
            ✕
          </button>
        </div>

        <div
          style={{
            padding: '12px 14px',
            borderRadius: '8px',
            backgroundColor: '#f8fafc',
            border: '1px solid var(--border-divider)',
            marginBottom: '16px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>គណនី Admin កំពុងប្រើប្រាស់</div>
            <div style={{ fontSize: '15px', fontWeight: 700 }}>👤 {adminUser?.username || 'admin'}</div>
          </div>
          <span className="mat-chip mat-chip-primary">Administrator</span>
        </div>

        {notice && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: '8px',
              marginBottom: '14px',
              backgroundColor: notice.type === 'error' ? '#fef2f2' : '#f0fdf4',
              border: `1px solid ${notice.type === 'error' ? '#fecaca' : '#86efac'}`,
              color: notice.type === 'error' ? '#b91c1c' : '#15803d',
              fontSize: '13px',
              fontWeight: 600,
            }}
          >
            {notice.text}
          </div>
        )}

        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
              Telegram Admin Username (បង្ហាញក្នុង Bot) *
            </label>
            <input
              type="text"
              style={FIELD_STYLE}
              required
              disabled={loading}
              placeholder="ឧ. users_your_baby"
              value={supportUsername}
              onChange={(e) => setSupportUsername(e.target.value)}
            />
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
              តំណភ្ជាប់ក្នុង Bot៖ <code>https://t.me/{cleanPreviewUsername}</code>
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
              ម៉ោងបម្រើសេវាកម្ម (Service Hours) *
            </label>
            <input
              type="text"
              style={FIELD_STYLE}
              required
              disabled={loading}
              placeholder="8:00 AM - 10:00 PM រៀងរាល់ថ្ងៃ"
              value={serviceHours}
              onChange={(e) => setServiceHours(e.target.value)}
            />
          </div>

          <div
            style={{
              paddingTop: '12px',
              marginTop: '4px',
              borderTop: '1px solid var(--border-divider)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
              💳 គណនីទទួលប្រាក់ Bakong KHQR
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                Bakong Account ID *
              </label>
              <input
                type="text"
                style={FIELD_STYLE}
                required
                disabled={loading}
                placeholder="ឧ. lao_panha@bkrt"
                value={gatewayAccountId}
                onChange={(e) => setGatewayAccountId(e.target.value)}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  Merchant Name *
                </label>
                <input
                  type="text"
                  style={FIELD_STYLE}
                  required
                  disabled={loading}
                  placeholder="ឧ. NIKA payment"
                  value={gatewayMerchantName}
                  onChange={(e) => setGatewayMerchantName(e.target.value)}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  Store Label
                </label>
                <input
                  type="text"
                  style={FIELD_STYLE}
                  disabled={loading}
                  placeholder="NIKA Telegram Bot"
                  value={gatewayStoreLabel}
                  onChange={(e) => setGatewayStoreLabel(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div
            style={{
              padding: '12px 14px',
              borderRadius: '8px',
              border: `1px solid ${paymentMaintenanceEnabled ? '#fcd34d' : 'var(--border-divider)'}`,
              backgroundColor: paymentMaintenanceEnabled ? '#fffbeb' : '#f8fafc',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            <div>
              <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                🔧 ផ្អាកការបង់ប្រាក់ស្វ័យប្រវត្តិ (Maintenance Mode)
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                {paymentMaintenanceEnabled
                  ? 'កំពុងផ្អាក៖ User នឹងឃើញសារជូនដំណឹង និងប៊ូតុង 📞 ទាក់ទង Admin'
                  : 'ដំណើរការធម្មតា៖ User អាចបង្កើត KHQR និងផ្ទៀងផ្ទាត់ស្វ័យប្រវត្តិ'}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={paymentMaintenanceEnabled}
              disabled={loading || saving}
              onClick={() => setPaymentMaintenanceEnabled((prev) => !prev)}
              style={{
                width: '48px',
                height: '26px',
                borderRadius: '999px',
                border: 'none',
                padding: '3px',
                cursor: loading || saving ? 'not-allowed' : 'pointer',
                backgroundColor: paymentMaintenanceEnabled ? '#f59e0b' : '#cbd5e1',
                display: 'flex',
                alignItems: 'center',
                justifyContent: paymentMaintenanceEnabled ? 'flex-end' : 'flex-start',
                transition: 'background-color 0.2s ease',
                flexShrink: 0,
              }}
            >
              <span
                style={{
                  width: '20px',
                  height: '20px',
                  borderRadius: '50%',
                  backgroundColor: '#fff',
                  boxShadow: '0 1px 2px rgba(0,0,0,0.2)',
                }}
              />
            </button>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '10px',
              marginTop: '8px',
              paddingTop: '14px',
              borderTop: '1px solid var(--border-divider)',
            }}
          >
            <button
              type="button"
              className="mat-btn"
              onClick={onLogout}
              style={{
                backgroundColor: '#fee2e2',
                color: '#b91c1c',
                border: '1px solid #fecaca',
              }}
            >
              <span>🚪</span>
              <span>ចាកចេញ</span>
            </button>

            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                className="mat-btn"
                onClick={onClose}
                style={{ border: '1px solid var(--border-divider)' }}
              >
                បោះបង់
              </button>
              <button type="submit" className="mat-btn mat-btn-primary" disabled={saving || loading}>
                {saving ? 'កំពុងរក្សាទុក...' : 'រក្សាទុក'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
