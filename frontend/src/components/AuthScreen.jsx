import { useState } from 'react';
import { CalendarClock, Home, ListChecks, Package, ShieldCheck } from 'lucide-react';
import { api, setStoredToken } from '../api';

export default function AuthScreen({ initialized, onAuthenticated }) {
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [seedStarter, setSeedStarter] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      let result;
      if (initialized) {
        result = await api.login({ username, password });
      } else {
        result = await api.setup({
          username,
          display_name: displayName || username,
          password,
          seed_starter_data: seedStarter,
        });
      }
      setStoredToken(result.token);
      onAuthenticated(result.user);
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-shell">
      <section className="auth-hero">
        <div className="auth-brand">
          <div className="brand-mark">
            <Home size={20} />
          </div>
          <span className="brand-wordmark">Hearth</span>
        </div>

        <div className="auth-hero-copy">
          <h1>Calm, organized household management — hosted right on your NAS.</h1>
          <p>
            Track groceries, baby essentials, toiletries, and pantry staples in one shared place.
            Low stock automatically builds your shopping plan so nothing runs out unexpectedly.
          </p>

          <div className="auth-pillars">
            <div className="auth-pillar">
              <Package size={17} />
              <span>Real-time household inventory by room &amp; category</span>
            </div>
            <div className="auth-pillar">
              <ListChecks size={17} />
              <span>Auto-generated shopping lists grouped by store</span>
            </div>
            <div className="auth-pillar">
              <CalendarClock size={17} />
              <span>Expiration date tracking for groceries &amp; baby items</span>
            </div>
            <div className="auth-pillar">
              <ShieldCheck size={17} />
              <span>Individual household accounts with full SQLite ownership</span>
            </div>
          </div>
        </div>

        <div className="auth-footer-note">
          Self-hosted · SQLite persistence · Designed for UGREEN NAS Docker
        </div>
      </section>

      <main className="auth-panel">
        <div className="auth-card">
          <div>
            <h2>{initialized ? 'Welcome home' : 'Set up your household'}</h2>
            <p className="auth-card-subtitle">
              {initialized
                ? 'Sign in with your household member account.'
                : 'Create the first household admin account. You can add more family members anytime in Settings.'}
            </p>
          </div>

          {error && <div className="alert-banner error">{error}</div>}

          <form className="auth-form" onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="auth-username">Username</label>
              <input
                id="auth-username"
                className="input"
                type="text"
                autoComplete="username"
                placeholder="e.g. alex"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>

            {!initialized && (
              <div className="field">
                <label htmlFor="auth-display-name">Display name</label>
                <input
                  id="auth-display-name"
                  className="input"
                  type="text"
                  placeholder="e.g. Alex"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                />
              </div>
            )}

            <div className="field">
              <label htmlFor="auth-password">Password</label>
              <input
                id="auth-password"
                className="input"
                type="password"
                autoComplete={initialized ? 'current-password' : 'new-password'}
                placeholder={initialized ? 'Enter your password' : 'At least 6 characters'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={initialized ? 1 : 6}
                required
              />
            </div>

            {!initialized && (
              <label className="checkbox-row">
                <input
                  id="auth-seed-starter"
                  type="checkbox"
                  checked={seedStarter}
                  onChange={(e) => setSeedStarter(e.target.checked)}
                />
                <span>
                  Include starter household items (groceries, baby items, toiletries) so we can try out restock &amp; expiry tracking right away
                </span>
              </label>
            )}

            <button
              id="auth-submit-btn"
              className="btn btn-primary"
              type="submit"
              disabled={submitting}
              style={{ marginTop: 4, width: '100%' }}
            >
              {submitting
                ? 'Please wait...'
                : initialized
                ? 'Sign in to Hearth'
                : 'Create Household Account'}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
