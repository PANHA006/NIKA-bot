import React from 'react';

export default function ChannelsPage({
  channels,
  summary,
  searchInput,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  onAddChannel,
  onEditChannel,
  onCheckChannel,
  onSyncChannelVideos,
  onDeleteChannel,
  onOpenRecovery,
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Summary Cards (3 cards: Total, Live, Banned) */}
      <section className="stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', marginBottom: 0 }}>
        <div className="mat-card">
          <div className="stat-card-inner">
            <div className="stat-icon indigo">📡</div>
            <div className="stat-info">
              <h3>Total Channels</h3>
              <p>{summary?.totalChannels ?? channels.length}</p>
            </div>
          </div>
        </div>
        <div className="mat-card">
          <div className="stat-card-inner">
            <div className="stat-icon emerald">🟢</div>
            <div className="stat-info">
              <h3>Live Channels</h3>
              <p>{summary?.liveChannels ?? 0}</p>
            </div>
          </div>
        </div>
        <div className="mat-card">
          <div className="stat-card-inner">
            <div className="stat-icon" style={{ backgroundColor: '#fee2e2', color: '#b91c1c' }}>🚫</div>
            <div className="stat-info">
              <h3>Banned Channels</h3>
              <p>{summary?.bannedChannels ?? 0}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="mat-table-container">
        <div className="mat-table-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <h2>📡 បញ្ជី Telegram Channels ក្នុងប្រព័ន្ធ</h2>
            <span className="mat-chip mat-chip-primary">{channels.length} Channels</span>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="search"
              placeholder="🔍 ស្វែងរកឈ្មោះ ឬ Channel ID..."
              value={searchInput}
              onChange={(e) => onSearchChange(e.target.value)}
              style={{
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-divider)',
                fontSize: '13px',
                minWidth: '210px',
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
              <option value="LIVE">● Live</option>
              <option value="BANNED">🚫 Banned</option>
            </select>
            <button
              type="button"
              className="mat-btn mat-btn-primary"
              onClick={onAddChannel}
              style={{ padding: '8px 14px', fontSize: '13px' }}
            >
              <span>➕</span>
              <span>Add Channel</span>
            </button>
            {onOpenRecovery && (
              <button
                type="button"
                className="mat-btn"
                onClick={onOpenRecovery}
                style={{ padding: '8px 14px', fontSize: '13px', backgroundColor: '#fff7ed', color: '#c2410c', border: '1px solid #fed7aa' }}
              >
                <span>🛡️</span>
                <span>Recovery</span>
              </button>
            )}
          </div>
        </div>

        <table className="mat-table">
          <thead>
            <tr>
              <th>ឈ្មោះ Channel</th>
              <th>Role</th>
              <th>Channel ID</th>
              <th>Comments</th>
              <th>ការពិពណ៌នា</th>
              <th>ស្ថានភាព</th>
              <th>សកម្មភាព</th>
            </tr>
          </thead>
          <tbody>
            {channels.length === 0 ? (
              <tr>
                <td colSpan="7" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '36px' }}>
                  មិនទាន់មានទិន្នន័យ Channel ទេ
                </td>
              </tr>
            ) : (
              channels.map((ch) => (
                <tr key={ch.id || ch.channelId}>
                  <td style={{ fontWeight: 600 }}>{ch.name}</td>
                  <td>
                    <span className={`mat-chip ${ch.role === 'BACKUP' ? 'mat-chip-amber' : 'mat-chip-primary'}`}>
                      {ch.role}
                    </span>
                  </td>
                  <td>
                    <span className="mat-chip-code">{ch.channelId}</span>
                  </td>
                  <td>
                    {ch.commentsEnabled ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        <span className="mat-chip mat-chip-success" title={`Discussion Group: ${ch.linkedChatId}`}>
                          💬 Enabled
                        </span>
                        {ch.linkedChatId && (
                          <span className="mat-chip-code" style={{ fontSize: '11px' }}>
                            {ch.linkedChatId}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="mat-chip mat-chip-muted">⚪ Off</span>
                    )}
                  </td>
                  <td style={{ color: 'var(--text-secondary)' }}>{ch.description || '-'}</td>
                  <td>
                    <span className={`mat-chip ${ch.status === 'LIVE' ? 'mat-chip-success' : 'mat-chip-danger'}`}>
                      {ch.status === 'LIVE' ? '● Live' : '🚫 Banned'}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        type="button"
                        className="mat-btn"
                        title="Check Live Status"
                        onClick={() => onCheckChannel(ch)}
                        style={{ padding: '6px 10px', fontSize: '13px', border: '1px solid var(--border-divider)', backgroundColor: '#fff' }}
                      >
                        🔍
                      </button>
                      {ch.role !== 'SERVICE' && onSyncChannelVideos && (
                        <button
                          type="button"
                          className="mat-btn"
                          title="បង្ហោះវីដេអូចាស់ៗដែលខ្វះទៅ Channel នេះជាជំហានៗ"
                          onClick={() => onSyncChannelVideos(ch)}
                          style={{ padding: '6px 10px', fontSize: '13px', border: '1px solid #fed7aa', backgroundColor: '#fff7ed', color: '#c2410c' }}
                        >
                          🔄
                        </button>
                      )}
                      <button
                        type="button"
                        className="mat-btn"
                        title="Edit Channel"
                        onClick={() => onEditChannel(ch)}
                        style={{ padding: '6px 10px', fontSize: '13px', border: '1px solid var(--border-divider)', backgroundColor: '#fff' }}
                      >
                        ✏️
                      </button>
                      <button
                        type="button"
                        className="mat-btn"
                        title="Delete Channel"
                        onClick={() => onDeleteChannel(ch)}
                        style={{ padding: '6px 10px', fontSize: '13px', backgroundColor: '#fee2e2', color: '#b91c1c' }}
                      >
                        🗑️
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
