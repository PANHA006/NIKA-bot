import { useEffect, useState } from 'react';
import { apiFetch, parseSafeJson } from '../api.js';
import PaginationBar from './PaginationBar.jsx';

export default function ChannelsPage({
  channels,
  summary,
  pagination,
  searchInput,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  onPageChange,
  onAddChannel,
  onEditChannel,
  onCheckChannel,
  onSyncChannelVideos,
  onDeleteChannel,
  onOpenRecovery,
  onUnauthorized,
}) {
  const [syncJobs, setSyncJobs] = useState([]);

  useEffect(() => {
    let active = true;
    const fetchSyncStatus = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await apiFetch('/api/channels/sync-status', {}, { onUnauthorized });
        const data = await parseSafeJson(res);
        if (active && res.ok && data?.success) {
          setSyncJobs(Array.isArray(data.data) ? data.data : []);
        }
      } catch {
        // ignore polling error
      }
    };
    fetchSyncStatus();
    const timer = setInterval(fetchSyncStatus, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [onUnauthorized]);

  const activeSyncJobs = syncJobs.filter(
    (j) => j.status === 'RUNNING' || (j.totalVideos > 0 && Date.now() - new Date(j.updatedAt).getTime() < 30000)
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {activeSyncJobs.map((job) => {
        const pct = job.totalVideos > 0 ? Math.min(100, Math.round((job.processedVideos / job.totalVideos) * 100)) : 100;
        return (
          <div
            key={job.channelId}
            className="mat-card"
            style={{
              padding: '14px 18px',
              borderLeft: `4px solid ${job.status === 'RUNNING' ? '#ea580c' : '#10b981'}`,
              backgroundColor: job.status === 'RUNNING' ? '#fff7ed' : '#ecfdf5',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', fontSize: '13px', fontWeight: 600 }}>
              <span>
                {job.status === 'RUNNING' ? '⏳ កំពុង Restore / Sync វីដេអូ' : '✅ បាន Restore / Sync រួចរាល់'} → {job.role} ({job.channelId})
              </span>
              <span>
                {job.processedVideos}/{job.totalVideos} Videos ({job.postedEpisodes || 0} EPs) • {pct}%
              </span>
            </div>
            <div style={{ height: '7px', borderRadius: '999px', backgroundColor: '#e2e8f0', overflow: 'hidden' }}>
              <div
                style={{
                  width: `${pct}%`,
                  height: '100%',
                  backgroundColor: job.status === 'RUNNING' ? '#ea580c' : '#10b981',
                  transition: 'width 0.3s ease',
                }}
              />
            </div>
          </div>
        );
      })}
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
            <span className="mat-chip mat-chip-primary">{pagination?.total ?? channels.length} Channels</span>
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
        <PaginationBar pagination={pagination} onPageChange={onPageChange} />
      </section>
    </div>
  );
}
