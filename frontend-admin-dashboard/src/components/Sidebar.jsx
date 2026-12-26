import { getDbStatusColor } from '../utils/dashboardHelpers.js';

export default function Sidebar({
  activeTab,
  onSelectTab,
  usersCount,
  thumbnailsCount,
  databaseStatus,
}) {
  const sections = [
    {
      title: 'Dashboard Management',
      items: [{ id: 'dashboard', icon: '📊', label: 'Dashboard' }],
    },
    {
      title: 'Users Management',
      items: [{ id: 'users', icon: '👥', label: `Users (${usersCount})` }],
    },
    {
      title: 'Payment Management',
      items: [{ id: 'payments', icon: '💳', label: 'Payments' }],
    },
    {
      title: 'Promotion Management',
      items: [{ id: 'promotions', icon: '🏷️', label: 'Promotions' }],
    },
    {
      title: 'Channel Management',
      items: [{ id: 'channels', icon: '📡', label: 'Channels' }],
    },
    {
      title: 'Video Management',
      items: [{ id: 'videos', icon: '🎬', label: `Videos (${thumbnailsCount})` }],
    },
    {
      title: 'System Management',
      items: [{ id: 'logs', icon: '📜', label: 'Logs' }],
    },
  ];

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <div className="brand">
          <span className="brand-emoji">⚡</span>
          <div>
            <div className="brand-title">NIKA</div>
            <div className="brand-subtitle">VIP Bot & Ad Management</div>
          </div>
        </div>
      </div>

      <div className="sidebar-body" style={{ overflowY: 'auto' }}>
        <nav className="nav-links" style={{ gap: '14px' }}>
          {sections.map((section) => (
            <div key={section.title} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div
                style={{
                  fontSize: '10px',
                  fontWeight: 700,
                  letterSpacing: '0.8px',
                  textTransform: 'uppercase',
                  color: 'var(--text-muted)',
                  padding: '4px 12px 2px',
                }}
              >
                {section.title}
              </div>
              {section.items.map((item) => (
                <button
                  key={item.id}
                  className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
                  onClick={() => onSelectTab(item.id)}
                >
                  <span>{item.icon}</span>
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div
            className="status-indicator"
            style={{ backgroundColor: getDbStatusColor(databaseStatus) }}
          ></div>
          <div>
            <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>PostgreSQL DB</div>
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{databaseStatus}</div>
          </div>
        </div>
      </div>
    </aside>
  );
}
