import React from 'react';

export default function PaginationBar({ pagination, onPageChange }) {
  if (!pagination || pagination.totalPages <= 1) {
    return null;
  }

  const { page, totalPages, total } = pagination;

  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '14px 20px',
        borderTop: '1px solid var(--border-subtle)',
        fontSize: '13px',
        color: 'var(--text-secondary)',
      }}
    >
      <span>សរុប {total} ធាតុ</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <button
          type="button"
          className="mat-btn"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          style={{
            padding: '6px 12px',
            border: '1px solid var(--border-divider)',
            opacity: page <= 1 ? 0.5 : 1,
          }}
        >
          ← មុន
        </button>
        <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
          ទំព័រ {page} / {totalPages}
        </span>
        <button
          type="button"
          className="mat-btn"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          style={{
            padding: '6px 12px',
            border: '1px solid var(--border-divider)',
            opacity: page >= totalPages ? 0.5 : 1,
          }}
        >
          បន្ទាប់ →
        </button>
      </div>
    </div>
  );
}
