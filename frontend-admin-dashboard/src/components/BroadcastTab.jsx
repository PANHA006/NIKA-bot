import React, { useState, useEffect, useRef } from 'react';
import { apiFetch, parseSafeJson } from '../api.js';
import PaginationBar from './PaginationBar.jsx';

export default function BroadcastTab({
  broadcastLogs,
  summary,
  pagination,
  searchInput,
  onSearchChange,
  targetFilter,
  onTargetFilterChange,
  onPageChange,
  isSendModalOpen,
  onOpenSendModal,
  onCloseSendModal,
  initialLoading,
  onUnauthorized,
  onSent,
}) {
  const [adForm, setAdForm] = useState({
    title: '',
    message: '',
    targetGroup: 'ALL',
    buttonText: '',
    buttonUrl: '',
    photoUrl: '',
  });
  const [adSending, setAdSending] = useState(false);
  const [adNotice, setAdNotice] = useState(null);

  const handleSendAd = async (e) => {
    e.preventDefault();
    if (!adForm.message.trim()) return;

    try {
      setAdSending(true);
      setAdNotice(null);
      const res = await apiFetch(
        '/api/broadcast/send',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(adForm),
        },
        { onUnauthorized }
      );
      const data = await parseSafeJson(res);
      if (res.ok && data?.success) {
        // 202 = បានដាក់ក្នុង Job Queue (ផ្សាយនៅ Background) — បង្ហាញថាកំពុងដំណើរការ
        const isQueued = res.status === 202 || data?.queued === true;
        setAdNotice({
          type: 'success',
          text: isQueued
            ? `${data.message}\n🔄 ស្ថានភាព៖ កំពុងផ្សាយ... (Log #${data.logId})`
            : data.message,
        });
        setAdForm({ title: '', message: '', targetGroup: 'ALL', buttonText: '', buttonUrl: '', photoUrl: '' });
        onSent();
        onCloseSendModal();
      } else {
        setAdNotice({ type: 'error', text: data?.error || 'បរាជ័យក្នុងការផ្ញើ Ad' });
      }
    } catch (err) {
      setAdNotice({ type: 'error', text: err.message });
    } finally {
      setAdSending(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Summary Cards */}
      {summary && (
        <section className="stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', marginBottom: 0 }}>
          <div className="mat-card">
            <div className="stat-card-inner">
              <div className="stat-icon indigo">📢</div>
              <div className="stat-info">
                <h3>Total Campaigns</h3>
                <p>{summary.totalCampaigns ?? 0}</p>
              </div>
            </div>
          </div>
          <div className="mat-card">
            <div className="stat-card-inner">
              <div className="stat-icon emerald">✅</div>
              <div className="stat-info">
                <h3>Total Sent</h3>
                <p>{summary.totalSent ?? 0}</p>
              </div>
            </div>
          </div>
          <div className="mat-card">
            <div className="stat-card-inner">
              <div className="stat-icon" style={{ backgroundColor: '#fee2e2', color: '#b91c1c' }}>❌</div>
              <div className="stat-info">
                <h3>Total Failed</h3>
                <p>{summary.totalFailed ?? 0}</p>
              </div>
            </div>
          </div>
          <div className="mat-card">
            <div className="stat-card-inner">
              <div className="stat-icon amber">⚡</div>
              <div className="stat-info">
                <h3>Ads Today</h3>
                <p>{summary.campaignsToday ?? 0}</p>
              </div>
            </div>
          </div>
        </section>
      )}

      {adNotice?.type === 'success' && (
        <div
          role="status"
          style={{
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: '#e8f5e9',
            color: '#2e7d32',
            fontSize: '14px',
            fontWeight: 600,
          }}
        >
          {adNotice.text}
        </div>
      )}

      {/* Ads Logs Table */}
      <section className="mat-table-container">
        <div className="mat-table-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <h2>📜 ប្រវត្តិការបាញ់ Ads កន្លងមក</h2>
            <span className="mat-chip mat-chip-primary">{pagination?.total ?? broadcastLogs.length} យុទ្ធនាការ</span>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="search"
              placeholder="🔍 ស្វែងរក Campaign ឬខ្លឹមសារ..."
              value={searchInput}
              onChange={(e) => onSearchChange(e.target.value)}
              style={{
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-divider)',
                fontSize: '13px',
                minWidth: '220px',
              }}
            />
            <select
              value={targetFilter}
              onChange={(e) => onTargetFilterChange(e.target.value)}
              style={{
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-divider)',
                fontSize: '13px',
                backgroundColor: '#fff',
              }}
            >
              <option value="ALL_GROUPS">ក្រុមគោលដៅទាំងអស់</option>
              <option value="ALL">👥 ALL Users</option>
              <option value="FREE">⚪ FREE Users</option>
              <option value="VIP">👑 VIP Members</option>
            </select>
            <button
              type="button"
              className="mat-btn mat-btn-primary"
              onClick={() => {
                setAdNotice(null);
                onOpenSendModal();
              }}
              style={{ padding: '8px 14px', fontSize: '13px' }}
            >
              <span>📢</span>
              <span>Send Ads</span>
            </button>
          </div>
        </div>

        <table className="mat-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Campaign</th>
              <th>Target</th>
              <th>ផ្ញើជោគជ័យ</th>
              <th>បរាជ័យ (Blocked)</th>
              <th>កាលបរិច្ឆេទ</th>
            </tr>
          </thead>
          <tbody>
            {broadcastLogs.length === 0 ? (
              <tr>
                <td colSpan="6" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '36px' }}>
                  {initialLoading ? 'កំពុងទាញយកទិន្នន័យ...' : 'មិនទាន់មានប្រវត្តិបាញ់ Ad ទេ'}
                </td>
              </tr>
            ) : (
              broadcastLogs.map((log) => (
                <tr key={log.id}>
                  <td>#{log.id}</td>
                  <td style={{ fontWeight: 600 }}>{log.title}</td>
                  <td>
                    <span className="mat-chip mat-chip-primary">{log.targetGroup}</span>
                  </td>
                  <td style={{ color: 'var(--success-text)', fontWeight: 600 }}>{log.sentCount} នាក់</td>
                  <td style={{ color: '#d32f2f' }}>{log.failedCount}</td>
                  <td>{new Date(log.createdAt).toLocaleString('km-KH')}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <PaginationBar pagination={pagination} onPageChange={onPageChange} />
      </section>

      {/* Send Ads Modal */}
      {isSendModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={onCloseSendModal}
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
              maxWidth: '640px',
              padding: '24px',
              boxShadow: 'var(--elevation-3)',
              maxHeight: '90vh',
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2 style={{ fontSize: '18px', fontWeight: 700 }}>📢 បាញ់សារផ្សាយពាណិជ្ជកម្ម (Send Ads)</h2>
              <button
                type="button"
                onClick={onCloseSendModal}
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

            {adNotice?.type === 'error' && (
              <div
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
                {adNotice.text}
              </div>
            )}

            <form onSubmit={handleSendAd}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', marginBottom: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                    ចំណងជើងយុទ្ធនាការ (Campaign Title)
                  </label>
                  <input
                    type="text"
                    placeholder="ឧ. Promotion បញ្ចុះតម្លៃ 50%"
                    value={adForm.title}
                    onChange={(e) => setAdForm({ ...adForm, title: e.target.value })}
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                    ផ្ញើទៅកាន់ក្រុមគោលដៅ (Target Group)
                  </label>
                  <select
                    value={adForm.targetGroup}
                    onChange={(e) => setAdForm({ ...adForm, targetGroup: e.target.value })}
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px', backgroundColor: '#fff' }}
                  >
                    <option value="ALL">👥 អ្នកប្រើប្រាស់ទាំងអស់ (All Users)</option>
                    <option value="FREE">⚪ Free Users តែប៉ុណ្ណោះ</option>
                    <option value="VIP">👑 VIP Members តែប៉ុណ្ណោះ</option>
                  </select>
                </div>
              </div>

              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  ខ្លឹមសារសារពាណិជ្ជកម្ម (Ad Message - Markdown) *
                </label>
                <textarea
                  rows="4"
                  required
                  placeholder="សរសេរខ្លឹមសារផ្សាយពាណិជ្ជកម្មនៅទីនេះ... (គាំទ្រ **bold**, _italic_)"
                  value={adForm.message}
                  onChange={(e) => setAdForm({ ...adForm, message: e.target.value })}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px', fontFamily: 'inherit' }}
                ></textarea>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', marginBottom: '20px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                    អក្សរលើប៊ូតុង (Button Text - Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="ឧ. 🚀 មើលព័ត៌មានលម្អិត"
                    value={adForm.buttonText}
                    onChange={(e) => setAdForm({ ...adForm, buttonText: e.target.value })}
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                    តំណភ្ជាប់ប៊ូតុង (Button URL - Optional)
                  </label>
                  <input
                    type="url"
                    placeholder="https://t.me/your_channel"
                    value={adForm.buttonUrl}
                    onChange={(e) => setAdForm({ ...adForm, buttonUrl: e.target.value })}
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px' }}
                  />
                </div>
              </div>

              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  រូបភាពភ្ជាប់ (Photo URL - Optional)
                </label>
                <input
                  type="url"
                  placeholder="https://example.com/banner.jpg"
                  value={adForm.photoUrl}
                  onChange={(e) => setAdForm({ ...adForm, photoUrl: e.target.value })}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px' }}
                />
                <p style={{ margin: '6px 0 0', fontSize: '12px', color: '#888' }}>
                  បើមាន សារនឹងផ្ញើជា Photo ជាមួយ Caption។
                </p>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  className="mat-btn"
                  onClick={onCloseSendModal}
                  style={{ padding: '10px 18px', border: '1px solid var(--border-divider)' }}
                >
                  បោះបង់
                </button>
                <button
                  type="submit"
                  disabled={adSending}
                  className="mat-btn mat-btn-primary"
                  style={{ padding: '10px 22px', fontSize: '14px' }}
                >
                  <span>📢</span>
                  <span>{adSending ? 'កំពុងបាញ់ Ad...' : 'បាញ់សារឥឡូវនេះ (Send)'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
