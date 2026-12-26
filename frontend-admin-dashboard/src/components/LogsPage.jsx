import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, formatApiError, parseSafeJson } from '../api.js';

const formatLogDateTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const time = d.toLocaleTimeString('en-GB', { hour12: false });
  return `${yyyy}-${mm}-${dd} ${time}`;
};

const formatCount = (count, singular, plural) =>
  `${count} ${count === 1 ? singular : plural}`;

const getLevelColor = (level) => {
  const norm = String(level || 'info').toLowerCase();
  if (norm === 'error' || norm === 'fatal') return '#dc2626';
  if (norm === 'warn') return '#b45309';
  return '#15803d';
};

const getCategoryColor = (category) => {
  const norm = String(category || 'TOOL').toUpperCase();
  if (norm === 'USER') return '#2563eb';
  if (norm === 'ADMIN') return '#9333ea';
  return '#475569';
};

const buildCleanMeta = (meta) => {
  if (!meta || typeof meta !== 'object') return null;
  const entries = Object.entries(meta).filter(([k]) => k !== 'category' && k !== 'service');
  if (entries.length === 0) return null;
  return JSON.stringify(Object.fromEntries(entries));
};

const formatTerminalPlainText = (items, showCategory = false) =>
  items
    .map((item) => {
      const cat = showCategory ? `[${item.category}] ` : '';
      const ts = `[${formatLogDateTime(item.timestamp)}]`;
      const lvl = `${String(item.level || 'info').toUpperCase()}:`;
      const meta = buildCleanMeta(item.meta);
      return `${cat}${ts} ${lvl} ${item.message}${meta ? ` ${meta}` : ''}`;
    })
    .join('\n');

function TerminalLogLine({ item, showCategory = false }) {
  const metaJson = buildCleanMeta(item.meta);
  const lvl = String(item.level || 'info').toUpperCase();

  return (
    <div
      style={{
        padding: '3px 0',
        lineHeight: 1.6,
        wordBreak: 'break-word',
        borderBottom: '1px dashed #f1f5f9',
      }}
    >
      {showCategory && (
        <span style={{ color: getCategoryColor(item.category), fontWeight: 700, marginRight: '6px' }}>
          [{item.category}]
        </span>
      )}
      <span style={{ color: '#64748b', marginRight: '6px' }}>
        [{formatLogDateTime(item.timestamp)}]
      </span>
      <span style={{ color: getLevelColor(item.level), fontWeight: 700, marginRight: '6px' }}>
        {lvl}:
      </span>
      <span style={{ color: '#111827', fontWeight: 500 }}>
        {item.message}
      </span>
      {metaJson && (
        <span style={{ color: '#0369a1', marginLeft: '6px' }}>
          {metaJson}
        </span>
      )}
    </div>
  );
}

function TerminalGridCard({
  title,
  badgeText,
  badgeClass,
  items,
  emptyText,
  loading,
  showCategory = false,
  maxHeight = '300px',
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (items.length === 0 || !navigator?.clipboard) return;
    try {
      await navigator.clipboard.writeText(formatTerminalPlainText(items, showCategory));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <section className="mat-table-container" style={{ marginTop: 0, display: 'flex', flexDirection: 'column' }}>
      <div className="mat-table-header" style={{ padding: '12px 18px', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>{title}</h3>
          <span className={`mat-chip ${badgeClass}`}>{badgeText}</span>
        </div>
        <button
          type="button"
          className="mat-btn"
          onClick={handleCopy}
          disabled={items.length === 0}
          style={{
            padding: '4px 10px',
            fontSize: '12px',
            border: '1px solid var(--border-divider)',
            opacity: items.length === 0 ? 0.5 : 1,
          }}
        >
          {copied ? '✅ Copied' : '📋 Copy'}
        </button>
      </div>

      <div
        style={{
          backgroundColor: '#ffffff',
          color: '#111827',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
          fontSize: '12.5px',
          padding: '12px 16px',
          maxHeight,
          overflowY: 'auto',
          borderTop: '1px solid var(--border-divider)',
        }}
      >
        {loading && items.length === 0 ? (
          <div style={{ padding: '18px 0', textAlign: 'center', color: '#64748b' }}>
            កំពុងទាញយក Logs...
          </div>
        ) : items.length === 0 ? (
          <div style={{ padding: '18px 0', textAlign: 'center', color: '#94a3b8' }}>
            {emptyText}
          </div>
        ) : (
          items.slice(0, 60).map((item) => (
            <TerminalLogLine key={item.id} item={item} showCategory={showCategory} />
          ))
        )}
      </div>
    </section>
  );
}

export default function LogsPage({ onUnauthorized }) {
  const [logs, setLogs] = useState([]);
  const [counts, setCounts] = useState({ all: 0, user: 0, admin: 0, tool: 0, error: 0 });
  const [loading, setLoading] = useState(true);
  const [searchInput, setSearchInput] = useState('');
  const [activeCategory, setActiveCategory] = useState('ALL');
  const [levelFilter, setLevelFilter] = useState('all');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [notice, setNotice] = useState(null);
  const [copiedAll, setCopiedAll] = useState(false);

  const loadLogs = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        category: 'ALL',
        limit: '300',
      });
      if (searchInput.trim()) params.set('search', searchInput.trim());

      const res = await apiFetch(`/api/logs?${params.toString()}`, {}, { onUnauthorized });
      const data = await parseSafeJson(res);
      if (res.ok && data?.success) {
        setLogs(Array.isArray(data.data) ? data.data : []);
        if (data.counts) setCounts(data.counts);
      } else {
        setNotice({ type: 'error', text: formatApiError(res, data) });
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, [onUnauthorized, searchInput]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    if (!autoRefresh) return undefined;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadLogs();
    }, 3000);
    return () => clearInterval(timer);
  }, [autoRefresh, loadLogs]);

  const handleClearLogs = async () => {
    if (!window.confirm('តើអ្នកចង់សម្អាត Logs ទាំងអស់ក្នុង Buffer មែនទេ?')) return;
    try {
      const res = await apiFetch('/api/logs', { method: 'DELETE' }, { onUnauthorized });
      const data = await parseSafeJson(res);
      if (res.ok && data?.success) {
        setNotice({ type: 'success', text: data.message || 'បានសម្អាត Logs ជោគជ័យ' });
        loadLogs();
      } else {
        setNotice({ type: 'error', text: formatApiError(res, data) });
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
  };

  const userLogs = useMemo(() => logs.filter((l) => l.category === 'USER'), [logs]);
  const adminLogs = useMemo(() => logs.filter((l) => l.category === 'ADMIN'), [logs]);
  const toolLogs = useMemo(() => logs.filter((l) => l.category === 'TOOL'), [logs]);
  const errorLogs = useMemo(() => logs.filter((l) => l.isError), [logs]);

  const filteredAllLogs = useMemo(() => {
    return logs.filter((item) => {
      if (activeCategory === 'ERROR' && !item.isError) return false;
      if (activeCategory !== 'ALL' && activeCategory !== 'ERROR' && item.category !== activeCategory) {
        return false;
      }
      if (levelFilter !== 'all' && item.level !== levelFilter) return false;
      return true;
    });
  }, [logs, activeCategory, levelFilter]);

  const handleExportLogs = () => {
    const blob = new Blob([formatTerminalPlainText(filteredAllLogs, true)], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nika-logs-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyAll = async () => {
    if (filteredAllLogs.length === 0 || !navigator?.clipboard) return;
    try {
      await navigator.clipboard.writeText(formatTerminalPlainText(filteredAllLogs, true));
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Summary Cards */}
      <section className="stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', marginBottom: 0 }}>
        <div className="mat-card">
          <div className="stat-card-inner">
            <div className="stat-icon indigo">📜</div>
            <div className="stat-info">
              <h3>All Logs</h3>
              <p>{counts.all}</p>
            </div>
          </div>
        </div>
        <div className="mat-card">
          <div className="stat-card-inner">
            <div className="stat-icon sky">👤</div>
            <div className="stat-info">
              <h3>User Logs</h3>
              <p>{counts.user}</p>
            </div>
          </div>
        </div>
        <div className="mat-card">
          <div className="stat-card-inner">
            <div className="stat-icon amber">🛡️</div>
            <div className="stat-info">
              <h3>Admin Logs</h3>
              <p>{counts.admin}</p>
            </div>
          </div>
        </div>
        <div className="mat-card">
          <div className="stat-card-inner">
            <div className="stat-icon rose">⚠️</div>
            <div className="stat-info">
              <h3>Errors & Warnings</h3>
              <p>{counts.error}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Controls Bar */}
      <div
        className="mat-card"
        style={{
          padding: '14px 18px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', flex: 1 }}>
          <input
            type="text"
            placeholder="🔍 ស្វែងរកតាម User ID, @username, Order ID, API, ឬ Error..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            style={{
              minWidth: '260px',
              flex: '1 1 260px',
              maxWidth: '440px',
              padding: '0 14px',
              height: '40px',
              boxSizing: 'border-box',
              borderRadius: '8px',
              border: '1px solid var(--border-divider)',
              fontSize: '13.5px',
              outline: 'none',
              backgroundColor: '#fff',
            }}
          />
          <button
            type="button"
            className={`mat-btn ${autoRefresh ? 'mat-btn-primary' : ''}`}
            onClick={() => setAutoRefresh((prev) => !prev)}
            style={{
              height: '40px',
              boxSizing: 'border-box',
              ...(!autoRefresh ? { border: '1px solid var(--border-divider)' } : {}),
            }}
          >
            {autoRefresh ? '🟢 Live (3s)' : '⏸️ Paused'}
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="mat-btn"
            onClick={loadLogs}
            style={{ height: '40px', boxSizing: 'border-box', border: '1px solid var(--border-divider)' }}
          >
            🔄 Refresh
          </button>
          <button
            type="button"
            className="mat-btn"
            onClick={handleExportLogs}
            style={{ height: '40px', boxSizing: 'border-box', border: '1px solid var(--border-divider)' }}
          >
            ⬇️ Export .log
          </button>
          <button
            type="button"
            className="mat-btn"
            onClick={handleClearLogs}
            style={{ height: '40px', boxSizing: 'border-box', border: '1px solid #fca5a5', backgroundColor: '#fee2e2', color: '#dc2626' }}
          >
            🗑️ Clear
          </button>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="mat-card"
          style={{
            padding: '10px 14px',
            borderColor: notice.type === 'error' ? '#fca5a5' : '#86efac',
            backgroundColor: notice.type === 'error' ? '#fef2f2' : '#f0fdf4',
            color: notice.type === 'error' ? '#b91c1c' : '#15803d',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'inherit' }}
          >
            ✕
          </button>
        </div>
      )}

      {/* Multi-Grid Terminal View (4 Category Grids) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(460px, 1fr))',
          gap: '18px',
        }}
      >
        <TerminalGridCard
          title="👤 User Activity Logs"
          badgeText={formatCount(userLogs.length, 'Log', 'Logs')}
          badgeClass="mat-chip-primary"
          items={userLogs}
          emptyText="មិនទាន់មាន User Bot Logs ទេ"
          loading={loading}
        />
        <TerminalGridCard
          title="🛡️ Admin Logs"
          badgeText={formatCount(adminLogs.length, 'Log', 'Logs')}
          badgeClass="mat-chip-amber"
          items={adminLogs}
          emptyText="មិនទាន់មាន Admin Logs ទេ"
          loading={loading}
        />
        <TerminalGridCard
          title="⚙️ Tool & System Logs"
          badgeText={formatCount(toolLogs.length, 'Log', 'Logs')}
          badgeClass="mat-chip-muted"
          items={toolLogs}
          emptyText="មិនទាន់មាន Tool/System Logs ទេ"
          loading={loading}
        />
        <TerminalGridCard
          title="⚠️ Errors & Warnings"
          badgeText={formatCount(errorLogs.length, 'Alert', 'Alerts')}
          badgeClass="mat-chip-danger"
          items={errorLogs}
          emptyText="មិនមាន Error ឬ Warning ទេ ✅"
          loading={loading}
          showCategory
        />
      </div>

      {/* Unified All Logs Terminal */}
      <section className="mat-table-container" style={{ marginTop: 0 }}>
        <div className="mat-table-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <h2>📜 All Logs (Terminal Stream)</h2>
            <span className="mat-chip mat-chip-primary">{formatCount(filteredAllLogs.length, 'Entry', 'Entries')}</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {['ALL', 'USER', 'ADMIN', 'TOOL', 'ERROR'].map((cat) => (
              <button
                key={cat}
                type="button"
                className={`mat-btn ${activeCategory === cat ? 'mat-btn-primary' : ''}`}
                onClick={() => setActiveCategory(cat)}
                style={{
                  padding: '6px 12px',
                  fontSize: '12px',
                  ...(activeCategory !== cat ? { border: '1px solid var(--border-divider)' } : {}),
                }}
              >
                {cat}
              </button>
            ))}

            <select
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value)}
              style={{
                padding: '6px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-divider)',
                fontSize: '12px',
                backgroundColor: '#fff',
              }}
            >
              <option value="all">All Levels</option>
              <option value="info">INFO</option>
              <option value="warn">WARN</option>
              <option value="error">ERROR</option>
            </select>

            <button
              type="button"
              className="mat-btn"
              onClick={handleCopyAll}
              disabled={filteredAllLogs.length === 0}
              style={{
                padding: '6px 10px',
                fontSize: '12px',
                border: '1px solid var(--border-divider)',
                opacity: filteredAllLogs.length === 0 ? 0.5 : 1,
              }}
            >
              {copiedAll ? '✅ Copied' : '📋 Copy'}
            </button>
          </div>
        </div>

        <div
          style={{
            backgroundColor: '#ffffff',
            color: '#111827',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
            fontSize: '12.5px',
            padding: '14px 18px',
            maxHeight: '420px',
            overflowY: 'auto',
            borderTop: '1px solid var(--border-divider)',
          }}
        >
          {filteredAllLogs.length === 0 ? (
            <div style={{ padding: '24px 0', textAlign: 'center', color: '#94a3b8' }}>
              មិនមាន Log ត្រូវនឹងលក្ខខណ្ឌស្វែងរកទេ
            </div>
          ) : (
            filteredAllLogs.map((item) => (
              <TerminalLogLine key={`all-${item.id}`} item={item} showCategory />
            ))
          )}
        </div>
      </section>
    </div>
  );
}
