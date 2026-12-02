import React, { useState, useEffect } from 'react';
import { apiFetch, parseSafeJson } from '../api.js';

export default function RecoveryTab({
  isOpen = false,
  channels = [],
  onClose,
  onUnauthorized,
  onRecovered,
}) {
  const [targetRole, setTargetRole] = useState('VIP');
  const [newChannelId, setNewChannelId] = useState('');
  const [repostVideos, setRepostVideos] = useState(true);
  const [migrating, setMigrating] = useState(false);
  const [migrationNotice, setMigrationNotice] = useState(null);

  useEffect(() => {
    if (isOpen) {
      setMigrationNotice(null);
      setNewChannelId('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const backupCandidates = channels.filter((c) => c.role === 'BACKUP' && c.status === 'LIVE');

  const handleMigrateChannel = async (e) => {
    e.preventDefault();
    if (!newChannelId.trim()) return;

    const confirmMsg =
      targetRole === 'VIP'
        ? `តើអ្នកពិតជាចង់ប្ដូរ VIP Channel និង Re-invite សមាជិក VIP ទាំងអស់ទៅកាន់ Channel ID: ${newChannelId} មែនទេ?`
        : `តើអ្នកពិតជាចង់ប្ដូរ ${targetRole} Channel ទៅកាន់ Channel ID: ${newChannelId} មែនទេ?`;

    if (!window.confirm(confirmMsg)) {
      return;
    }

    try {
      setMigrating(true);
      setMigrationNotice(null);
      const res = await apiFetch(
        '/api/channels/recover',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetRole, newChannelId: newChannelId.trim(), repostVideos }),
        },
        { onUnauthorized }
      );
      const data = await parseSafeJson(res);
      if (res.ok && data?.success) {
        setMigrationNotice({ type: 'success', text: data.message });
        setNewChannelId('');
        if (onRecovered) onRecovered();
      } else {
        setMigrationNotice({ type: 'error', text: data?.error || 'បរាជ័យក្នុងការ Migrate' });
      }
    } catch (err) {
      setMigrationNotice({ type: 'error', text: err.message });
    } finally {
      setMigrating(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
        zIndex: 1000,
      }}
    >
      <section
        className="mat-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '620px',
          padding: '24px',
          boxShadow: 'var(--elevation-3)',
          maxHeight: '90vh',
          overflowY: 'auto',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '16px' }}>
          <div>
            <h2 style={{ fontSize: '18px', fontWeight: 700, marginBottom: '6px' }}>
              🛡️ ប្រព័ន្ធការពារ និងស្ដារ Channel ឡើងវិញ (Disaster Recovery)
            </h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>
              ជ្រើសរើស Backup Channel ឬបញ្ចូល Channel ID ថ្មីដើម្បីប្ដូរជំនួសភ្លាមៗដោយមិនបាច់ Restart Server។
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            style={{ background: 'transparent', border: 'none', fontSize: '18px', cursor: 'pointer', color: 'var(--text-secondary)' }}
          >
            ✕
          </button>
        </div>

        {migrationNotice && (
          <div
            style={{
              padding: '12px 16px',
              borderRadius: '8px',
              marginBottom: '16px',
              backgroundColor: migrationNotice.type === 'success' ? '#e8f5e9' : '#ffebee',
              color: migrationNotice.type === 'success' ? '#2e7d32' : '#c62828',
              fontSize: '14px',
              fontWeight: 600,
            }}
          >
            {migrationNotice.text}
          </div>
        )}

        <form onSubmit={handleMigrateChannel}>
          <div style={{ marginBottom: '14px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
              ប្រភេទ Channel ដែលត្រូវស្ដារ (Target Role) *
            </label>
            <select
              value={targetRole}
              onChange={(e) => setTargetRole(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px', backgroundColor: '#fff' }}
            >
              <option value="VIP">👑 VIP Channel (Mark ចាស់ជា Banned + Re-invite សមាជិក VIP ទាំងអស់)</option>
              <option value="FREE">🎬 Free Video Channel (Mark ចាស់ជា Banned + ប្ដូរ Link ថ្មី)</option>
              <option value="STORAGE">🗄️ STORAGE Channel (ស្ដារ Video &amp; EP ពី BACKUP ទៅ STORAGE ថ្មី)</option>
              <option value="BACKUP">🛟 BACKUP Channel (Mirror Video &amp; EP ពី STORAGE ទៅ BACKUP ថ្មី)</option>
              <option value="SERVICE">🧾 Service Receipt Channel (Mark ចាស់ជា Banned + ប្ដូរទីតាំងវិក្កយបត្រ)</option>
            </select>
          </div>

          {backupCandidates.length > 0 && (
            <div style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                ជ្រើសរើសពី NIKA Backup Channel (Optional)
              </label>
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) setNewChannelId(e.target.value);
                }}
                style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px', backgroundColor: '#fff' }}
              >
                <option value="">-- ជ្រើសរើស Backup Channel ដែលមានស្រាប់ --</option>
                {backupCandidates.map((ch) => (
                  <option key={ch.id} value={ch.channelId}>
                    🛟 {ch.name} ({ch.channelId})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div style={{ marginBottom: '18px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
              Telegram Channel ID ថ្មី (New Channel ID) *
            </label>
            <input
              type="text"
              required
              placeholder="ឧ. -1001928374650"
              value={newChannelId}
              onChange={(e) => setNewChannelId(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px' }}
            />
            <small style={{ display: 'block', marginTop: '6px', color: 'var(--text-secondary)' }}>
              * ចំណាំ៖ សូមប្រាកដថាបាន Add Bot ចូលទៅក្នុង Channel ថ្មីនេះជា Administrator ដោយបើកសិទ្ធិ &quot;Invite Users via Link&quot; រួចរាល់។
            </small>
          </div>

          {targetRole !== 'SERVICE' && (
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                marginBottom: '18px',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
                color: 'var(--text-primary)',
              }}
            >
              <input
                type="checkbox"
                checked={repostVideos}
                onChange={(e) => setRepostVideos(e.target.checked)}
              />
              <span>🔄 បង្ហោះវីដេអូចាស់ៗទាំងអស់ទៅ Channel ថ្មីជាជំហានៗ (Step-by-step)</span>
            </label>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <button
              type="button"
              className="mat-btn"
              onClick={onClose}
              style={{ padding: '10px 18px', border: '1px solid var(--border-divider)' }}
            >
              បិទ
            </button>
            <button
              type="submit"
              disabled={migrating}
              className="mat-btn mat-btn-primary"
              style={{ backgroundColor: '#e65100', color: '#fff', padding: '10px 20px', fontSize: '14px' }}
            >
              <span>🔄</span>
              <span>
                {migrating
                  ? 'កំពុងដំណើរការ...'
                  : targetRole === 'VIP'
                  ? 'ប្ដូរ VIP Channel & Re-invite'
                  : `ប្ដូរ ${targetRole} Channel`}
              </span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
