import { useRef, useState } from 'react';
import {
  Database,
  Download,
  MapPin,
  Plus,
  Store,
  Tag,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api';
import { AVATAR_COLORS, getInitials } from '../utils';

export default function SettingsView({
  user,
  members,
  meta,
  onRefreshAll,
  onUserUpdated,
  onToast,
}) {
  const [catName, setCatName] = useState('');
  const [catColor, setCatColor] = useState(AVATAR_COLORS[0]);
  const [locName, setLocName] = useState('');
  const [storeName, setStoreName] = useState('');

  // Member creation (admin only)
  const [memberForm, setMemberForm] = useState({
    username: '',
    display_name: '',
    password: '',
    role: 'member',
    avatar_color: AVATAR_COLORS[1],
  });

  // Own profile edit
  const [profileName, setProfileName] = useState(user.display_name);
  const [profileColor, setProfileColor] = useState(user.avatar_color || AVATAR_COLORS[0]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [error, setError] = useState('');
  const [mobileSection, setMobileSection] = useState('household');
  const fileInputRef = useRef(null);

  async function runAction(fn, successMsg) {
    setError('');
    try {
      await fn();
      await onRefreshAll();
      if (successMsg) onToast(successMsg);
    } catch (err) {
      setError(err.message || 'Action failed');
    }
  }

  async function handleAddCategory(e) {
    e.preventDefault();
    if (!catName.trim()) return;
    await runAction(async () => {
      await api.createCategory({ name: catName.trim(), color: catColor, icon: 'package' });
      setCatName('');
    }, 'Category added');
  }

  async function handleAddLocation(e) {
    e.preventDefault();
    if (!locName.trim()) return;
    await runAction(async () => {
      await api.createLocation(locName.trim());
      setLocName('');
    }, 'Storage location added');
  }

  async function handleAddStore(e) {
    e.preventDefault();
    if (!storeName.trim()) return;
    await runAction(async () => {
      await api.createStore(storeName.trim());
      setStoreName('');
    }, 'Preferred store added');
  }

  async function handleAddMember(e) {
    e.preventDefault();
    await runAction(async () => {
      await api.createMember(memberForm);
      setMemberForm({
        username: '',
        display_name: '',
        password: '',
        role: 'member',
        avatar_color: AVATAR_COLORS[2],
      });
    }, 'Household member added');
  }

  async function handleSaveProfile(e) {
    e.preventDefault();
    setError('');
    try {
      const payload = { display_name: profileName.trim(), avatar_color: profileColor };
      if (newPassword) {
        payload.current_password = currentPassword;
        payload.new_password = newPassword;
      }
      const updated = await api.updateMe(payload);
      onUserUpdated(updated);
      setCurrentPassword('');
      setNewPassword('');
      await onRefreshAll();
      onToast('Profile updated');
    } catch (err) {
      setError(err.message || 'Could not update profile');
    }
  }

  async function handleImportFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await api.importBackupJson(parsed);
      await onRefreshAll();
      onToast(`Imported ${res.imported_items} items from backup`);
    } catch (err) {
      setError(err.message || 'Invalid JSON backup file');
    } finally {
      e.target.value = '';
    }
  }

  return (
    <>
      <div className="page-header">
        <div className="page-header-copy">
          <h1 className="page-title">Household Settings</h1>
          <p className="page-subtitle">
            Manage family accounts, custom categories, storage rooms, stores, and NAS backups.
          </p>
        </div>
      </div>

      <div className="segmented-control mobile-only" role="tablist" aria-label="Settings sections">
        <button
          id="seg-settings-household"
          type="button"
          role="tab"
          aria-selected={mobileSection === 'household'}
          className={`segmented-btn ${mobileSection === 'household' ? 'active' : ''}`}
          onClick={() => setMobileSection('household')}
        >
          Household
        </button>
        <button
          id="seg-settings-organize"
          type="button"
          role="tab"
          aria-selected={mobileSection === 'organize'}
          className={`segmented-btn ${mobileSection === 'organize' ? 'active' : ''}`}
          onClick={() => setMobileSection('organize')}
        >
          Organize
        </button>
        <button
          id="seg-settings-backup"
          type="button"
          role="tab"
          aria-selected={mobileSection === 'backup'}
          className={`segmented-btn ${mobileSection === 'backup' ? 'active' : ''}`}
          onClick={() => setMobileSection('backup')}
        >
          Backup
        </button>
      </div>

      {error && <div className="alert-banner error">{error}</div>}

      <div className="settings-grid">
        {/* Household Members */}
        <section className={`surface-card ${mobileSection !== 'household' ? 'mobile-panel-hidden' : ''}`}>
          <div className="section-header">
            <h2>
              <Users size={18} color="var(--accent)" />
              Household Members
            </h2>
            <span className="meta-tag tabular">{members.length} accounts</span>
          </div>
          <div className="settings-card-body">
            <div>
              {members.map((m) => (
                <div key={m.id} className="member-row">
                  <div className="user-chip">
                    <span className="avatar" style={{ background: m.avatar_color || '#2D6A54' }}>
                      {getInitials(m.display_name)}
                    </span>
                    <div className="user-meta">
                      <span className="user-name">
                        {m.display_name}{' '}
                        {m.id === user.id && <span className="meta-tag">You</span>}
                      </span>
                      <span className="user-role">
                        @{m.username} · {m.role}
                      </span>
                    </div>
                  </div>
                  {user.role === 'admin' && m.id !== user.id && (
                    <button
                      type="button"
                      className="btn btn-danger-ghost btn-icon"
                      onClick={() => runAction(() => api.deleteMember(m.id), `Removed ${m.display_name}`)}
                      title="Remove member"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {user.role === 'admin' && (
              <form
                onSubmit={handleAddMember}
                style={{
                  paddingTop: 14,
                  borderTop: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <strong style={{ fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <UserPlus size={15} /> Add household member
                </strong>
                <div className="field-row">
                  <input
                    className="input"
                    placeholder="Username (e.g. sam)"
                    value={memberForm.username}
                    onChange={(e) => setMemberForm((p) => ({ ...p, username: e.target.value }))}
                    required
                  />
                  <input
                    className="input"
                    placeholder="Display name (e.g. Sam)"
                    value={memberForm.display_name}
                    onChange={(e) => setMemberForm((p) => ({ ...p, display_name: e.target.value }))}
                    required
                  />
                </div>
                <div className="field-row">
                  <input
                    className="input"
                    type="password"
                    minLength={6}
                    placeholder="Password (min 6 chars)"
                    value={memberForm.password}
                    onChange={(e) => setMemberForm((p) => ({ ...p, password: e.target.value }))}
                    required
                  />
                  <select
                    className="select"
                    value={memberForm.role}
                    onChange={(e) => setMemberForm((p) => ({ ...p, role: e.target.value }))}
                  >
                    <option value="member">Member</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <div className="color-swatches">
                    {AVATAR_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={`swatch ${memberForm.avatar_color === c ? 'active' : ''}`}
                        style={{ background: c }}
                        onClick={() => setMemberForm((p) => ({ ...p, avatar_color: c }))}
                        aria-label={`Color ${c}`}
                      />
                    ))}
                  </div>
                  <button type="submit" className="btn btn-primary btn-sm">
                    <Plus size={14} /> Add Member
                  </button>
                </div>
              </form>
            )}
          </div>
        </section>

        {/* Your Profile & Backup */}
        <div className={`settings-col-stack ${mobileSection === 'organize' ? 'mobile-panel-hidden' : ''}`}>
          <section className={`surface-card ${mobileSection !== 'household' ? 'mobile-panel-hidden' : ''}`}>
            <div className="section-header">
              <h2>Your Profile</h2>
            </div>
            <form className="settings-card-body" onSubmit={handleSaveProfile}>
              <div className="field">
                <label htmlFor="profile-name">Display name</label>
                <input
                  id="profile-name"
                  className="input"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>Avatar color</label>
                <div className="color-swatches">
                  {AVATAR_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`swatch ${profileColor === c ? 'active' : ''}`}
                      style={{ background: c }}
                      onClick={() => setProfileColor(c)}
                    />
                  ))}
                </div>
              </div>
              <div className="field-row">
                <input
                  className="input"
                  type="password"
                  placeholder="Current password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
                <input
                  className="input"
                  type="password"
                  placeholder="New password (6+ chars)"
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <div>
                <button type="submit" className="btn btn-secondary btn-sm">
                  Save Profile
                </button>
              </div>
            </form>
          </section>

          <section className={`surface-card ${mobileSection !== 'backup' ? 'mobile-panel-hidden' : ''}`}>
            <div className="section-header">
              <h2>
                <Database size={18} color="var(--accent)" />
                Backups &amp; Export
              </h2>
            </div>
            <div className="settings-card-body">
              <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                Your SQLite database lives directly on your mounted UGREEN NAS folder (<code>/data/hearth.db</code>). You can also export anytime below.
              </p>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button
                  id="export-csv-btn"
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => api.downloadBackup('csv').then(() => onToast('Downloaded CSV export'))}
                >
                  <Download size={15} /> Export CSV
                </button>
                <button
                  id="export-json-btn"
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => api.downloadBackup('json').then(() => onToast('Downloaded JSON backup'))}
                >
                  <Download size={15} /> Export JSON Backup
                </button>
                {user.role === 'admin' && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="application/json"
                      style={{ display: 'none' }}
                      onChange={handleImportFile}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload size={15} /> Import JSON
                    </button>
                  </>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Categories */}
        <section className={`surface-card ${mobileSection !== 'organize' ? 'mobile-panel-hidden' : ''}`}>
          <div className="section-header">
            <h2>
              <Tag size={17} color="var(--accent)" />
              Categories
            </h2>
          </div>
          <div className="settings-card-body">
            <div className="tag-list">
              {meta.categories.map((c) => (
                <span key={c.id} className="taxonomy-chip">
                  <span className="cat-dot" style={{ background: c.color }} />
                  {c.name}
                  <button
                    type="button"
                    onClick={() => runAction(() => api.deleteCategory(c.id), `Removed ${c.name}`)}
                    title={`Delete ${c.name}`}
                  >
                    <X size={13} />
                  </button>
                </span>
              ))}
            </div>
            <form className="inline-add-form" onSubmit={handleAddCategory}>
              <input
                className="input"
                placeholder="New category (e.g. Snacks, Frozen)"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
              />
              <input
                type="color"
                value={catColor}
                onChange={(e) => setCatColor(e.target.value)}
                style={{ width: 42, height: 38, border: '1px solid var(--border-subtle)', borderRadius: 8, padding: 2, background: '#fff' }}
                aria-label="Category color"
              />
              <button type="submit" className="btn btn-primary btn-sm">
                <Plus size={14} /> Add
              </button>
            </form>
          </div>
        </section>

        {/* Storage Locations & Stores */}
        <section className={`surface-card ${mobileSection !== 'organize' ? 'mobile-panel-hidden' : ''}`}>
          <div className="section-header">
            <h2>
              <MapPin size={17} color="var(--accent)" />
              Locations &amp; Stores
            </h2>
          </div>
          <div className="settings-card-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <strong style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>Storage Locations</strong>
              <div className="tag-list">
                {meta.locations.map((l) => (
                  <span key={l.id} className="taxonomy-chip">
                    {l.name}
                    <button
                      type="button"
                      onClick={() => runAction(() => api.deleteLocation(l.id), `Removed ${l.name}`)}
                      title={`Delete ${l.name}`}
                    >
                      <X size={13} />
                    </button>
                  </span>
                ))}
              </div>
              <form className="inline-add-form" onSubmit={handleAddLocation}>
                <input
                  className="input"
                  placeholder="New room or shelf (e.g. Garage)"
                  value={locName}
                  onChange={(e) => setLocName(e.target.value)}
                />
                <button type="submit" className="btn btn-secondary btn-sm">
                  <Plus size={14} /> Add
                </button>
              </form>
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                paddingTop: 14,
                borderTop: '1px solid var(--border-subtle)',
              }}
            >
              <strong style={{ fontSize: 13, color: 'var(--ink-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Store size={14} /> Preferred Stores
              </strong>
              <div className="tag-list">
                {meta.stores.map((s) => (
                  <span key={s.id} className="taxonomy-chip">
                    {s.name}
                    <button
                      type="button"
                      onClick={() => runAction(() => api.deleteStore(s.id), `Removed ${s.name}`)}
                      title={`Delete ${s.name}`}
                    >
                      <X size={13} />
                    </button>
                  </span>
                ))}
              </div>
              <form className="inline-add-form" onSubmit={handleAddStore}>
                <input
                  className="input"
                  placeholder="New store (e.g. Trader Joe's)"
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                />
                <button type="submit" className="btn btn-secondary btn-sm">
                  <Plus size={14} /> Add
                </button>
              </form>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
