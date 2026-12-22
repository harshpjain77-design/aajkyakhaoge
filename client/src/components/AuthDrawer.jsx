import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';

export default function AuthDrawer() {
  const { authModal, openAuth, closeAuth, loginSuccess } = useApp();
  const isLogin = authModal.mode === 'login';

  const [form, setForm] = useState({
    name: '',
    email: '',
    mobile: '',
    identifier: '',
    password: '',
  });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setError('');
  }, [authModal.open, authModal.mode]);

  if (!authModal.open) return null;

  const update = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const fillDemo = () => {
    setForm((f) => ({
      ...f,
      identifier: 'demo@aajkyakhaoge.in',
      password: 'Demo@1234',
    }));
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (isLogin) {
        const data = await apiFetch('/api/auth/login', {
          method: 'POST',
          body: { identifier: form.identifier, password: form.password },
        });
        await loginSuccess(data.token, data.user);
      } else {
        const data = await apiFetch('/api/auth/register', {
          method: 'POST',
          body: {
            name: form.name,
            email: form.email,
            mobile: form.mobile,
            password: form.password,
          },
        });
        await loginSuccess(data.token, data.user);
      }
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="backdrop" onClick={closeAuth}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="drawer-header">
          <div>
            <h2 style={{ margin: 0, fontSize: 28, fontWeight: 800 }}>
              {isLogin ? 'Login' : 'Sign up'}
            </h2>
            <p style={{ margin: '6px 0 0', fontSize: 14, color: 'var(--text-secondary)' }}>
              or{' '}
              <button
                type="button"
                onClick={() => openAuth(isLogin ? 'signup' : 'login')}
                style={{
                  border: 'none',
                  background: 'transparent',
                  padding: 0,
                  color: 'var(--brand)',
                  fontWeight: 700,
                }}
              >
                {isLogin ? 'create an account' : 'login to your account'}
              </button>
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={closeAuth} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {error && <div className="error-banner">{error}</div>}

        <form onSubmit={handleSubmit}>
          {isLogin ? (
            <>
              <div className="field">
                <label htmlFor="auth-id">Email or 10-digit Mobile Number</label>
                <input
                  id="auth-id"
                  type="text"
                  required
                  placeholder="demo@aajkyakhaoge.in or 9999999999"
                  value={form.identifier}
                  onChange={update('identifier')}
                />
              </div>
              <div className="field">
                <label htmlFor="auth-pw">Password</label>
                <input
                  id="auth-pw"
                  type="password"
                  required
                  placeholder="Enter your password"
                  value={form.password}
                  onChange={update('password')}
                />
              </div>
            </>
          ) : (
            <>
              <div className="field">
                <label htmlFor="reg-name">Full Name</label>
                <input
                  id="reg-name"
                  type="text"
                  required
                  placeholder="Enter your name"
                  value={form.name}
                  onChange={update('name')}
                />
              </div>
              <div className="field">
                <label htmlFor="reg-email">Email Address</label>
                <input
                  id="reg-email"
                  type="email"
                  required
                  placeholder="you@example.com"
                  value={form.email}
                  onChange={update('email')}
                />
              </div>
              <div className="field">
                <label htmlFor="reg-mobile">10-digit Mobile Number</label>
                <input
                  id="reg-mobile"
                  type="tel"
                  required
                  maxLength={10}
                  placeholder="9876543210"
                  value={form.mobile}
                  onChange={update('mobile')}
                />
              </div>
              <div className="field">
                <label htmlFor="reg-pw">Password (min 6 characters)</label>
                <input
                  id="reg-pw"
                  type="password"
                  required
                  minLength={6}
                  placeholder="Create a strong password"
                  value={form.password}
                  onChange={update('password')}
                />
              </div>
            </>
          )}

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: '100%', padding: '13px 18px', marginTop: 8 }}
            disabled={submitting}
          >
            {submitting ? 'Please wait...' : isLogin ? 'LOGIN' : 'CREATE ACCOUNT'}
          </button>
        </form>

        {isLogin && (
          <div className="demo-note" style={{ marginTop: 18 }}>
            <strong>Try the seeded demo account:</strong>
            <br />
            Email: <code>demo@aajkyakhaoge.in</code> · Password: <code>Demo@1234</code>
            <br />
            <button
              type="button"
              className="btn btn-outline"
              style={{ marginTop: 10, padding: '6px 12px', fontSize: 12 }}
              onClick={fillDemo}
            >
              Autofill Demo Credentials
            </button>
          </div>
        )}

        <p style={{ marginTop: 18, fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>
          Passwords are salted and hashed with bcrypt on the server. Sessions use signed JWT tokens.
        </p>
      </aside>
    </div>
  );
}
