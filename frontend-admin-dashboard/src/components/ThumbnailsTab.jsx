import React, { useState, useEffect } from 'react';
import { apiFetch, parseSafeJson } from '../api.js';
import PaginationBar from './PaginationBar.jsx';
import { buildThumbnailPayload, validateThumbnailInput } from '../utils/dashboardHelpers.js';

export default function ThumbnailsTab({
  thumbnails,
  summary,
  pagination,
  searchInput,
  onSearchChange,
  onPageChange,
  modalState = { open: false, mode: 'add', video: null },
  onOpenAddModal,
  onOpenEditModal,
  onCloseModal,
  initialLoading,
  onUnauthorized,
  onCreated,
}) {
  const isEdit = modalState.mode === 'edit';
  const [form, setForm] = useState({
    videoTitle: '',
    videoThumbnail: '',
    description: '',
    sendAs: 'DOCUMENT',
    postTargets: { bot: true, free: true, vip: true, backup: true },
    episodes: [],
  });
  const [storageMedia, setStorageMedia] = useState([]);
  const [uploadingEpIdx, setUploadingEpIdx] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState(null);
  const [imageMode, setImageMode] = useState('url');

  useEffect(() => {
    if (!modalState.open) return;
    setNotice(null);
    apiFetch('/api/thumbnails/storage-media', {}, { onUnauthorized })
      .then((res) => (res.ok ? parseSafeJson(res) : null))
      .then((data) => {
        if (data?.success && Array.isArray(data.data)) {
          setStorageMedia(data.data);
        }
      })
      .catch(() => {});

    if (isEdit && modalState.video) {
      const existingThumb = modalState.video.videoThumbnail || '';
      setImageMode(existingThumb.startsWith('data:image/') ? 'upload' : 'url');
      const existingEps = Array.isArray(modalState.video.episodes)
        ? modalState.video.episodes.map((ep) => ({
            episodeNumber: ep.episodeNumber,
            title: ep.title || `ភាគ ${ep.episodeNumber}`,
            storageChannelId: ep.storageChannelId,
            storageMessageId: ep.storageMessageId,
            telegramFileId: ep.telegramFileId || '',
            storageInput: String(ep.storageMessageId || ''),
          }))
        : [];
      setForm({
        videoTitle: modalState.video.videoTitle || '',
        videoThumbnail: existingThumb,
        description: modalState.video.description || '',
        sendAs: modalState.video.sendAs || 'DOCUMENT',
        postTargets: { bot: false, free: false, vip: false, backup: false },
        episodes: existingEps,
      });
    } else {
      setImageMode('url');
      setForm({
        videoTitle: '',
        videoThumbnail: '',
        description: '',
        sendAs: 'DOCUMENT',
        postTargets: { bot: true, free: true, vip: true, backup: true },
        episodes: [],
      });
    }
  }, [modalState.open, isEdit, modalState.video, onUnauthorized]);

  const handleAddEpisodeRow = () => {
    setForm((prev) => {
      const nextNum =
        prev.episodes.length > 0
          ? Math.max(...prev.episodes.map((e) => Number(e.episodeNumber) || 0)) + 1
          : 1;
      return {
        ...prev,
        episodes: [
          ...prev.episodes,
          { episodeNumber: nextNum, title: `ភាគ ${nextNum}`, storageInput: '' },
        ],
      };
    });
  };

  const handleUpdateEpisodeRow = (idx, patch) => {
    setForm((prev) => ({
      ...prev,
      episodes: prev.episodes.map((ep, i) => (i === idx ? { ...ep, ...patch } : ep)),
    }));
  };

  const handleRemoveEpisodeRow = (idx) => {
    setForm((prev) => ({
      ...prev,
      episodes: prev.episodes.filter((_, i) => i !== idx),
    }));
  };

  const handleEpisodeFileUpload = async (idx, file) => {
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      setNotice({
        type: 'error',
        text: 'ទំហំវីដេអូលើសពី 50MB (Telegram Bot API កំណត់អតិបរមា 50MB — សូម upload ផ្ទាល់ទៅ Storage Channel)',
      });
      return;
    }

    const ep = form.episodes[idx];
    const formData = new FormData();
    formData.append('video', file);
    formData.append('episodeNumber', String(ep?.episodeNumber || idx + 1));
    formData.append('title', ep?.title || `ភាគ ${idx + 1}`);

    try {
      setUploadingEpIdx(idx);
      setNotice(null);
      const res = await apiFetch(
        '/api/thumbnails/upload-episode',
        { method: 'POST', body: formData },
        { onUnauthorized }
      );
      const data = await parseSafeJson(res);
      if (res.ok && data?.success && data.data) {
        handleUpdateEpisodeRow(idx, {
          storageInput: String(data.data.storageMessageId),
          storageChannelId: data.data.storageChannelId,
          storageMessageId: data.data.storageMessageId,
          telegramFileId: data.data.telegramFileId || '',
        });
        setNotice({
          type: 'success',
          text: `បានផ្ទុក ${ep?.title || `EP ${idx + 1}`} ទៅ Storage Channel (#${data.data.storageMessageId}) រួចរាល់!`,
        });
      } else {
        setNotice({ type: 'error', text: data?.error || 'មិនអាច upload វីដេអូទៅ Storage Channel បានទេ' });
      }
    } catch {
      setNotice({ type: 'error', text: 'មានបញ្ហាក្នុងការ upload វីដេអូ' });
    } finally {
      setUploadingEpIdx(null);
    }
  };

  const handlePostEpisodeComments = async (video) => {
    try {
      const res = await apiFetch(
        `/api/thumbnails/${video.id}/episodes/post-comments`,
        { method: 'POST' },
        { onUnauthorized }
      );
      const data = await parseSafeJson(res);
      if (res.ok && data?.success) {
        const r = data.result || {};
        setNotice({
          type: 'success',
          text: `បានបង្ហោះ Comment EP៖ ជោគជ័យ ${r.postedCount || 0}, រំលង ${r.skippedCount || 0}, បរាជ័យ ${r.failedCount || 0}${r.reason ? ` (${r.reason})` : ''}`,
        });
        onCreated();
      } else {
        setNotice({ type: 'error', text: data?.error || 'មិនអាចបង្ហោះ Comment EP បានទេ' });
      }
    } catch {
      setNotice({ type: 'error', text: 'មានបញ្ហាក្នុងការភ្ជាប់ API' });
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setNotice({ type: 'error', text: 'សូមជ្រើសរើស File រូបភាពតែប៉ុណ្ណោះ (JPG, PNG, WebP)' });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setNotice({ type: 'error', text: 'ទំហំរូបភាពត្រូវតែតូចជាង 2MB' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setNotice(null);
      setForm((prev) => ({ ...prev, videoThumbnail: String(reader.result || '') }));
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validation = validateThumbnailInput(form);
    if (!validation.valid) {
      setNotice({ type: 'error', text: validation.error });
      return;
    }

    try {
      setSubmitting(true);
      setNotice(null);
      const payload = buildThumbnailPayload(form);
      const url = isEdit ? `/api/thumbnails/${modalState.video.id}` : '/api/thumbnails';
      const method = isEdit ? 'PUT' : 'POST';

      const res = await apiFetch(
        url,
        {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
        { onUnauthorized }
      );
      const data = await parseSafeJson(res);
      if (res.ok && data?.success) {
        const postedChannelsCount = data.postResult?.postedChannels?.length || 0;
        const botSentCount = data.postResult?.botSentCount || 0;
        const targetSummary = !isEdit
          ? ` (Channels: ${postedChannelsCount}, Bot: ${botSentCount} នាក់)`
          : '';
        setNotice({
          type: 'success',
          text: data.queued
            ? `បានបង្កើត Video Thumbnail! ${data.message || 'កំពុងផ្សាយនៅ Background...'}`
            : isEdit
            ? 'បានកែប្រែ Video Thumbnail ជោគជ័យ!'
            : `បានបង្កើត Video Thumbnail ជោគជ័យ!${targetSummary}`,
        });
        onCreated();
        onCloseModal();
      } else {
        setNotice({ type: 'error', text: data?.message || data?.error || 'ប្រតិបត្តិការបរាជ័យ' });
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (t) => {
    if (!window.confirm(`តើអ្នកពិតជាចង់លុប Video "${t.videoTitle}" មែនទេ?`)) return;
    try {
      const res = await apiFetch(`/api/thumbnails/${t.id}`, { method: 'DELETE' }, { onUnauthorized });
      if (res.ok) {
        onCreated();
      }
    } catch {
      // Handled by next refresh or banner
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Summary Cards */}
      <section className="stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', marginBottom: 0 }}>
        <div className="mat-card">
          <div className="stat-card-inner">
            <div className="stat-icon indigo">🎬</div>
            <div className="stat-info">
              <h3>Total Videos</h3>
              <p>{summary?.totalVideos ?? pagination.total ?? 0}</p>
            </div>
          </div>
        </div>
        <div className="mat-card">
          <div className="stat-card-inner">
            <div className="stat-icon amber">⚡</div>
            <div className="stat-info">
              <h3>Videos Today</h3>
              <p>{summary?.videosToday ?? 0}</p>
            </div>
          </div>
        </div>
      </section>

      {notice?.type === 'success' && (
        <div
          role="status"
          style={{
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: '#e8f5e9',
            color: '#2e7d32',
            fontSize: '14px',
            fontWeight: 600,
          }}
        >
          {notice.text}
        </div>
      )}

      {/* Thumbnails List Table */}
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
              onClick={() => {
                setNotice(null);
                onOpenAddModal();
              }}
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
              <th>Description</th>
              <th>ថ្ងៃបង្កើត</th>
              <th>សកម្មភាព</th>
            </tr>
          </thead>
          <tbody>
            {thumbnails.length === 0 ? (
              <tr>
                <td colSpan="6" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '36px' }}>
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
                  <td style={{ fontWeight: 600 }}>
                    <div>{t.videoTitle}</div>
                    {Array.isArray(t.episodes) && t.episodes.length > 0 && (
                      <span
                        style={{
                          display: 'inline-block',
                          marginTop: '4px',
                          fontSize: '11px',
                          padding: '2px 8px',
                          borderRadius: '999px',
                          backgroundColor: 'var(--primary-light)',
                          color: 'var(--primary)',
                          fontWeight: 600,
                        }}
                      >
                        🎞️ {t.episodes.length} EP
                      </span>
                    )}
                  </td>
                  <td style={{ maxWidth: '280px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-secondary)' }}>
                    {t.description || '-'}
                  </td>
                  <td>{new Date(t.createdAt).toLocaleDateString('km-KH')}</td>
                  <td>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      {Array.isArray(t.episodes) && t.episodes.length > 0 && (
                        <button
                          type="button"
                          className="mat-btn"
                          title="Post EP Comments to VIP Discussion"
                          onClick={() => handlePostEpisodeComments(t)}
                          style={{ padding: '6px 10px', fontSize: '13px', border: '1px solid var(--border-divider)', backgroundColor: '#eef2ff', color: '#4338ca' }}
                        >
                          💬
                        </button>
                      )}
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
                        title="Delete Video"
                        onClick={() => handleDelete(t)}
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

      {/* Add / Edit Video Modal */}
      {modalState.open && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={onCloseModal}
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
            style={{
              width: '100%',
              maxWidth: '580px',
              padding: '24px',
              boxShadow: 'var(--elevation-3)',
              maxHeight: '90vh',
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2 style={{ fontSize: '18px', fontWeight: 700 }}>
                {isEdit ? '✏️ កែប្រែ Video Thumbnail' : '➕ បន្ថែម Video Thumbnail ថ្មី'}
              </h2>
              <button
                type="button"
                onClick={onCloseModal}
                aria-label="Close modal"
                style={{ background: 'transparent', border: 'none', fontSize: '18px', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                ✕
              </button>
            </div>

            {notice?.type === 'error' && (
              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: '8px',
                  marginBottom: '14px',
                  backgroundColor: '#ffebee',
                  color: '#c62828',
                  fontSize: '13px',
                  fontWeight: 600,
                }}
              >
                {notice.text}
              </div>
            )}

            <form onSubmit={handleSubmit}>
              <div style={{ marginBottom: '14px' }}>
                <label htmlFor="thumb-title" style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  ចំណងជើងវីដេអូ (Video Title) *
                </label>
                <input
                  id="thumb-title"
                  type="text"
                  required
                  placeholder="ឧ. វីដេអូថ្មីពិសេស..."
                  value={form.videoTitle}
                  onChange={(e) => setForm({ ...form, videoTitle: e.target.value })}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px' }}
                />
              </div>

              <div style={{ marginBottom: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <label htmlFor="thumb-url" style={{ fontSize: '13px', fontWeight: 600 }}>
                    រូបភាព Thumbnail *
                  </label>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      className="mat-btn"
                      onClick={() => setImageMode('url')}
                      style={{
                        padding: '4px 10px',
                        fontSize: '12px',
                        backgroundColor: imageMode === 'url' ? 'var(--primary-light)' : '#fff',
                        color: imageMode === 'url' ? 'var(--primary)' : 'var(--text-secondary)',
                        border: '1px solid var(--border-divider)',
                      }}
                    >
                      🔗 ដាក់ URL
                    </button>
                    <button
                      type="button"
                      className="mat-btn"
                      onClick={() => setImageMode('upload')}
                      style={{
                        padding: '4px 10px',
                        fontSize: '12px',
                        backgroundColor: imageMode === 'upload' ? 'var(--primary-light)' : '#fff',
                        color: imageMode === 'upload' ? 'var(--primary)' : 'var(--text-secondary)',
                        border: '1px solid var(--border-divider)',
                      }}
                    >
                      📁 Upload រូបភាព
                    </button>
                  </div>
                </div>

                {imageMode === 'url' ? (
                  <input
                    id="thumb-url"
                    type="url"
                    required
                    placeholder="https://example.com/thumbnail.jpg"
                    value={form.videoThumbnail.startsWith('data:image/') ? '' : form.videoThumbnail}
                    onChange={(e) => setForm({ ...form, videoThumbnail: e.target.value })}
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px' }}
                  />
                ) : (
                  <input
                    id="thumb-file"
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px dashed var(--border-divider)', fontSize: '13px', backgroundColor: '#fafafa' }}
                  />
                )}

                {form.videoThumbnail && (
                  <div style={{ marginTop: '10px' }}>
                    <img
                      src={form.videoThumbnail}
                      alt="Preview"
                      style={{
                        maxHeight: '220px',
                        maxWidth: '100%',
                        borderRadius: '8px',
                        border: '1px solid var(--border-subtle)',
                        objectFit: 'cover',
                      }}
                    />
                  </div>
                )}
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label htmlFor="thumb-desc" style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  ការពិពណ៌នា (Description - Optional)
                </label>
                <textarea
                  id="thumb-desc"
                  rows="3"
                  placeholder="សរសេរការពិពណ៌នាសម្រាប់វីដេអូនេះ..."
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '14px', fontFamily: 'inherit' }}
                ></textarea>
              </div>

              {/* Episodes (Storage Channel -> VIP Comment) */}
              <div style={{ marginBottom: '16px', padding: '12px 14px', borderRadius: '8px', backgroundColor: '#f8fafc', border: '1px solid var(--border-subtle)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                      🎞️ ភាគវីដេអូ (Episodes — Storage Channel)
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                      ជ្រើសពី Storage Channel ឬ Paste Telegram Link (t.me/c/.../123) ដើម្បីឱ្យ Bot Comment ក្រោមវីដេអូ VIP
                    </div>
                  </div>
                  <button
                    type="button"
                    className="mat-btn"
                    onClick={handleAddEpisodeRow}
                    style={{ padding: '6px 10px', fontSize: '12px', backgroundColor: 'var(--primary)', color: '#fff', whiteSpace: 'nowrap' }}
                  >
                    + បន្ថែមភាគ (EP)
                  </button>
                </div>

                {form.episodes.length === 0 ? (
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                    មិនទាន់មានភាគ (EP) ទេ — ចុច &quot;+ បន្ថែមភាគ&quot; បើវីដេអូនេះមានច្រើនភាគ។
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {form.episodes.map((ep, idx) => (
                      <div key={idx} style={{ display: 'grid', gridTemplateColumns: '64px 1fr 1.4fr 34px', gap: '6px', alignItems: 'center' }}>
                        <input
                          type="number"
                          min="1"
                          placeholder="EP"
                          value={ep.episodeNumber}
                          onChange={(e) => handleUpdateEpisodeRow(idx, { episodeNumber: Number(e.target.value) })}
                          style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '13px' }}
                        />
                        <input
                          type="text"
                          placeholder="ឈ្មោះភាគ (ឧ. ភាគ ១)"
                          value={ep.title}
                          onChange={(e) => handleUpdateEpisodeRow(idx, { title: e.target.value })}
                          style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '13px' }}
                        />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          {storageMedia.length > 0 && (
                            <select
                              value={
                                storageMedia.some(
                                  (m) => String(m.messageId) === String(ep.storageInput)
                                )
                                  ? String(ep.storageInput)
                                  : ''
                              }
                              onChange={(e) => {
                                const msgId = e.target.value;
                                const picked = storageMedia.find((m) => String(m.messageId) === msgId);
                                if (picked) {
                                  handleUpdateEpisodeRow(idx, {
                                    storageInput: String(picked.messageId),
                                    storageChannelId: picked.channelId,
                                    storageMessageId: picked.messageId,
                                    telegramFileId: picked.fileId || '',
                                  });
                                }
                              }}
                              style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '12px', backgroundColor: '#fff' }}
                            >
                              <option value="">-- ជ្រើសពី Storage --</option>
                              {storageMedia.map((m) => (
                                <option key={`${m.channelId}-${m.messageId}`} value={String(m.messageId)}>
                                  #{m.messageId} {m.caption || m.fileName || m.mediaType}
                                </option>
                              ))}
                            </select>
                          )}
                          <input
                            type="text"
                            placeholder="Link ឬ Msg ID (ឧ. 45 ឬ https://t.me/c/.../45)"
                            value={ep.storageInput}
                            onChange={(e) =>
                              handleUpdateEpisodeRow(idx, {
                                storageInput: e.target.value,
                                storageChannelId: undefined,
                                storageMessageId: undefined,
                              })
                            }
                            style={{ padding: '7px 8px', borderRadius: '6px', border: '1px solid #ddd', fontSize: '12px' }}
                          />
                          <label
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '6px',
                              padding: '5px 8px',
                              borderRadius: '6px',
                              border: '1px dashed var(--primary)',
                              backgroundColor: uploadingEpIdx === idx ? '#e0e7ff' : '#fff',
                              color: 'var(--primary)',
                              fontSize: '11px',
                              fontWeight: 600,
                              cursor: uploadingEpIdx === idx ? 'wait' : 'pointer',
                            }}
                          >
                            {uploadingEpIdx === idx
                              ? '⏳ កំពុងផ្ទុកទៅ Storage...'
                              : ep.storageMessageId
                              ? `✅ រួចរាល់ (#${ep.storageMessageId}) — ផ្លាស់ប្ដូរ File`
                              : '📤 Upload Video File (≤ 50MB)'}
                            <input
                              type="file"
                              accept="video/*"
                              disabled={uploadingEpIdx !== null}
                              style={{ display: 'none' }}
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (file) handleEpisodeFileUpload(idx, file);
                              }}
                            />
                          </label>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveEpisodeRow(idx)}
                          title="លុបភាគ"
                          style={{ padding: '6px', borderRadius: '6px', border: 'none', backgroundColor: '#fee2e2', color: '#b91c1c', cursor: 'pointer' }}
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {!isEdit && (
                <>
                  <div style={{ marginBottom: '14px' }}>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '8px' }}>
                      ទម្រង់ផ្ញើលើ Telegram (Send As)
                    </label>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      {[
                        { value: 'DOCUMENT', label: '📎 Document (គុណភាពដើម)' },
                        { value: 'PHOTO', label: '🖼️ Photo' },
                      ].map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          className="mat-btn"
                          onClick={() => setForm((prev) => ({ ...prev, sendAs: opt.value }))}
                          style={{
                            flex: 1,
                            justifyContent: 'center',
                            padding: '8px 12px',
                            fontSize: '13px',
                            backgroundColor: form.sendAs === opt.value ? 'var(--primary-light)' : '#fff',
                            color: form.sendAs === opt.value ? 'var(--primary)' : 'var(--text-secondary)',
                            border:
                              form.sendAs === opt.value
                                ? '1px solid var(--primary)'
                                : '1px solid var(--border-divider)',
                          }}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div style={{ marginBottom: '18px', padding: '12px 14px', borderRadius: '8px', backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '13px', fontWeight: 700, marginBottom: '10px', color: 'var(--text-primary)' }}>
                    🎯 គោលដៅបង្ហោះ (Post Targets) — មិនបង្ហោះទៅ Service Channel ទេ
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                    {[
                      { key: 'bot', label: '🤖 Bot (Users)' },
                      { key: 'free', label: '🎬 Free Channel' },
                      { key: 'vip', label: '👑 VIP Channel' },
                      { key: 'backup', label: '🛟 Backup Channel' },
                    ].map((target) => (
                      <label
                        key={target.key}
                        style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 500, cursor: 'pointer' }}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(form.postTargets?.[target.key])}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              postTargets: {
                                ...prev.postTargets,
                                [target.key]: e.target.checked,
                              },
                            }))
                          }
                        />
                        <span>{target.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
                </>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  className="mat-btn"
                  onClick={onCloseModal}
                  style={{ padding: '10px 18px', border: '1px solid var(--border-divider)' }}
                >
                  បោះបង់
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="mat-btn mat-btn-primary"
                  style={{ padding: '10px 22px', fontSize: '14px' }}
                >
                  <span>🖼️</span>
                  <span>{submitting ? 'កំពុងរក្សាទុក...' : isEdit ? 'រក្សាទុកការកែប្រែ' : 'បង្កើត Thumbnail'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
