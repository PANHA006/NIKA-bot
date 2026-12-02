import React, { useState, useEffect } from 'react';
import { apiFetch, parseSafeJson } from '../api.js';

export default function ChannelModal({
  isOpen = false,
  mode = 'add',
  selectedChannel = null,
  onClose,
  onUnauthorized,
  onSaved,
}) {
  const isEdit = mode === 'edit';
  const [name, setName] = useState('');
  const [channelId, setChannelId] = useState('');
  const [role, setRole] = useState('BACKUP');
  const [status, setStatus] = useState('LIVE');
  const [discussionChatId, setDiscussionChatId] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    setNotice(null);
    if (isEdit && selectedChannel) {
      setName(selectedChannel.name || '');
      setChannelId(selectedChannel.channelId || '');
      setRole(selectedChannel.role || 'BACKUP');
      setStatus(selectedChannel.status || 'LIVE');
      setDiscussionChatId(selectedChannel.discussionChatId || selectedChannel.linkedChatId || '');
      setDescription(selectedChannel.description || '');
    } else {
      setName('');
      setChannelId('');
      setRole('BACKUP');
      setStatus('LIVE');
      setDiscussionChatId('');
      setDescription('');
    }
  }, [isOpen, isEdit, selectedChannel]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || !channelId.trim()) {
      setNotice({ type: 'error', text: 'សូមបញ្ចូលឈ្មោះ Channel និង Channel ID' });
      return;
    }

    try {
      setSubmitting(true);
      setNotice(null);
      const url = isEdit ? `/api/channels/${selectedChannel.id}` : '/api/channels';
      const method = isEdit ? 'PUT' : 'POST';
      const res = await apiFetch(
        url,
        {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: name.trim(),
            channelId: channelId.trim(),
            role,
            status,
            discussionChatId: discussionChatId.trim(),
            description: description.trim(),
          }),
        },
        { onUnauthorized }
      );
      const data = await parseSafeJson(res);
      if (res.ok && data?.success) {
        onSaved();
        onClose();
      } else {
        setNotice({ type: 'error', text: data?.error || 'ប្រតិបត្តិការបរាជ័យ' });
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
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
      <div
        className="mat-card"
        onClick={(e) => e.stopPropagation()}
        style={{ width: '100%', maxWidth: '520px', padding: '24px', boxShadow: 'var(--elevation-3)' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 700 }}>
            {isEdit ? '✏️ កែប្រែ Channel' : '➕ បន្ថែម Channel ថ្មី (ឧ. NIKA Backup)'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            style={{ background: 'transparent', border: 'none', fontSize: '18px', cursor: 'pointer', color: 'var(--text-secondary)' }}
          >
            ✕
          </button>
        </div>

        {notice && (
          <div style={{ padding: '10px 14px', borderRadius: '8px', marginBottom: '14px', backgroundColor: '#ffebee', color: '#c62828', fontSize: '13px', fontWeight: 600 }}>
            {notice.text}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: '14px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
              ឈ្មោះ Channel *
            </label>
            <input
              type="text"
              required
              placeholder="ឧ. NIKA Backup"
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px' }}
            />
          </div>

          <div style={{ marginBottom: '14px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
              Telegram Channel ID *
            </label>
            <input
              type="text"
              required
              placeholder="ឧ. -1001928374650"
              value={channelId}
              onChange={(e) => setChannelId(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px' }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                ប្រភេទ (Role)
              </label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px', backgroundColor: '#fff' }}
              >
                <option value="BACKUP">🛟 BACKUP (NIKA Backup)</option>
                <option value="VIP">👑 VIP Channel</option>
                <option value="SERVICE">🧾 SERVICE Receipt</option>
                <option value="FREE">🎬 FREE Video</option>
                <option value="STORAGE">🗄️ STORAGE (Video Database)</option>
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                ស្ថានភាព (Status)
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px', backgroundColor: '#fff' }}
              >
                <option value="LIVE">● LIVE</option>
                <option value="BANNED">🚫 BANNED</option>
              </select>
            </div>
          </div>

          <div style={{ marginBottom: '14px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
              Discussion Group ID (Optional — Comments)
            </label>
            <input
              type="text"
              placeholder="ឧ. -1005947069889 (ទុកទទេដើម្បីទាញស្វ័យប្រវត្តិ)"
              value={discussionChatId}
              onChange={(e) => setDiscussionChatId(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px' }}
            />
            <small style={{ display: 'block', marginTop: '4px', color: 'var(--text-secondary)', fontSize: '11px' }}>
              * សូមភ្ជាប់ Discussion Group ក្នុង Telegram Channel Settings ជាមុន រួចចុច 🔍 Check ឬបញ្ចូល ID នៅទីនេះ។
            </small>
          </div>

          <div style={{ marginBottom: '20px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
              ការពិពណ៌នា (Optional)
            </label>
            <input
              type="text"
              placeholder="ឧ. Channel បម្រុងសម្រាប់ពេល VIP/Free ត្រូវបាន Ban"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px' }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <button type="button" className="mat-btn" onClick={onClose} style={{ padding: '10px 18px', border: '1px solid var(--border-divider)' }}>
              បោះបង់
            </button>
            <button type="submit" disabled={submitting} className="mat-btn mat-btn-primary" style={{ padding: '10px 22px' }}>
              {submitting ? 'កំពុងរក្សាទុក...' : isEdit ? 'រក្សាទុកការកែប្រែ' : 'បន្ថែម Channel'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
