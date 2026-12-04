import VideoPreview from './VideoPreview.jsx';

export default function VideoForm({
  modalState,
  isEdit,
  form,
  setForm,
  imageMode,
  setImageMode,
  onFileChange,
  onDeleteEpisode,
  onSubmit,
  onClose,
  submitting,
  notice,
}) {
  if (!modalState.open) return null;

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
            onClick={onClose}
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
          onSubmit={onSubmit}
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
            <VideoPreview
              imageMode={imageMode}
              onImageModeChange={setImageMode}
              videoThumbnail={form.videoThumbnail}
              onThumbnailChange={(val) => setForm({ ...form, videoThumbnail: val })}
              onFileChange={onFileChange}
            />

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

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '8px' }}>
                  ស្ថានភាពវីដេអូ (Status)
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {[
                    { value: 'ONGOING', label: '⏳ Ongoing (កំពុងបន្ត)' },
                    { value: 'COMPLETE', label: '✅ Complete (ចប់ហើយ)' },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className="mat-btn"
                      onClick={() => setForm((prev) => ({ ...prev, status: opt.value }))}
                      style={{
                        flex: 1,
                        justifyContent: 'center',
                        padding: '8px 12px',
                        fontSize: '13px',
                        backgroundColor: (form.status || 'ONGOING') === opt.value ? 'var(--primary-light)' : '#fff',
                        color: (form.status || 'ONGOING') === opt.value ? 'var(--primary)' : 'var(--text-secondary)',
                        border:
                          (form.status || 'ONGOING') === opt.value
                            ? '1px solid var(--primary)'
                            : '1px solid var(--border-divider)',
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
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
                          onClick={() => onDeleteEpisode(modalState.video.id, ep)}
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
              onClick={onClose}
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
  );
}
