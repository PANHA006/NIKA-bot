import React, { useState } from 'react';
import { apiFetch, parseSafeJson } from '../api.js';

export default function VerifyPaymentPage({ onUnauthorized, onVerified }) {
  const [orderId, setOrderId] = useState('');
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState(null);

  const handleCheck = async (e) => {
    e.preventDefault();
    if (!orderId.trim()) return;

    try {
      setChecking(true);
      setNotice(null);
      const res = await apiFetch(
        '/api/payment/check',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ order_id: orderId.trim() }),
        },
        { onUnauthorized }
      );
      const data = await parseSafeJson(res);
      if (res.ok && data) {
        if (data.paid) {
          setNotice({ type: 'success', text: `✅ Order ${orderId.trim()} បានបង់ប្រាក់ជោគជ័យ!` });
          onVerified();
        } else {
          setNotice({ type: 'error', text: `⏳ Order ${orderId.trim()} មិនទាន់បានបង់ប្រាក់នៅឡើយទេ (${data.status || 'PENDING'})` });
        }
      } else {
        setNotice({ type: 'error', text: data?.error || 'មិនអាចពិនិត្យ Order នេះបានទេ' });
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setChecking(false);
    }
  };

  return (
    <section className="mat-card" style={{ padding: '24px', maxWidth: '600px' }}>
      <div style={{ marginBottom: '20px' }}>
        <h2 style={{ fontSize: '18px', fontWeight: 700, marginBottom: '6px' }}>🔍 ផ្ទៀងផ្ទាត់ការបង់ប្រាក់ (Verify Payment)</h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: '14px' }}>
          បញ្ចូល Order ID ដើម្បីពិនិត្យស្ថានភាព KHQR ជាមួយ Payment Gateway និង Activate VIP ដោយផ្ទាល់
        </p>
      </div>

      {notice && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '8px',
            marginBottom: '16px',
            backgroundColor: notice.type === 'success' ? '#e8f5e9' : '#ffebee',
            color: notice.type === 'success' ? '#2e7d32' : '#c62828',
            fontSize: '14px',
            fontWeight: 600,
          }}
        >
          {notice.text}
        </div>
      )}

      <form onSubmit={handleCheck}>
        <div style={{ marginBottom: '16px' }}>
          <label htmlFor="verify-order-id" style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
            Order ID *
          </label>
          <input
            id="verify-order-id"
            type="text"
            required
            placeholder="ឧ. NIKA-1700000000"
            value={orderId}
            onChange={(e) => setOrderId(e.target.value)}
            style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px' }}
          />
        </div>
        <button type="submit" disabled={checking} className="mat-btn mat-btn-primary" style={{ padding: '10px 22px' }}>
          <span>{checking ? 'កំពុងពិនិត្យ...' : 'ពិនិត្យការបង់ប្រាក់ (Check Status)'}</span>
        </button>
      </form>
    </section>
  );
}
