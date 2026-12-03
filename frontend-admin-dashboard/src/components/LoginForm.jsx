import { useState } from 'react';
import { parseSafeJson } from '../api.js';

export default function LoginForm({ onLoginSuccess }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('សូមបញ្ចូលឈ្មោះគណនី និងពាក្យសម្ងាត់');
      return;
    }

    try {
      setSubmitting(true);
      setError('');

      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = await parseSafeJson(res);

      if (!data) {
        setError(`មិនអាចភ្ជាប់ទៅកាន់ Backend Server បានទេ (HTTP ${res.status})`);
        return;
      }

      if (!res.ok || !data.success) {
        setError(data.error || 'ការចូលប្រើប្រាស់បរាជ័យ');
        return;
      }

      // Token ត្រូវរក្សាទុកក្នុង httpOnly cookie ដោយ server — JS មិនឃើញវាទេ
      onLoginSuccess(data.user);
    } catch (err) {
      setError(err.message || 'មិនអាចភ្ជាប់ទៅកាន់ Server បានទេ');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'var(--bg-app)',
        padding: '24px',
      }}
    >
      <div
        className="mat-card"
        style={{
          width: '100%',
          maxWidth: '420px',
          padding: '32px',
          boxShadow: 'var(--elevation-3)',
        }}
      >
        <div style={{ textAlign: 'center', marginBottom: '24px' }}>
          <div style={{ fontSize: '40px', marginBottom: '8px' }}>🔐</div>
          <h1 style={{ fontSize: '22px', fontWeight: 800, color: 'var(--text-primary)' }}>
            NIKA Admin Dashboard
          </h1>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            សូមចូលគណនី Admin ដើម្បីគ្រប់គ្រងប្រព័ន្ធ
          </p>
        </div>

        {error && (
          <div
            role="alert"
            style={{
              padding: '12px 14px',
              borderRadius: '8px',
              marginBottom: '16px',
              backgroundColor: '#ffebee',
              color: '#c62828',
              fontSize: '13px',
              fontWeight: 600,
            }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: '16px' }}>
            <label
              htmlFor="admin-username"
              style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}
            >
              ឈ្មោះគណនី (Username)
            </label>
            <input
              id="admin-username"
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-divider)',
                fontSize: '14px',
              }}
            />
          </div>

          <div style={{ marginBottom: '22px' }}>
            <label
              htmlFor="admin-password"
              style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}
            >
              ពាក្យសម្ងាត់ (Password)
            </label>
            <input
              id="admin-password"
              type="password"
              autoComplete="current-password"
              required
              placeholder="បញ្ចូលពាក្យសម្ងាត់..."
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-divider)',
                fontSize: '14px',
              }}
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="mat-btn mat-btn-primary"
            style={{ width: '100%', justifyContent: 'center', padding: '12px', fontSize: '15px' }}
          >
            <span>{submitting ? 'កំពុងផ្ទៀងផ្ទាត់...' : 'ចូលប្រើប្រាស់ (Login)'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
