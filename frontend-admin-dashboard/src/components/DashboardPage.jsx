import React from 'react';
import StatsGrid from './StatsGrid.jsx';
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
  onNavigate,
  onAddUser,
}) {
  const recentUsers = users.slice(0, 5);
  const recentPayments = payments.slice(0, 5);
  const vipRate = calcVipRate(stats.vipSubscribers, stats.totalUsers);

  const quickActions = [
    { icon: '➕', label: 'Add User', onClick: onAddUser },
    { icon: '📢', label: 'Send Ads', onClick: () => onNavigate('ads-send') },
    { icon: '➕', label: 'Add Video', onClick: () => onNavigate('videos-add') },
    { icon: '🛡️', label: 'Channel Recovery', onClick: () => onNavigate('channels-recovery') },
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
              onClick={action.onClick}
              style={{
                padding: '8px 14px',
                fontSize: '13px',
                border: '1px solid var(--border-divider)',
                backgroundColor: '#fff',
              }}
            >
              <span>{action.icon}</span>
              <span>{action.label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* 3. Two-Column Recent Activity */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
          gap: '20px',
        }}
      >
        {/* Left: Recent Users */}
        <section className="mat-table-container">
          <div className="mat-table-header">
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
          <table className="mat-table">
            <thead>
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
        </section>

        {/* Right: Recent Payments */}
        <section className="mat-table-container">
          <div className="mat-table-header">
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
          <table className="mat-table">
            <thead>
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
        </section>
      </div>

      {/* 4. Today's Pulse & System Health */}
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
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Payments ថ្ងៃនេះ</div>
            <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '4px' }}>
              {paymentsSummary?.paymentsToday ?? 0}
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
