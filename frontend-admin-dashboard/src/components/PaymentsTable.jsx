import React from 'react';
import PaginationBar from './PaginationBar.jsx';
import { formatAmount, getPaymentStatusMeta } from '../utils/dashboardHelpers.js';

export default function PaymentsTable({
  payments,
  summary,
  showSummary = false,
  pagination,
  searchInput,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  onPageChange,
  initialLoading,
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {showSummary && summary && (
        <section className="stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', marginBottom: 0 }}>
          <div className="mat-card">
            <div className="stat-card-inner">
              <div className="stat-icon emerald">✅</div>
              <div className="stat-info">
                <h3>Total Success</h3>
                <p>{summary.totalSuccess ?? 0}</p>
              </div>
            </div>
          </div>
          <div className="mat-card">
            <div className="stat-card-inner">
              <div className="stat-icon indigo">💳</div>
              <div className="stat-info">
                <h3>Payments / Day</h3>
                <p>{summary.paymentsToday ?? 0}</p>
              </div>
            </div>
          </div>
          <div className="mat-card">
            <div className="stat-card-inner">
              <div className="stat-icon amber">⏳</div>
              <div className="stat-info">
                <h3>Pending / Day</h3>
                <p>{summary.pendingToday ?? 0}</p>
              </div>
            </div>
          </div>
          <div className="mat-card">
            <div className="stat-card-inner">
              <div className="stat-icon" style={{ backgroundColor: '#fee2e2', color: '#b91c1c' }}>❌</div>
              <div className="stat-info">
                <h3>Failed / Day</h3>
                <p>{summary.failedToday ?? 0}</p>
              </div>
            </div>
          </div>
          <div className="mat-card">
            <div className="stat-card-inner">
              <div className="stat-icon sky">💰</div>
              <div className="stat-info">
                <h3>Revenue</h3>
                <p>${formatAmount(summary.totalRevenue)}</p>
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="mat-table-container" style={{ marginTop: showSummary ? 0 : '24px' }}>
      <div className="mat-table-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <h2>💳 ប្រវត្តិការទូទាត់ប្រាក់ (KHQR Payments)</h2>
          <span className="mat-chip mat-chip-primary">{pagination.total} ប្រតិបត្តិការ</span>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <input
            type="search"
            placeholder="🔍 ស្វែងរក Order ID ឬ អ្នកបង់ប្រាក់..."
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
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
            style={{
              padding: '8px 12px',
              borderRadius: '8px',
              border: '1px solid var(--border-divider)',
              fontSize: '13px',
              backgroundColor: '#fff',
            }}
          >
            <option value="ALL">ស្ថានភាពទាំងអស់</option>
            <option value="SUCCESS">● ជោគជ័យ (SUCCESS)</option>
            <option value="PENDING">⏳ រង់ចាំ (PENDING)</option>
            <option value="FAILED">✕ បរាជ័យ (FAILED)</option>
          </select>
        </div>
      </div>
      <table className="mat-table">
        <thead>
          <tr>
            <th>Order ID</th>
            <th>អ្នកបង់ប្រាក់</th>
            <th>កញ្ចប់</th>
            <th>ចំនួនទឹកប្រាក់</th>
            <th>ស្ថានភាព</th>
            <th>Invite Link</th>
            <th>កាលបរិច្ឆេទ</th>
          </tr>
        </thead>
        <tbody>
          {payments.length === 0 ? (
            <tr>
              <td colSpan="7" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '36px' }}>
                {initialLoading ? 'កំពុងទាញយកទិន្នន័យ...' : 'មិនទាន់មានប្រតិបត្តិការបង់ប្រាក់នៅឡើយទេ'}
              </td>
            </tr>
          ) : (
            payments.map((p) => {
              const statusMeta = getPaymentStatusMeta(p.status);
              return (
                <tr key={p.id}>
                  <td>
                    <span className="mat-chip-code">{p.orderId}</span>
                  </td>
                  <td style={{ fontWeight: 600 }}>
                    {p.user?.name || `User #${p.userId}`}
                    {p.user?.username && <small style={{ display: 'block', color: 'var(--primary)' }}>@{p.user.username}</small>}
                  </td>
                  <td>
                    <span className={`mat-chip ${p.planType === 'LIFETIME' ? 'mat-chip-primary' : 'mat-chip-amber'}`}>
                      {p.planType === 'LIFETIME' ? '👑 Lifetime' : '🌟 Monthly'}
                    </span>
                  </td>
                  <td style={{ fontWeight: 700, color: 'var(--success-text)' }}>${formatAmount(p.amount)}</td>
                  <td>
                    <span className={`mat-chip ${statusMeta.chipClass}`}>
                      {statusMeta.label}
                    </span>
                  </td>
                  <td>
                    {p.inviteLink ? (
                      <a href={p.inviteLink} target="_blank" rel="noreferrer" className="link-btn">
                        បើក Link ↗
                      </a>
                    ) : (
                      <span style={{ color: 'var(--text-muted)' }}>-</span>
                    )}
                  </td>
                  <td>{new Date(p.createdAt).toLocaleString('km-KH')}</td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
      <PaginationBar pagination={pagination} onPageChange={onPageChange} />
    </section>
    </div>
  );
}
