import { useState, useEffect } from 'react';
import { apiFetch, formatApiError, parseSafeJson } from '../../api.js';
import { buildThumbnailPayload, validateThumbnailInput } from '../../utils/dashboardHelpers.js';
import VideoForm from './VideoForm.jsx';
import VideoTable from './VideoTable.jsx';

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
    status: 'ONGOING',
    sendAs: 'DOCUMENT',
    postTargets: { bot: false, free: true, vip: true, backup: true },
  });
  const [submitting, setSubmitting] = useState(false);
  const [busyVideoId, setBusyVideoId] = useState(null);
  const [confirmModal, setConfirmModal] = useState(null); // { type: 'restore' | 'delete', video }
  const [notice, setNotice] = useState(null);
  const [modalNotice, setModalNotice] = useState(null);
  const [imageMode, setImageMode] = useState('url');

  const liveModalVideo =
    isEdit && modalState.video
      ? thumbnails.find((t) => t.id === modalState.video.id) || modalState.video
      : modalState.video;
  const liveModalState = { ...modalState, video: liveModalVideo };

  useEffect(() => {
    if (!modalState.open) return;
    setModalNotice(null);

    if (isEdit && modalState.video) {
      const existingThumb = modalState.video.videoThumbnail || '';
      setImageMode(existingThumb.startsWith('data:image/') ? 'upload' : 'url');
      setForm({
        videoTitle: modalState.video.videoTitle || '',
        videoThumbnail: existingThumb,
        description: modalState.video.description || '',
        status: modalState.video.status || 'ONGOING',
        sendAs: modalState.video.sendAs || 'DOCUMENT',
        postTargets: { bot: false, free: false, vip: false, backup: false },
      });
    } else {
      setImageMode('url');
      setForm({
        videoTitle: '',
        videoThumbnail: '',
        description: '',
        status: 'ONGOING',
        sendAs: 'DOCUMENT',
        postTargets: { bot: false, free: true, vip: true, backup: true },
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
      } else {
        const data = await parseSafeJson(res);
        setModalNotice({ type: 'error', text: formatApiError(res, data) });
      }
    } catch {
      setModalNotice({ type: 'error', text: 'មិនអាចលុប EP បានទេ' });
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
    if (file.size > 10 * 1024 * 1024) {
      setNotice({ type: 'error', text: 'ទំហំរូបភាពត្រូវតែតូចជាង 10MB' });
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
      setModalNotice({ type: 'error', text: validation.error });
      return;
    }

    try {
      setSubmitting(true);
      setModalNotice(null);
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
        const targetSummary = !isEdit ? ` (Channels: ${postedChannelsCount})` : '';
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
        setModalNotice({ type: 'error', text: formatApiError(res, data) });
      }
    } catch (err) {
      setModalNotice({ type: 'error', text: err.message });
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

      <VideoTable
        thumbnails={thumbnails}
        pagination={pagination}
        searchInput={searchInput}
        onSearchChange={onSearchChange}
        onPageChange={onPageChange}
        initialLoading={initialLoading}
        busyVideoId={busyVideoId}
        onOpenAddModal={() => {
          setNotice(null);
          onOpenAddModal();
        }}
        onOpenEditModal={onOpenEditModal}
        onConfirmAction={(type, video) => setConfirmModal({ type, video })}
      />

      <VideoForm
        modalState={liveModalState}
        isEdit={isEdit}
        form={form}
        setForm={setForm}
        imageMode={imageMode}
        setImageMode={setImageMode}
        onFileChange={handleFileChange}
        onDeleteEpisode={handleDeleteEpisode}
        onSubmit={handleSubmit}
        onClose={() => {
          setModalNotice(null);
          onCloseModal();
        }}
        submitting={submitting}
        notice={modalNotice}
      />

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
