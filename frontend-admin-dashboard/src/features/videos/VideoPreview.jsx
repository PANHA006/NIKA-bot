export default function VideoPreview({
  imageMode,
  onImageModeChange,
  videoThumbnail,
  onThumbnailChange,
  onFileChange,
}) {
  return (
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
            onClick={() => onImageModeChange('url')}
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
            onClick={() => onImageModeChange('upload')}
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
          value={videoThumbnail.startsWith('data:image/') ? '' : videoThumbnail}
          onChange={(e) => onThumbnailChange(e.target.value)}
          style={{ width: '100%', padding: '9px 11px', borderRadius: '8px', border: '1px solid var(--border-divider)', fontSize: '13px', backgroundColor: '#fff' }}
        />
      ) : (
        <input
          id="thumb-file"
          type="file"
          accept="image/*"
          onChange={onFileChange}
          style={{ width: '100%', padding: '9px 10px', borderRadius: '8px', border: '1px dashed var(--border-divider)', fontSize: '12px', backgroundColor: '#fff' }}
        />
      )}

      {videoThumbnail ? (
        <div style={{ marginTop: '12px' }}>
          <img
            src={videoThumbnail}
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
  );
}
