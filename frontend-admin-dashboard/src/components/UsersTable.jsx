import { useState } from 'react';
import PaginationBar from './PaginationBar.jsx';
import { getUserActivityStatus } from '../utils/dashboardHelpers.js';

export default function UsersTable({
  users,
  stats,
  pagination,
  searchInput,
  onSearchChange,
  userFilter,
  onUserFilterChange,
  onPageChange,
  onAddUser,
  onEditUser,
  onDeleteUser,
  onInviteUser,
  invitingUserId = null,
  inviteNotice = null,
  onDismissInviteNotice,
  showSummary = false,
  initialLoading,
}) {
  const [copiedType, setCopiedType] = useState('');

  const handleCopy = async (text, type) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      setTimeout(() => setCopiedType(''), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {showSummary && stats && (
        <section className="stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', marginBottom: 0 }}>
          <div className="mat-card">
            <div className="stat-card-inner">
              <div className="stat-icon indigo">👥</div>
              <div className="stat-info">
                <h3>Total Users</h3>
                <p>{stats.totalUsers ?? 0}</p>
              </div>
            </div>
          </div>
          <div className="mat-card">
            <div className="stat-card-inner">
              <div className="stat-icon amber">💎</div>
              <div className="stat-info">
                <h3>VIP Members</h3>
                <p>{stats.vipSubscribers ?? 0}</p>
              </div>
            </div>
          </div>
          <div className="mat-card">
            <div className="stat-card-inner">
              <div className="stat-icon sky">⚡</div>
              <div className="stat-info">
                <h3>Active (24h)</h3>
                <p>{stats.activeUsersToday ?? 0}</p>
              </div>
            </div>
          </div>
          <div className="mat-card">
            <div className="stat-card-inner">
              <div className="stat-icon" style={{ backgroundColor: '#fee2e2', color: '#b91c1c' }}>🚫</div>
              <div className="stat-info">
                <h3>Total Banned</h3>
                <p>{stats.bannedUsers ?? 0}</p>
              </div>
            </div>
          </div>
        </section>
      )}

      {inviteNotice && (
        <div
          className="mat-card"
          style={{
            padding: '14px 16px',
            borderLeft: `4px solid ${inviteNotice.type === 'error' ? '#dc2626' : '#16a34a'}`,
            backgroundColor: inviteNotice.type === 'error' ? '#fef2f2' : '#f0fdf4',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
            <strong style={{ color: inviteNotice.type === 'error' ? '#991b1b' : '#166534', fontSize: '14px' }}>
              {inviteNotice.text}
            </strong>
            {onDismissInviteNotice && (
              <button
                type="button"
                className="mat-btn"
                onClick={onDismissInviteNotice}
                style={{ padding: '4px 8px', fontSize: '12px' }}
              >
                ✕
              </button>
            )}
          </div>
          {inviteNotice.inviteLink && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
              <code
                style={{
                  backgroundColor: '#fff',
                  padding: '6px 10px',
                  borderRadius: '6px',
                  border: '1px solid #d1d5db',
                  fontSize: '13px',
                }}
              >
                {inviteNotice.inviteLink}
              </code>
              <button
                type="button"
                className="mat-btn mat-btn-primary"
                onClick={() => handleCopy(inviteNotice.inviteLink, 'link')}
                style={{ padding: '6px 10px', fontSize: '12px' }}
              >
                {copiedType === 'link' ? '✅ បាន Copy Link' : '📋 Copy Link'}
              </button>
              {inviteNotice.shareMessage && (
                <button
                  type="button"
                  className="mat-btn"
                  onClick={() => handleCopy(inviteNotice.shareMessage, 'msg')}
                  style={{ padding: '6px 10px', fontSize: '12px', border: '1px solid #d1d5db', backgroundColor: '#fff' }}
                >
                  {copiedType === 'msg' ? '✅ បាន Copy សារ' : '📋 Copy ទាំងសារ'}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <section className="mat-table-container">
        <div className="mat-table-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <h2>👥 បញ្ជីអ្នកប្រើប្រាស់ Telegram</h2>
            <span className="mat-chip mat-chip-primary">{pagination.total} នាក់</span>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="search"
              placeholder="🔍 ស្វែងរកឈ្មោះ, @username, Telegram ID..."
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
            {onUserFilterChange && (
              <select
                value={userFilter}
                onChange={(e) => onUserFilterChange(e.target.value)}
                style={{
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-divider)',
                  fontSize: '13px',
                  backgroundColor: '#fff',
                }}
              >
                <option value="ALL">👥 All Users</option>
                <option value="VIP">💎 VIP Only</option>
                <option value="ACTIVE">⚡ Active (24h)</option>
                <option value="BANNED">🚫 Banned</option>
              </select>
            )}
            {onAddUser && (
              <button
                type="button"
                className="mat-btn mat-btn-primary"
                onClick={onAddUser}
                style={{ padding: '8px 14px', fontSize: '13px' }}
              >
                <span>➕</span>
                <span>Add User</span>
              </button>
            )}
          </div>
        </div>
        <table className="mat-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Telegram ID</th>
              <th>ឈ្មោះលើ Telegram</th>
              <th>Username</th>
              <th>VIP Plan</th>
              <th>សកម្មភាពចុងក្រោយ</th>
              <th>ស្ថានភាព</th>
              {(onEditUser || onDeleteUser) && <th>សកម្មភាព</th>}
            </tr>
          </thead>
          <tbody>
            {users.length === 0 ? (
              <tr>
                <td colSpan={(onEditUser || onDeleteUser) ? 8 : 7} style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '36px' }}>
                  {initialLoading ? 'កំពុងទាញយកទិន្នន័យ...' : 'មិនទាន់មានទិន្នន័យ User ទេ'}
                </td>
              </tr>
            ) : (
              users.map((u) => {
                const activity = getUserActivityStatus(u.lastActive);
                return (
                  <tr key={u.id}>
                    <td style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>#{u.id}</td>
                    <td>
                      <span className="mat-chip-code">{u.telegramId}</span>
                    </td>
                    <td style={{ fontWeight: 600 }}>{u.name}</td>
                    <td>
                      {u.username ? (
                        <span style={{ color: 'var(--primary)', fontWeight: 500 }}>@{u.username}</span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>មិនមាន</span>
                      )}
                    </td>
                    <td>
                      {u.vipPlan === 'TRIAL' ? (
                        <div>
                          <span className="mat-chip mat-chip-amber">🎁 TRIAL</span>
                          {u.vipExpireDate && (
                            <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>
                              ដល់ {new Date(u.vipExpireDate).toLocaleString('km-KH')}
                            </div>
                          )}
                        </div>
                      ) : u.vipPlan === 'LIFETIME' ? (
                        <span className="mat-chip mat-chip-amber">👑 LIFETIME</span>
                      ) : u.vipPlan ? (
                        <div>
                          <span className="mat-chip mat-chip-amber">🌟 {u.vipPlan}</span>
                          {u.vipExpireDate && (
                            <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>
                              ដល់ {new Date(u.vipExpireDate).toLocaleDateString('km-KH')}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="mat-chip mat-chip-muted">Free</span>
                      )}
                    </td>
                    <td>{new Date(u.lastActive).toLocaleString('km-KH')}</td>
                    <td>
                      {u.isBanned ? (
                        <span className="mat-chip mat-chip-danger">🚫 Banned</span>
                      ) : (
                        <span className={`mat-chip ${activity.chipClass}`}>{activity.label}</span>
                      )}
                    </td>
                    {(onEditUser || onDeleteUser || onInviteUser) && (
                      <td>
                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                          {onInviteUser && (
                            <button
                              type="button"
                              className="mat-btn"
                              title="បង្កើត One-Time Invite Link (ប្រើបានតែ ១ ដង)"
                              aria-label={`Invite ${u.name}`}
                              disabled={invitingUserId === u.id}
                              onClick={() => onInviteUser(u)}
                              style={{ padding: '6px 10px', fontSize: '14px', border: '1px solid var(--border-divider)', backgroundColor: '#eff6ff' }}
                            >
                              {invitingUserId === u.id ? '⏳' : '🔗'}
                            </button>
                          )}
                          {onEditUser && (
                            <button
                              type="button"
                              className="mat-btn"
                              title="Edit User"
                              aria-label={`Edit ${u.name}`}
                              onClick={() => onEditUser(u)}
                              style={{ padding: '6px 10px', fontSize: '14px', border: '1px solid var(--border-divider)', backgroundColor: '#fff' }}
                            >
                              ✏️
                            </button>
                          )}
                          {onDeleteUser && (
                            <button
                              type="button"
                              className="mat-btn"
                              title="Delete User"
                              aria-label={`Delete ${u.name}`}
                              onClick={() => onDeleteUser(u)}
                              style={{ padding: '6px 10px', fontSize: '14px', backgroundColor: '#fee2e2', color: '#b91c1c' }}
                            >
                              🗑️
                            </button>
                          )}
                        </div>
                      </td>
                    )}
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
