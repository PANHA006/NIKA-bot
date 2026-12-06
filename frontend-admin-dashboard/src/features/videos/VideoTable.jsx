import PaginationBar from '../../components/PaginationBar.jsx';
import { getVideoStatusMeta } from '../../utils/dashboardHelpers.js';

export default function VideoTable({
  thumbnails,
  pagination,
  searchInput,
  onSearchChange,
  onPageChange,
  initialLoading,
  busyVideoId,
  onOpenAddModal,
  onOpenEditModal,
  onConfirmAction,
}) {
  return (
    <section className="mat-table-container">
      <div className="mat-table-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <h2>🎬 បញ្ជី Video Thumbnails ក្នុង Database</h2>
          <span className="mat-chip mat-chip-primary">{pagination.total} វីដេអូ</span>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            type="search"
            placeholder="🔍 ស្វែងរកចំណងជើង ឬការពិពណ៌នា..."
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
          <button
            type="button"
            className="mat-btn mat-btn-primary"
            onClick={onOpenAddModal}
            style={{ padding: '8px 14px', fontSize: '13px' }}
          >
            <span>➕</span>
            <span>Add Video</span>
          </button>
        </div>
      </div>
      <table className="mat-table">
        <thead>
          <tr>
            <th>ID</th>
            <th>Preview</th>
            <th>ចំណងជើងវីដេអូ</th>
            <th>Status</th>
            <th>Episodes</th>
            <th>Channels</th>
            <th>Description</th>
            <th>ថ្ងៃបង្កើត</th>
            <th>សកម្មភាព</th>
          </tr>
        </thead>
        <tbody>
          {thumbnails.length === 0 ? (
            <tr>
              <td colSpan="9" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '36px' }}>
                {initialLoading ? 'កំពុងទាញយកទិន្នន័យ...' : 'មិនទាន់មាន Video Thumbnail ក្នុង Database ទេ'}
              </td>
            </tr>
          ) : (
            thumbnails.map((t) => (
              <tr key={t.id}>
                <td style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>#{t.id}</td>
                <td>
                  <a href={t.videoThumbnail} target="_blank" rel="noreferrer" title="បើករូបភាព">
                    <img
                      src={t.videoThumbnail}
                      alt={t.videoTitle}
                      style={{
                        width: '45px',
                        height: '80px',
                        objectFit: 'cover',
                        borderRadius: '6px',
                        border: '1px solid var(--border-subtle)',
                        display: 'block',
                      }}
                    />
                  </a>
                </td>
                <td style={{ fontWeight: 600 }}>{t.videoTitle}</td>
                <td>
                  {(() => {
                    const meta = getVideoStatusMeta(t.status);
                    const isComplete = String(t.status || '').toUpperCase() === 'COMPLETE';
                    return (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          whiteSpace: 'nowrap',
                          fontWeight: 600,
                          fontSize: '13px',
                          color: isComplete ? '#15803d' : 'var(--text-primary)',
                        }}
                      >
                        {meta.label}
                      </span>
                    );
                  })()}
                </td>
                <td>
                  {(() => {
                    const epCount = Array.isArray(t.episodes) ? t.episodes.length : 0;
                    return (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          whiteSpace: 'nowrap',
                          fontWeight: 600,
                          fontSize: '13px',
                          color: epCount > 0 ? '#4f46e5' : 'var(--text-muted)',
                        }}
                      >
                        🎞️ {epCount} EP
                      </span>
                    );
                  })()}
                </td>
                <td>
                  {(() => {
                    const cov = t.channelCoverage;
                    if (!cov) {
                      return <span style={{ color: 'var(--text-muted)', fontSize: '13px' }}>-</span>;
                    }
                    const allGood = cov.missing?.length === 0;
                    const missingRoles = (cov.missing || []).map((m) => m.role).join(', ');
                    const postedRoles = (cov.posted || []).map((p) => p.role).join(', ');
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            whiteSpace: 'nowrap',
                            fontWeight: 600,
                            fontSize: '13px',
                            color: allGood ? '#15803d' : '#b45309',
                          }}
                          title={`បានបង្ហោះ: ${postedRoles || 'គ្មាន'}${missingRoles ? ` | ខ្វះ: ${missingRoles}` : ''}`}
                        >
                          📡 {cov.postedCount}/{cov.totalTarget}
                        </span>
                        {!allGood && (
                          <span style={{ fontSize: '11px', color: '#b45309' }}>
                            ខ្វះ: {missingRoles}
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </td>
                <td style={{ maxWidth: '280px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-secondary)' }}>
                  {t.description || '-'}
                </td>
                <td>{new Date(t.createdAt).toLocaleDateString('km-KH')}</td>
                <td>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      className="mat-btn"
                      disabled={busyVideoId === t.id}
                      title={
                        t.channelCoverage?.missing?.length > 0
                          ? `Restore & Sync Channels (${t.channelCoverage.missing.map((m) => m.role).join(', ')}) និង EP Comments`
                          : 'Restore & Sync Channels និង EP Comments'
                      }
                      onClick={() => onConfirmAction('restore', t)}
                      style={{ padding: '6px 10px', fontSize: '13px', border: '1px solid #fed7aa', backgroundColor: '#fff7ed', color: '#c2410c', opacity: busyVideoId === t.id ? 0.5 : 1 }}
                    >
                      🔄
                    </button>
                    <button
                      type="button"
                      className="mat-btn"
                      title="Edit Video"
                      onClick={() => onOpenEditModal(t)}
                      style={{ padding: '6px 10px', fontSize: '13px', border: '1px solid var(--border-divider)', backgroundColor: '#fff' }}
                    >
                      ✏️
                    </button>
                    <button
                      type="button"
                      className="mat-btn"
                      disabled={busyVideoId === t.id}
                      title="Delete Video"
                      onClick={() => onConfirmAction('delete', t)}
                      style={{ padding: '6px 10px', fontSize: '13px', border: '1px solid #fca5a5', backgroundColor: '#fee2e2', color: '#dc2626', opacity: busyVideoId === t.id ? 0.5 : 1 }}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#dc2626" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <polyline points="3 6 5 6 21 6" />
                        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                        <path d="M10 11v6" />
                        <path d="M14 11v6" />
                        <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                      </svg>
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
  );
}
