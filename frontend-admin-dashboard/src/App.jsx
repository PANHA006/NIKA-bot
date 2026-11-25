import React, { useState, useEffect } from 'react';

export default function App() {
  const [activeTab, setActiveTab] = useState('overview');
  const [stats, setStats] = useState({
    totalUsers: 0,
    totalThumbnails: 0,
    activeUsersToday: 0,
    vipSubscribers: 0,
    totalRevenue: 0,
    databaseStatus: 'Connecting...',
  });
  const [users, setUsers] = useState([]);
  const [thumbnails, setThumbnails] = useState([]);
  const [payments, setPayments] = useState([]);
  const [broadcastLogs, setBroadcastLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  // Form State សម្រាប់បាញ់ Ad
  const [adForm, setAdForm] = useState({
    title: '',
    message: '',
    targetGroup: 'ALL',
    buttonText: '',
    buttonUrl: '',
  });
  const [adSending, setAdSending] = useState(false);
  const [adNotice, setAdNotice] = useState(null);

  // Form State សម្រាប់ Channel Migration
  const [newChannelId, setNewChannelId] = useState('');
  const [migrating, setMigrating] = useState(false);
  const [migrationNotice, setMigrationNotice] = useState(null);

  // ទាញយកទិន្នន័យពី REST API
  const fetchData = async () => {
    try {
      setLoading(true);
      const [statsRes, usersRes, thumbsRes, paymentsRes, logsRes] = await Promise.all([
        fetch('/api/stats').then((r) => r.json()).catch(() => null),
        fetch('/api/users').then((r) => r.json()).catch(() => null),
        fetch('/api/thumbnails').then((r) => r.json()).catch(() => null),
        fetch('/api/payment/list').then((r) => r.json()).catch(() => null),
        fetch('/api/broadcast/logs').then((r) => r.json()).catch(() => null),
      ]);

      if (statsRes?.success) setStats(statsRes.data);
      if (usersRes?.success) setUsers(usersRes.data);
      if (thumbsRes?.success) setThumbnails(thumbsRes.data);
      if (paymentsRes?.success) setPayments(paymentsRes.data);
      if (logsRes?.success) setBroadcastLogs(logsRes.data);
    } catch (err) {
      console.error('Error fetching data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 10000);
    return () => clearInterval(interval);
  }, []);

  // ផ្ញើសារ Ad Broadcast
  const handleSendAd = async (e) => {
    e.preventDefault();
    if (!adForm.message.trim()) return;

    try {
      setAdSending(true);
      setAdNotice(null);
      const res = await fetch('/api/broadcast/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(adForm),
      });
      const data = await res.json();
      if (data.success) {
        setAdNotice({ type: 'success', text: data.message });
        setAdForm({ title: '', message: '', targetGroup: 'ALL', buttonText: '', buttonUrl: '' });
        fetchData();
      } else {
        setAdNotice({ type: 'error', text: data.error || 'បរាជ័យក្នុងការផ្ញើ Ad' });
      }
    } catch (err) {
      setAdNotice({ type: 'error', text: err.message });
    } finally {
      setAdSending(false);
    }
  };

  // ធ្វើ Channel Disaster Recovery Migration
  const handleMigrateChannel = async (e) => {
    e.preventDefault();
    if (!newChannelId.trim()) return;

    if (!window.confirm(`តើអ្នកពិតជាចង់ Migrate សមាជិក VIP ទាំងអស់ទៅកាន់ Channel ID: ${newChannelId} មែនទេ?`)) {
      return;
    }

    try {
      setMigrating(true);
      setMigrationNotice(null);
      const res = await fetch('/api/payment/channel/migrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_channel_id: newChannelId }),
      });
      const data = await res.json();
      if (data.success) {
        setMigrationNotice({ type: 'success', text: data.message });
        setNewChannelId('');
      } else {
        setMigrationNotice({ type: 'error', text: data.error || 'បរាជ័យក្នុងការ Migrate' });
      }
    } catch (err) {
      setMigrationNotice({ type: 'error', text: err.message });
    } finally {
      setMigrating(false);
    }
  };

  return (
    <div className="dashboard-container">
      {/* Sidebar */}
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

        <div className="sidebar-body">
          <nav className="nav-links">
            <button
              className={`nav-item ${activeTab === 'overview' ? 'active' : ''}`}
              onClick={() => setActiveTab('overview')}
            >
              <span>📊</span>
              <span>ផ្ទាំងទូទៅ (Overview)</span>
            </button>
            <button
              className={`nav-item ${activeTab === 'users' ? 'active' : ''}`}
              onClick={() => setActiveTab('users')}
            >
              <span>👥</span>
              <span>អ្នកប្រើប្រាស់ ({users.length})</span>
            </button>
            <button
              className={`nav-item ${activeTab === 'payments' ? 'active' : ''}`}
              onClick={() => setActiveTab('payments')}
            >
              <span>💳</span>
              <span>ការទូទាត់ ($1 / $5)</span>
            </button>
            <button
              className={`nav-item ${activeTab === 'broadcast' ? 'active' : ''}`}
              onClick={() => setActiveTab('broadcast')}
            >
              <span>📢</span>
              <span>ផ្សាយពាណិជ្ជកម្ម (Ads)</span>
            </button>
            <button
              className={`nav-item ${activeTab === 'recovery' ? 'active' : ''}`}
              onClick={() => setActiveTab('recovery')}
            >
              <span>🛡️</span>
              <span>Channel Recovery</span>
            </button>
            <button
              className={`nav-item ${activeTab === 'thumbnails' ? 'active' : ''}`}
              onClick={() => setActiveTab('thumbnails')}
            >
              <span>🖼️</span>
              <span>Thumbnails ({thumbnails.length})</span>
            </button>
          </nav>

          <div className="sidebar-footer">
            <div className="status-indicator"></div>
            <div>
              <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>PostgreSQL DB</div>
              <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{stats.databaseStatus}</div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="main-content">
        <header className="header">
          <div>
            <h1>ផ្ទាំងគ្រប់គ្រង Telegram Bot & VIP System</h1>
            <p>ប្រព័ន្ធគ្រប់គ្រងការទូទាត់ KHQR ($1/mo, $5/Lifetime), Ads Broadcast និង Channel Protection</p>
          </div>
          <button className="mat-btn mat-btn-primary" onClick={fetchData}>
            <span>🔄</span>
            <span>{loading ? 'កំពុង Refresh...' : 'Refresh ទិន្នន័យ'}</span>
          </button>
        </header>

        <div className="content-body">
          {/* Stats Grid */}
          <section className="stats-grid">
            <div className="mat-card">
              <div className="stat-card-inner">
                <div className="stat-icon indigo">👥</div>
                <div className="stat-info">
                  <h3>Users សរុប</h3>
                  <p>{stats.totalUsers}</p>
                </div>
              </div>
            </div>

            <div className="mat-card">
              <div className="stat-card-inner">
                <div className="stat-icon amber">💎</div>
                <div className="stat-info">
                  <h3>សមាជិក VIP សកម្ម</h3>
                  <p>{stats.vipSubscribers}</p>
                </div>
              </div>
            </div>

            <div className="mat-card">
              <div className="stat-card-inner">
                <div className="stat-icon emerald">💰</div>
                <div className="stat-info">
                  <h3>ចំណូលសរុប (Revenue)</h3>
                  <p>${stats.totalRevenue?.toFixed(2) || '0.00'}</p>
                </div>
              </div>
            </div>

            <div className="mat-card">
              <div className="stat-card-inner">
                <div className="stat-icon sky">⚡</div>
                <div className="stat-info">
                  <h3>Active ថ្ងៃនេះ</h3>
                  <p>{stats.activeUsersToday}</p>
                </div>
              </div>
            </div>
          </section>

          {/* Tab: Users */}
          {(activeTab === 'overview' || activeTab === 'users') && (
            <section className="mat-table-container">
              <div className="mat-table-header">
                <h2>👥 បញ្ជីអ្នកប្រើប្រាស់ Telegram</h2>
                <span className="mat-chip mat-chip-primary">{users.length} នាក់</span>
              </div>
              <table className="mat-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Telegram ID</th>
                    <th>ឈ្មោះលើ Telegram</th>
                    <th>Username</th>
                    <th>ថ្ងៃចូលរួមដំបូង</th>
                    <th>សកម្មភាពចុងក្រោយ</th>
                    <th>ស្ថានភាព</th>
                  </tr>
                </thead>
                <tbody>
                  {users.length === 0 ? (
                    <tr>
                      <td colSpan="7" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '36px' }}>
                        {loading ? 'កំពុងទាញយកទិន្នន័យ...' : 'មិនទាន់មានទិន្នន័យ User ទេ'}
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => (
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
                        <td>{new Date(u.createdAt).toLocaleDateString('km-KH')}</td>
                        <td>{new Date(u.lastActive).toLocaleTimeString('km-KH')}</td>
                        <td>
                          <span className="mat-chip mat-chip-success">● Active</span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </section>
          )}

          {/* Tab: Payments ($1 / $5) */}
          {(activeTab === 'overview' || activeTab === 'payments') && (
            <section className="mat-table-container" style={{ marginTop: '24px' }}>
              <div className="mat-table-header">
                <h2>💳 ប្រវត្តិការទូទាត់ប្រាក់ (KHQR Payments)</h2>
                <span className="mat-chip mat-chip-primary">{payments.length} ប្រតិបត្តិការ</span>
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
                        {loading ? 'កំពុងទាញយកទិន្នន័យ...' : 'មិនទាន់មានប្រតិបត្តិការបង់ប្រាក់នៅឡើយទេ'}
                      </td>
                    </tr>
                  ) : (
                    payments.map((p) => (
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
                        <td style={{ fontWeight: 700, color: 'var(--success-text)' }}>${p.amount.toFixed(2)}</td>
                        <td>
                          <span className={`mat-chip ${p.status === 'SUCCESS' ? 'mat-chip-success' : 'mat-chip-amber'}`}>
                            {p.status === 'SUCCESS' ? '● ជោគជ័យ' : '⏳ PENDING'}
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
                    ))
                  )}
                </tbody>
              </table>
            </section>
          )}

          {/* Tab: Broadcast Ads */}
          {activeTab === 'broadcast' && (
            <section className="mat-card" style={{ padding: '24px' }}>
              <div style={{ marginBottom: '20px' }}>
                <h2 style={{ fontSize: '18px', fontWeight: 700, marginBottom: '6px' }}>📢 បាញ់សារផ្សាយពាណិជ្ជកម្ម (Broadcast Ads)</h2>
                <p style={{ color: 'var(--text-secondary)', fontSize: '14px' }}>
                  ផ្ញើសារពាណិជ្ជកម្ម ឬដំណឹងពិសេសផ្ទាល់ទៅកាន់ Inbox អ្នកប្រើប្រាស់ Telegram Bot
                </p>
              </div>

              {adNotice && (
                <div style={{
                  padding: '12px 16px',
                  borderRadius: '8px',
                  marginBottom: '16px',
                  backgroundColor: adNotice.type === 'success' ? '#e8f5e9' : '#ffebee',
                  color: adNotice.type === 'success' ? '#2e7d32' : '#c62828',
                  fontSize: '14px',
                  fontWeight: 600,
                }}>
                  {adNotice.text}
                </div>
              )}

              <form onSubmit={handleSendAd}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '16px' }}>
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
                      <option value="FREE">⚪ Free Users តែប៉ុណ្ណោះ (ជំរុញឱ្យទិញ VIP)</option>
                      <option value="VIP">👑 VIP Members តែប៉ុណ្ណោះ</option>
                    </select>
                  </div>
                </div>

                <div style={{ marginBottom: '16px' }}>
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

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '20px' }}>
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

                <button
                  type="submit"
                  disabled={adSending}
                  className="mat-btn mat-btn-primary"
                  style={{ padding: '12px 24px', fontSize: '15px' }}
                >
                  <span>📢</span>
                  <span>{adSending ? 'កំពុងបាញ់ Ad ទៅកាន់ Telegram...' : 'បាញ់សារពាណិជ្ជកម្មឥឡូវនេះ (Send Broadcast)'}</span>
                </button>
              </form>

              {/* Broadcast Logs */}
              <div style={{ marginTop: '36px' }}>
                <h3 style={{ fontSize: '16px', fontWeight: 600, marginBottom: '12px' }}>📜 ប្រវត្តិការបាញ់ Ads កន្លងមក ({broadcastLogs.length})</h3>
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
                        <td colSpan="6" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '24px' }}>
                          មិនទាន់មានប្រវត្តិបាញ់ Ad ទេ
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
              </div>
            </section>
          )}

          {/* Tab: Channel Disaster Recovery */}
          {activeTab === 'recovery' && (
            <section className="mat-card" style={{ padding: '24px' }}>
              <div style={{ marginBottom: '20px' }}>
                <h2 style={{ fontSize: '18px', fontWeight: 700, marginBottom: '6px' }}>🛡️ ប្រព័ន្ធការពារ និងស្ដារ Channel ឡើងវិញ (Disaster Recovery)</h2>
                <p style={{ color: 'var(--text-secondary)', fontSize: '14px' }}>
                  ប្រសិនបើ Channel VIP ចាស់ត្រូវបាន Report, Ban ឬមានបញ្ហាបច្ចេកទេស អ្នកអាចបញ្ចូល Channel ID ថ្មីនៅទីនេះ ដើម្បីឱ្យ Bot បង្កើត Link ថ្មី និងបាញ់ជូនដំណឹងទៅកាន់សមាជិក VIP ទាំងអស់ដោយស្វ័យប្រវត្តិ។
                </p>
              </div>

              {migrationNotice && (
                <div style={{
                  padding: '12px 16px',
                  borderRadius: '8px',
                  marginBottom: '16px',
                  backgroundColor: migrationNotice.type === 'success' ? '#e8f5e9' : '#ffebee',
                  color: migrationNotice.type === 'success' ? '#2e7d32' : '#c62828',
                  fontSize: '14px',
                  fontWeight: 600,
                }}>
                  {migrationNotice.text}
                </div>
              )}

              <form onSubmit={handleMigrateChannel} style={{ maxWidth: '600px' }}>
                <div style={{ marginBottom: '16px' }}>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                    Telegram Channel ID ថ្មី (New Channel ID) *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="ឧ. -1001928374650"
                    value={newChannelId}
                    onChange={(e) => setNewChannelId(e.target.value)}
                    style={{ width: '100%', padding: '12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '15px' }}
                  />
                  <small style={{ display: 'block', marginTop: '6px', color: 'var(--text-secondary)' }}>
                    * ចំណាំ៖ សូមប្រាកដថាបាន Add Bot ចូលទៅក្នុង Channel ថ្មីនេះជា Administrator ដោយបើកសិទ្ធិ "Invite Users via Link" រួចរាល់។
                  </small>
                </div>

                <button
                  type="submit"
                  disabled={migrating}
                  className="mat-btn mat-btn-primary"
                  style={{ backgroundColor: '#e65100', color: '#fff', padding: '12px 24px', fontSize: '15px' }}
                >
                  <span>🔄</span>
                  <span>{migrating ? 'កំពុងដំណើរការ Migration...' : 'ចាប់ផ្ដើមប្ដូរ Channel & Re-invite សមាជិកទាំងអស់'}</span>
                </button>
              </form>
            </section>
          )}

          {/* Tab: Video Thumbnails */}
          {(activeTab === 'thumbnails') && (
            <section className="mat-table-container">
              <div className="mat-table-header">
                <h2>🖼️ បញ្ជី Video Thumbnails ក្នុង Database</h2>
                <span className="mat-chip mat-chip-primary">{thumbnails.length} វីដេអូ</span>
              </div>
              <table className="mat-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>ចំណងជើងវីដេអូ</th>
                    <th>Thumbnail URL</th>
                    <th>Description</th>
                    <th>ថ្ងៃបង្កើត</th>
                  </tr>
                </thead>
                <tbody>
                  {thumbnails.length === 0 ? (
                    <tr>
                      <td colSpan="5" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '36px' }}>
                        {loading ? 'កំពុងទាញយកទិន្នន័យ...' : 'មិនទាន់មាន Video Thumbnail ក្នុង Database ទេ'}
                      </td>
                    </tr>
                  ) : (
                    thumbnails.map((t) => (
                      <tr key={t.id}>
                        <td style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>#{t.id}</td>
                        <td style={{ fontWeight: 600 }}>{t.videoTitle}</td>
                        <td>
                          <a href={t.videoThumbnail} target="_blank" rel="noreferrer" className="link-btn">
                            មើលរូបភាព ↗
                          </a>
                        </td>
                        <td style={{ maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-secondary)' }}>
                          {t.description || '-'}
                        </td>
                        <td>{new Date(t.createdAt).toLocaleDateString('km-KH')}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
