import { useState } from 'react';
import StatsGrid from './StatsGrid.jsx';
import { apiFetch, parseSafeJson } from '../api.js';
import {
  calcVipRate,
  formatAmount,
  getDbStatusColor,
  getPaymentStatusMeta,
  getUserActivityStatus,
} from '../utils/dashboardHelpers.js';

export default function DashboardPage({
  stats,
  users,
  payments,
  paymentsSummary,
  channels = [],
  thumbnails = [],
  onNavigate,
  onAddUser,
  onUnauthorized,
}) {
  const [backingUp, setBackingUp] = useState(false);
  const [backupNotice, setBackupNotice] = useState(null);

  const handleBackupSync = async () => {
    if (backingUp) return;
    try {
      setBackingUp(true);
      setBackupNotice(null);
      const res = await apiFetch('/api/backup/create', { method: 'POST' }, { onUnauthorized });
      const data = await parseSafeJson(res);
      if (res.ok && data?.success && data.data) {
        const sizeKb = Math.max(1, Math.round((data.data.sizeBytes || 0) / 1024));
        setBackupNotice({
          type: 'success',
          filename: data.data.filename,
          text: `✅ បានបង្កើត Backup "${data.data.filename}" (${sizeKb} KB) — Windows Docker នឹង Auto-Sync ក្នុង ~30 វិនាទី។`,
        });
      } else {
        setBackupNotice({
          type: 'error',
          text: data?.error || 'មិនអាចបង្កើត Backup បានទេ',
        });
      }
    } catch {
      setBackupNotice({ type: 'error', text: 'មានបញ្ហាក្នុងការភ្ជាប់ API' });
    } finally {
      setBackingUp(false);
    }
  };
  const recentUsers = users.slice(0, 20);
  const recentPayments = payments.slice(0, 20);
  const recentChannels = channels.slice(0, 20);
  const recentVideos = thumbnails.slice(0, 20);
  const vipRate = calcVipRate(stats.vipSubscribers, stats.totalUsers);

  const quickActions = [
    { icon: '➕', label: 'Add User', onClick: onAddUser },
    { icon: '➕', label: 'Add Video', onClick: () => onNavigate('videos-add') },
    { icon: '🛡️', label: 'Channel Recovery', onClick: () => onNavigate('channels-recovery') },
    {
      icon: '🔄',
      label: backingUp ? 'Backing up...' : 'Backup DB (Sync to Windows)',
      onClick: handleBackupSync,
      disabled: backingUp,
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* 1. KPI Stats Grid (6 cards) */}
      <StatsGrid stats={stats} />

      {/* 2. Quick Actions Bar */}
      <section
        className="mat-card"
        style={{
          padding: '14px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-secondary)' }}>
          ⚡ ចូលប្រើរហ័ស (Quick Actions)
        </span>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          {quickActions.map((action) => (
            <button
              key={action.label}
              type="button"
              className="mat-btn"
              disabled={action.disabled}
              onClick={action.onClick}
              style={{
                padding: '8px 14px',
                fontSize: '13px',
                border: '1px solid var(--border-divider)',
                backgroundColor: '#fff',
                opacity: action.disabled ? 0.6 : 1,
              }}
            >
              <span>{action.icon}</span>
              <span>{action.label}</span>
            </button>
          ))}
        </div>
      </section>

      {backupNotice && (
        <div
          role="status"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: backupNotice.type === 'error' ? '#ffebee' : '#e8f5e9',
            color: backupNotice.type === 'error' ? '#c62828' : '#2e7d32',
            fontSize: '13px',
            fontWeight: 600,
          }}
        >
          <span>{backupNotice.text}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {backupNotice.filename && (
              <a
                href={`/api/backup/download/${encodeURIComponent(backupNotice.filename)}`}
                style={{ color: 'inherit', textDecoration: 'underline', fontWeight: 700 }}
              >
                📥 Download
              </a>
            )}
            <button
              type="button"
              onClick={() => setBackupNotice(null)}
              style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '15px' }}
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* 3. Two-Column Recent Activity */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
          gap: '20px',
        }}
      >
        {/* Left: Recent Users */}
        <section className="mat-table-container" style={{ height: '480px', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div className="mat-table-header" style={{ flexShrink: 0 }}>
            <h2>👥 អ្នកប្រើប្រាស់ថ្មីៗ (Recent Users)</h2>
            <button
              type="button"
              className="link-btn"
              onClick={() => onNavigate('users')}
              style={{ background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}
            >
              មើលទាំងអស់ →
            </button>
          </div>
          <div style={{ flex: 1, overflowY: 'auto' }}>
          <table className="mat-table">
            <thead style={{ position: 'sticky', top: 0, zIndex: 1 }}>
              <tr>
                <th>ឈ្មោះ</th>
                <th>VIP</th>
                <th>ស្ថានភាព</th>
              </tr>
            </thead>
            <tbody>
              {recentUsers.length === 0 ? (
                <tr>
                  <td colSpan="3" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '24px' }}>
                    មិនទាន់មានទិន្នន័យ User ទេ
                  </td>
                </tr>
              ) : (
                recentUsers.map((u) => {
                  const activity = getUserActivityStatus(u.lastActive);
                  return (
                    <tr key={u.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{u.name}</div>
                        <small style={{ color: 'var(--text-secondary)' }}>
                          {u.username ? `@${u.username}` : u.telegramId}
                        </small>
                      </td>
                      <td>
                        {u.vipPlan ? (
                          <span className="mat-chip mat-chip-amber">👑 {u.vipPlan}</span>
                        ) : (
                          <span className="mat-chip mat-chip-muted">Free</span>
                        )}
                      </td>
                      <td>
                        {u.isBanned ? (
                          <span className="mat-chip mat-chip-danger">🚫 Banned</span>
                        ) : (
                          <span className={`mat-chip ${activity.chipClass}`}>{activity.label}</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          </div>
        </section>

        {/* Right: Recent Payments */}
        <section className="mat-table-container" style={{ height: '480px', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div className="mat-table-header" style={{ flexShrink: 0 }}>
            <h2>💳 ការទូទាត់ថ្មីៗ (Recent Payments)</h2>
            <button
              type="button"
              className="link-btn"
              onClick={() => onNavigate('payments')}
              style={{ background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}
            >
              មើលទាំងអស់ →
            </button>
          </div>
          <div style={{ flex: 1, overflowY: 'auto' }}>
          <table className="mat-table">
            <thead style={{ position: 'sticky', top: 0, zIndex: 1 }}>
              <tr>
                <th>Order / អ្នកបង់</th>
                <th>ទឹកប្រាក់</th>
                <th>ស្ថានភាព</th>
              </tr>
            </thead>
            <tbody>
              {recentPayments.length === 0 ? (
                <tr>
                  <td colSpan="3" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '24px' }}>
                    មិនទាន់មានប្រតិបត្តិការនៅឡើយទេ
                  </td>
                </tr>
              ) : (
                recentPayments.map((p) => {
                  const statusMeta = getPaymentStatusMeta(p.status);
                  return (
                    <tr key={p.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{p.user?.name || `User #${p.userId}`}</div>
                        <small style={{ color: 'var(--text-secondary)' }}>{p.orderId}</small>
                      </td>
                      <td style={{ fontWeight: 700, color: 'var(--success-text)' }}>
                        ${formatAmount(p.amount)}
                      </td>
                      <td>
                        <span className={`mat-chip ${statusMeta.chipClass}`}>{statusMeta.label}</span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          </div>
        </section>
      </div>

      {/* 4. Channels & Videos 2-Column Scrollable Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
          gap: '20px',
        }}
      >
        {/* Left: Channels Overview */}
        <section className="mat-table-container" style={{ height: '480px', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div className="mat-table-header" style={{ flexShrink: 0 }}>
            <h2>📡 បញ្ជី Channels (Channels Overview)</h2>
            <button
              type="button"
              className="link-btn"
              onClick={() => onNavigate('channels')}
              style={{ background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}
            >
              មើលទាំងអស់ →
            </button>
          </div>
          <div style={{ flex: 1, overflowY: 'auto' }}>
            <table className="mat-table">
              <thead style={{ position: 'sticky', top: 0, zIndex: 1 }}>
                <tr>
                  <th>ឈ្មោះ Channel</th>
                  <th>Role</th>
                  <th>Comments</th>
                  <th>ស្ថានភាព</th>
                </tr>
              </thead>
              <tbody>
                {recentChannels.length === 0 ? (
                  <tr>
                    <td colSpan="4" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '24px' }}>
                      មិនទាន់មានទិន្នន័យ Channel ទេ
                    </td>
                  </tr>
                ) : (
                  recentChannels.map((ch) => (
                    <tr key={ch.id || ch.channelId}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{ch.name}</div>
                        <small style={{ color: 'var(--text-secondary)' }}>{ch.channelId}</small>
                      </td>
                      <td>
                        <span className={`mat-chip ${ch.role === 'BACKUP' ? 'mat-chip-amber' : 'mat-chip-primary'}`}>
                          {ch.role}
                        </span>
                      </td>
                      <td>
                        {ch.commentsEnabled ? (
                          <span className="mat-chip mat-chip-success">💬 Enabled</span>
                        ) : (
                          <span className="mat-chip mat-chip-muted">⚪ Off</span>
                        )}
                      </td>
                      <td>
                        <span className={`mat-chip ${ch.status === 'LIVE' ? 'mat-chip-success' : 'mat-chip-danger'}`}>
                          {ch.status === 'LIVE' ? '● Live' : '🚫 Banned'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right: Recent Videos */}
        <section className="mat-table-container" style={{ height: '480px', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div className="mat-table-header" style={{ flexShrink: 0 }}>
            <h2>🎬 វីដេអូថ្មីៗ (Recent Videos)</h2>
            <button
              type="button"
              className="link-btn"
              onClick={() => onNavigate('videos')}
              style={{ background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}
            >
              មើលទាំងអស់ →
            </button>
          </div>
          <div style={{ flex: 1, overflowY: 'auto' }}>
            <table className="mat-table">
              <thead style={{ position: 'sticky', top: 0, zIndex: 1 }}>
                <tr>
                  <th>វីដេអូ</th>
                  <th>Episodes</th>
                  <th>Channels</th>
                </tr>
              </thead>
              <tbody>
                {recentVideos.length === 0 ? (
                  <tr>
                    <td colSpan="3" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '24px' }}>
                      មិនទាន់មានទិន្នន័យ Video ទេ
                    </td>
                  </tr>
                ) : (
                  recentVideos.map((v) => {
                    const epCount = Array.isArray(v.episodes) ? v.episodes.length : 0;
                    const postedCount = v.channelCoverage?.postedCount ?? 0;
                    const totalTarget = v.channelCoverage?.totalTarget ?? 0;
                    return (
                      <tr key={v.id}>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            {v.videoThumbnail && (
                              <img
                                src={v.videoThumbnail}
                                alt={v.videoTitle}
                                style={{ width: '36px', height: '48px', objectFit: 'cover', borderRadius: '6px', flexShrink: 0 }}
                              />
                            )}
                            <div>
                              <div style={{ fontWeight: 600 }}>{v.videoTitle}</div>
                              <small style={{ color: 'var(--text-secondary)' }}>#{v.id}</small>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="mat-chip mat-chip-primary">{epCount} EP</span>
                        </td>
                        <td>
                          <span className={`mat-chip ${totalTarget > 0 && postedCount >= totalTarget ? 'mat-chip-success' : 'mat-chip-amber'}`}>
                            📡 {postedCount}/{totalTarget}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* 5. Today's Pulse & System Health */}
      <section className="mat-card" style={{ padding: '20px' }}>
        <h3 style={{ fontSize: '15px', fontWeight: 700, marginBottom: '14px' }}>
          📈 សង្ខេបប្រចាំថ្ងៃ និងស្ថានភាពប្រព័ន្ធ (Today&apos;s Pulse &amp; System Health)
        </h3>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
            gap: '14px',
          }}
        >
          <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: 'var(--bg-subtle)' }}>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>VIP Conversion Rate</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--primary)', marginTop: '4px' }}>
              {vipRate}%
            </div>
          </div>
          <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: 'var(--bg-subtle)' }}>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Payments ថ្ងៃនេះ / ចំណូលសរុប</div>
            <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '4px', color: 'var(--success-text)' }}>
              {paymentsSummary?.paymentsToday ?? 0} (${formatAmount(paymentsSummary?.totalRevenue ?? stats?.totalRevenue ?? 0)})
            </div>
          </div>
          <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: 'var(--bg-subtle)' }}>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Pending / Failed ថ្ងៃនេះ</div>
            <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '4px' }}>
              {paymentsSummary?.pendingToday ?? 0} / {paymentsSummary?.failedToday ?? 0}
            </div>
          </div>
          <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: 'var(--bg-subtle)' }}>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Database &amp; Channels</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px', fontWeight: 700, fontSize: '14px' }}>
              <span
                style={{
                  width: '10px',
                  height: '10px',
                  borderRadius: '50%',
                  backgroundColor: getDbStatusColor(stats.databaseStatus),
                  display: 'inline-block',
                }}
              ></span>
              <span>{stats.databaseStatus} ({stats.totalChannels ?? 0} ch)</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
