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
  });
  const [submitting, setSubmitting] = useState(false);
  const [busyVideoId, setBusyVideoId] = useState(null);
  const [confirmModal, setConfirmModal] = useState(null); // { type: 'restore' | 'delete', video }
  const [notice, setNotice] = useState(null);
  const [imageMode, setImageMode] = useState('url');

  useEffect(() => {
    if (!modalState.open) return;
    setNotice(null);

    if (isEdit && modalState.video) {
      const existingThumb = modalState.video.videoThumbnail || '';
      setImageMode(existingThumb.startsWith('data:image/') ? 'upload' : 'url');
      setForm({
        videoTitle: modalState.video.videoTitle || '',
        videoThumbnail: existingThumb,
        description: modalState.video.description || '',
        sendAs: modalState.video.sendAs || 'DOCUMENT',
        postTargets: { bot: false, free: false, vip: false, backup: false },
      });
    } else {
      setImageMode('url');
      setForm({
        videoTitle: '',
        videoThumbnail: '',
        description: '',
        sendAs: 'DOCUMENT',
        postTargets: { bot: true, free: true, vip: true, backup: true },
      });
    }
  }, [modalState.open, isEdit, modalState.video]);

  const handleDeleteEpisode = async (videoId, ep) => {
    if (!window.confirm(`លុប EP ${ep.episodeNumber} (${ep.title || ''})?`)) return;
    try {
      const res = await apiFetch(
        `/api/thumbnails/${videoId}/episodes/${ep.id}`,
        { method: 'DELETE' },
        { onUnauthorized }
      );
      if (res.ok) {
        onCreated();
      }
    } catch {
      setNotice({ type: 'error', text: 'មិនអាចលុប EP បានទេ' });
    }
  };

  const executeRestoreSync = async (video) => {
    if (!video || busyVideoId === video.id) return;
    setBusyVideoId(video.id);
    try {
      const repostRes = await apiFetch(
        `/api/thumbnails/${video.id}/repost-missing`,
        { method: 'POST' },
        { onUnauthorized }
      );
      const repostData = await parseSafeJson(repostRes);
      if (!repostRes.ok || !repostData?.success) {
        setNotice({
          type: 'error',
          text: repostData?.error || 'មិនអាចពិនិត្យ និងបង្ហោះទៅ Channel ដែលខ្វះបានទេ',
        });
        return;
      }

      const r = repostData.result || {};
      let epSummary = '';
      if (Array.isArray(video.episodes) && video.episodes.length > 0) {
        const epRes = await apiFetch(
          `/api/thumbnails/${video.id}/episodes/post-comments`,
          { method: 'POST' },
          { onUnauthorized }
        );
        const epData = await parseSafeJson(epRes);
        if (epRes.ok && epData?.success) {
          const er = epData.result || {};
          epSummary = ` | Comment EPs៖ ជោគជ័យ ${er.postedCount || 0}, រំលង ${er.skippedCount || 0}, បរាជ័យ ${er.failedCount || 0}`;
        } else {
          epSummary = ` | Comment EPs៖ បរាជ័យ (${epData?.error || 'Error'})`;
        }
      }

      const removedInfo = r.removedCount > 0 ? ` (រកឃើញសារលុប ${r.removedCount})` : '';
      setNotice({
        type: 'success',
        text: `Restore & Sync${removedInfo}៖ Channels ជោគជ័យ ${r.postedCount || 0}, បរាជ័យ ${r.failedCount || 0}${epSummary}`,
      });
      setConfirmModal(null);
      onCreated();
    } catch {
      setNotice({ type: 'error', text: 'មានបញ្ហាក្នុងការភ្ជាប់ API' });
    } finally {
      setBusyVideoId(null);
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

  const executeDelete = async (t) => {
    if (!t || busyVideoId === t.id) return;
    setBusyVideoId(t.id);
    try {
      const res = await apiFetch(`/api/thumbnails/${t.id}`, { method: 'DELETE' }, { onUnauthorized });
      if (res.ok) {
        setNotice({ type: 'success', text: `បានលុប Video "${t.videoTitle}" ជោគជ័យ` });
        setConfirmModal(null);
        onCreated();
      } else {
        const data = await parseSafeJson(res);
        setNotice({ type: 'error', text: data?.error || 'មិនអាចលុប Video បានទេ' });
      }
    } catch {
      setNotice({ type: 'error', text: 'មានបញ្ហាក្នុងការភ្ជាប់ API' });
    } finally {
      setBusyVideoId(null);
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

      {notice && (
        <div
          role="status"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: notice.type === 'error' ? '#ffebee' : '#e8f5e9',
            color: notice.type === 'error' ? '#c62828' : '#2e7d32',
            fontSize: '14px',
            fontWeight: 600,
          }}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            aria-label="Close notice"
            onClick={() => setNotice(null)}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'inherit',
              fontSize: '16px',
              lineHeight: 1,
              cursor: 'pointer',
              padding: '2px 6px',
            }}
          >
            ✕
          </button>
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
                <td colSpan="8" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '36px' }}>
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
                    <span
                      className={`mat-chip ${Array.isArray(t.episodes) && t.episodes.length > 0 ? 'mat-chip-primary' : 'mat-chip-muted'}`}
                    >
                      🎞️ {Array.isArray(t.episodes) ? t.episodes.length : 0} EP
                    </span>
                  </td>
                  <td>
                    {(() => {
                      const cov = t.channelCoverage;
                      if (!cov) return <span className="mat-chip mat-chip-muted">-</span>;
                      const allGood = cov.missing?.length === 0;
                      const missingRoles = (cov.missing || []).map((m) => m.role).join(', ');
                      const postedRoles = (cov.posted || []).map((p) => p.role).join(', ');
                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                          <span
                            className={`mat-chip ${allGood ? 'mat-chip-success' : 'mat-chip-amber'}`}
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
                        onClick={() => setConfirmModal({ type: 'restore', video: t })}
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
                        onClick={() => setConfirmModal({ type: 'delete', video: t })}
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
              maxWidth: '900px',
              padding: 0,
              boxShadow: 'var(--elevation-3)',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '18px 24px',
                borderBottom: '1px solid var(--border-subtle)',
                flexShrink: 0,
              }}
            >
              <h2 style={{ fontSize: '18px', fontWeight: 700, margin: 0 }}>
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
                  margin: '14px 24px 0',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: '#ffebee',
                  color: '#c62828',
                  fontSize: '13px',
                  fontWeight: 600,
                }}
              >
                {notice.text}
              </div>
            )}

            <form
              onSubmit={handleSubmit}
              style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}
            >
              <div
                style={{
                  padding: '22px 24px',
                  overflowY: 'auto',
                  flex: 1,
                  display: 'grid',
                  gridTemplateColumns: 'minmax(260px, 310px) 1fr',
                  gap: '24px',
                  alignItems: 'start',
                }}
              >
                {/* Left Column: Thumbnail Upload / URL & Preview */}
                <div
                  style={{
                    padding: '14px',
                    borderRadius: '12px',
                    backgroundColor: 'var(--bg-subtle)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                    <label htmlFor="thumb-url" style={{ fontSize: '13px', fontWeight: 700 }}>
                      រូបភាព Thumbnail *
                    </label>
                    <div style={{ display: 'flex', gap: '4px' }}>
                      <button
                        type="button"
                        className="mat-btn"
                        onClick={() => setImageMode('url')}
                        style={{
                          padding: '4px 9px',
                          fontSize: '12px',
                          backgroundColor: imageMode === 'url' ? 'var(--primary-light)' : '#fff',
                          color: imageMode === 'url' ? 'var(--primary)' : 'var(--text-secondary)',
                          border: '1px solid var(--border-divider)',
                        }}
                      >
                        🔗 URL
                      </button>
                      <button
                        type="button"
                        className="mat-btn"
                        onClick={() => setImageMode('upload')}
                        style={{
                          padding: '4px 9px',
                          fontSize: '12px',
                          backgroundColor: imageMode === 'upload' ? 'var(--primary-light)' : '#fff',
                          color: imageMode === 'upload' ? 'var(--primary)' : 'var(--text-secondary)',
                          border: '1px solid var(--border-divider)',
                        }}
                      >
                        📁 Upload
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
                      style={{ width: '100%', padding: '9px 11px', borderRadius: '8px', border: '1px solid var(--border-divider)', fontSize: '13px', backgroundColor: '#fff' }}
                    />
                  ) : (
                    <input
                      id="thumb-file"
                      type="file"
                      accept="image/*"
                      onChange={handleFileChange}
                      style={{ width: '100%', padding: '9px 10px', borderRadius: '8px', border: '1px dashed var(--border-divider)', fontSize: '12px', backgroundColor: '#fff' }}
                    />
                  )}

                  {form.videoThumbnail ? (
                    <div style={{ marginTop: '12px' }}>
                      <img
                        src={form.videoThumbnail}
                        alt="Preview"
                        style={{
                          width: '100%',
                          maxHeight: '340px',
                          borderRadius: '10px',
                          border: '1px solid var(--border-subtle)',
                          objectFit: 'cover',
                          display: 'block',
                        }}
                      />
                    </div>
                  ) : (
                    <div
                      style={{
                        marginTop: '12px',
                        height: '220px',
                        borderRadius: '10px',
                        border: '1px dashed var(--border-divider)',
                        backgroundColor: '#fff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--text-secondary)',
                        fontSize: '13px',
                      }}
                    >
                      🖼️ Preview Thumbnail
                    </div>
                  )}
                </div>

                {/* Right Column: Title, Description, Targets / Episodes */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div>
                    <label htmlFor="thumb-title" style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '6px' }}>
                      ចំណងជើងវីដេអូ (Video Title) *
                    </label>
                    <input
                      id="thumb-title"
                      type="text"
                      required
                      placeholder="ឧ. វីដេអូថ្មីពិសេស..."
                      value={form.videoTitle}
                      onChange={(e) => setForm({ ...form, videoTitle: e.target.value })}
                      style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid var(--border-divider)', fontSize: '14px' }}
                    />
                  </div>

                  <div>
                    <label htmlFor="thumb-desc" style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '6px' }}>
                      ការពិពណ៌នា (Description - Optional)
                    </label>
                    <textarea
                      id="thumb-desc"
                      rows="4"
                      placeholder="សរសេរការពិពណ៌នាសម្រាប់វីដេអូនេះ..."
                      value={form.description}
                      onChange={(e) => setForm({ ...form, description: e.target.value })}
                      style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid var(--border-divider)', fontSize: '14px', fontFamily: 'inherit', resize: 'vertical' }}
                    ></textarea>
                  </div>

                  {isEdit && Array.isArray(modalState.video?.episodes) && modalState.video.episodes.length > 0 && (
                    <div style={{ padding: '12px 14px', borderRadius: '10px', backgroundColor: '#f8fafc', border: '1px solid var(--border-subtle)' }}>
                      <div style={{ fontSize: '13px', fontWeight: 700, marginBottom: '8px', color: 'var(--text-primary)' }}>
                        🎞️ ភាគដែលបានរក្សាទុកពី Storage Comment ({modalState.video.episodes.length} EP)
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '220px', overflowY: 'auto' }}>
                        {modalState.video.episodes.map((ep) => (
                          <div key={ep.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', padding: '7px 10px', backgroundColor: '#fff', borderRadius: '6px', border: '1px solid var(--border-subtle)' }}>
                            <span>
                              <strong>EP {ep.episodeNumber}</strong> — {ep.title || `ភាគ ${ep.episodeNumber}`}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleDeleteEpisode(modalState.video.id, ep)}
                              style={{ padding: '3px 10px', borderRadius: '5px', border: '1px solid #fca5a5', backgroundColor: '#fee2e2', color: '#dc2626', cursor: 'pointer', fontSize: '11px', fontWeight: 600 }}
                            >
                              លុប
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {!isEdit && (
                    <>
                      <div>
                        <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '8px' }}>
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

                      <div style={{ padding: '12px 14px', borderRadius: '10px', backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border-subtle)' }}>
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
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: '10px',
                  padding: '14px 24px',
                  borderTop: '1px solid var(--border-subtle)',
                  backgroundColor: '#fff',
                  flexShrink: 0,
                }}
              >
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

      {/* Confirmation Modal (Restore/Sync & Delete) */}
      {confirmModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1100,
            padding: '16px',
          }}
        >
          <div className="mat-card" style={{ width: '100%', maxWidth: '440px', padding: '24px' }}>
            <h3 style={{ margin: '0 0 10px 0', fontSize: '17px', fontWeight: 700, color: confirmModal.type === 'delete' ? '#dc2626' : '#c2410c' }}>
              {confirmModal.type === 'delete' ? '🗑️ បញ្ជាក់ការលុប Video' : '🔄 បញ្ជាក់ការ Restore & Sync'}
            </h3>
            <p style={{ margin: '0 0 18px 0', fontSize: '14px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              {confirmModal.type === 'delete' ? (
                <>
                  តើអ្នកពិតជាចង់លុប Video <strong>"{confirmModal.video?.videoTitle}"</strong> មែនទេ?
                  សកម្មភាពនេះនឹងលុបទាំងក្នុង Database, EP ទាំងអស់ និង Post លើ Telegram Channels។
                </>
              ) : (
                <>
                  តើអ្នកចង់ពិនិត្យសារដែលបាត់/លុប និងបង្ហោះ Video <strong>"{confirmModal.video?.videoTitle}"</strong> ព្រមទាំង EP Comments ឡើងវិញទៅគ្រប់ Channel មែនទេ?
                </>
              )}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                className="mat-btn"
                disabled={busyVideoId === confirmModal.video?.id}
                onClick={() => setConfirmModal(null)}
                style={{ padding: '8px 16px', border: '1px solid var(--border-divider)' }}
              >
                បោះបង់
              </button>
              <button
                type="button"
                className="mat-btn"
                disabled={busyVideoId === confirmModal.video?.id}
                onClick={() =>
                  confirmModal.type === 'delete'
                    ? executeDelete(confirmModal.video)
                    : executeRestoreSync(confirmModal.video)
                }
                style={{
                  padding: '8px 18px',
                  fontWeight: 600,
                  color: '#fff',
                  backgroundColor: confirmModal.type === 'delete' ? '#dc2626' : '#ea580c',
                  opacity: busyVideoId === confirmModal.video?.id ? 0.6 : 1,
                }}
              >
                {busyVideoId === confirmModal.video?.id
                  ? 'កំពុងដំណើរការ...'
                  : confirmModal.type === 'delete'
                  ? 'បញ្ជាក់ លុប'
                  : 'បញ្ជាក់ Restore & Sync'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
