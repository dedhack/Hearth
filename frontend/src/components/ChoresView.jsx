import { useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Plus,
  Repeat,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  CHORE_CATEGORIES,
  CHORE_FREQUENCY_PRESETS,
  formatChoreDueLabel,
  formatRecurrence,
  formatRelativeTime,
  getInitials,
  getTodayIsoDate,
} from '../utils';

const CATEGORY_COLORS = {
  Cleaning: '#2D6A54',
  'Baby Care': '#B66A43',
  Maintenance: '#3B6E8C',
  Laundry: '#6B5B8C',
  Kitchen: '#8A5E4B',
  Outdoors: '#5A7A42',
  Other: '#7A7F7C',
};

const PRESET_DAY_VALUES = new Set(['1', '7', '14', '30', '90']);

function getInitialChoreForm(chore) {
  if (!chore) {
    return {
      title: '',
      category: 'Cleaning',
      assigned_to: '',
      frequency_preset: '7',
      custom_days: '3',
      due_date: getTodayIsoDate(),
      notes: '',
    };
  }

  let frequency_preset = 'none';
  let custom_days = '3';
  if (chore.frequency_days && Number(chore.frequency_days) > 0) {
    const str = String(chore.frequency_days);
    if (PRESET_DAY_VALUES.has(str)) {
      frequency_preset = str;
    } else {
      frequency_preset = 'custom';
      custom_days = str;
    }
  }

  return {
    title: chore.title || '',
    category: chore.category || 'Cleaning',
    assigned_to: chore.assigned_to != null ? String(chore.assigned_to) : '',
    frequency_preset,
    custom_days,
    due_date: chore.due_date || '',
    notes: chore.notes || '',
  };
}

function ChoreModal({ chore, members, onClose, onSave, onDelete }) {
  const isEdit = Boolean(chore);
  const [form, setForm] = useState(() => getInitialChoreForm(chore));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function updateField(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.title.trim()) return;
    setError('');
    setSaving(true);
    try {
      let frequency_days = null;
      if (form.frequency_preset === 'custom') {
        const parsed = parseInt(form.custom_days, 10);
        if (!parsed || parsed < 1) {
          setError('Custom recurrence must be at least 1 day.');
          setSaving(false);
          return;
        }
        frequency_days = parsed;
      } else if (form.frequency_preset !== 'none') {
        frequency_days = parseInt(form.frequency_preset, 10);
      }

      const payload = {
        title: form.title.trim(),
        category: form.category || 'Cleaning',
        assigned_to: form.assigned_to === '' ? null : Number(form.assigned_to),
        frequency_days,
        due_date: form.due_date || null,
        ...(isEdit ? { clear_due_date: !form.due_date } : {}),
        notes: form.notes.trim(),
      };
      await onSave(payload, chore?.id);
    } catch (err) {
      setError(err.message || 'Could not save chore');
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="chore-modal-title">
        <div className="modal-header">
          <h2 id="chore-modal-title">{isEdit ? 'Edit chore' : 'Add household chore'}</h2>
          <button className="btn btn-ghost btn-icon" type="button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {error && <div className="alert-banner error">{error}</div>}

            <div className="field">
              <label htmlFor="chore-title">Task title</label>
              <input
                id="chore-title"
                className="input"
                type="text"
                placeholder="e.g. Sanitize baby bottles, Replace fridge water filter"
                value={form.title}
                onChange={(e) => updateField('title', e.target.value)}
                required
                autoFocus
              />
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="chore-category">Category</label>
                <select
                  id="chore-category"
                  className="select"
                  value={form.category}
                  onChange={(e) => updateField('category', e.target.value)}
                >
                  {CHORE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                  {!CHORE_CATEGORIES.includes(form.category) && (
                    <option value={form.category}>{form.category}</option>
                  )}
                </select>
              </div>

              <div className="field">
                <label htmlFor="chore-assigned">Assigned member</label>
                <select
                  id="chore-assigned"
                  className="select"
                  value={form.assigned_to}
                  onChange={(e) => updateField('assigned_to', e.target.value)}
                >
                  <option value="">Unassigned (anyone)</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>{m.display_name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className={form.frequency_preset === 'custom' ? 'field-row-3' : 'field-row'}>
              <div className="field">
                <label htmlFor="chore-frequency">Recurrence</label>
                <select
                  id="chore-frequency"
                  className="select"
                  value={form.frequency_preset}
                  onChange={(e) => updateField('frequency_preset', e.target.value)}
                >
                  {CHORE_FREQUENCY_PRESETS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>

              {form.frequency_preset === 'custom' && (
                <div className="field">
                  <label htmlFor="chore-custom-days">Every (days)</label>
                  <input
                    id="chore-custom-days"
                    className="input tabular"
                    type="number"
                    min="1"
                    step="1"
                    value={form.custom_days}
                    onChange={(e) => updateField('custom_days', e.target.value)}
                    required
                  />
                </div>
              )}

              <div className="field">
                <label htmlFor="chore-due-date">Next due date</label>
                <input
                  id="chore-due-date"
                  className="input tabular"
                  type="date"
                  value={form.due_date}
                  onChange={(e) => updateField('due_date', e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="chore-notes">Notes (optional)</label>
              <textarea
                id="chore-notes"
                className="textarea"
                placeholder="Filter model number, special detergent, or helpful reminder..."
                value={form.notes}
                onChange={(e) => updateField('notes', e.target.value)}
              />
            </div>
          </div>

          <div className="modal-footer">
            <div>
              {isEdit && (
                <button
                  type="button"
                  className="btn btn-danger-ghost btn-sm"
                  onClick={() => onDelete(chore)}
                >
                  <Trash2 size={15} />
                  Delete chore
                </button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Cancel
              </button>
              <button id="chore-save-btn" type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving...' : isEdit ? 'Save changes' : 'Add chore'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

const FILTER_OPTIONS = [
  { id: '', label: 'All' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'today', label: 'Due Today' },
  { id: 'upcoming', label: 'Upcoming' },
];

export default function ChoresView({
  chores,
  choresSummary,
  members,
  choreFilters,
  onFilterChange,
  onCreateChore,
  onUpdateChore,
  onDeleteChore,
  onCompleteChore,
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingChore, setEditingChore] = useState(null);
  const [completingId, setCompletingId] = useState(null);

  const overdueCount = choresSummary?.overdue ?? 0;
  const dueTodayCount = choresSummary?.due_today ?? 0;
  const upcomingCount = choresSummary?.upcoming ?? 0;
  const totalCount = choresSummary?.total ?? chores.length;

  async function handleSaveChore(payload, choreId) {
    if (choreId) {
      await onUpdateChore(choreId, payload);
    } else {
      await onCreateChore(payload);
    }
    setModalOpen(false);
    setEditingChore(null);
  }

  async function handleDeleteChore(chore) {
    await onDeleteChore(chore);
    setModalOpen(false);
    setEditingChore(null);
  }

  async function handleMarkDone(chore) {
    setCompletingId(chore.id);
    try {
      await onCompleteChore(chore);
    } finally {
      setCompletingId(null);
    }
  }

  function dueBadgeClass(dueStatus) {
    if (dueStatus === 'overdue') return 'expired';
    if (dueStatus === 'today' || dueStatus === 'soon') return 'soon';
    return 'ok';
  }

  return (
    <>
      <div className="page-header">
        <div className="page-header-copy">
          <h1 className="page-title">Chores &amp; Maintenance</h1>
          <p className="page-subtitle">
            Stay on top of recurring routines, baby care, and home maintenance. Marking a recurring task done automatically rolls the next due date forward.
          </p>
        </div>
        <div className="header-actions">
          <button
            id="add-chore-btn"
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setEditingChore(null);
              setModalOpen(true);
            }}
          >
            <Plus size={16} />
            Add Chore
          </button>
        </div>
      </div>

      <section className="metric-strip" aria-label="Chores summary">
        <button
          type="button"
          className={`metric-tile ${!choreFilters.status_filter ? 'selected' : ''}`}
          onClick={() => onFilterChange({ status_filter: '' })}
        >
          <span className="metric-label">Total Chores</span>
          <span className="metric-value">{totalCount}</span>
          <span className="metric-hint">Active home tasks</span>
        </button>

        <button
          type="button"
          className={`metric-tile ${choreFilters.status_filter === 'overdue' ? 'selected' : ''}`}
          onClick={() =>
            onFilterChange({ status_filter: choreFilters.status_filter === 'overdue' ? '' : 'overdue' })
          }
        >
          <span className="metric-label">Overdue</span>
          <span className={`metric-value ${overdueCount > 0 ? 'danger' : ''}`}>{overdueCount}</span>
          <span className="metric-hint">Needs attention</span>
        </button>

        <button
          type="button"
          className={`metric-tile ${choreFilters.status_filter === 'today' ? 'selected' : ''}`}
          onClick={() =>
            onFilterChange({ status_filter: choreFilters.status_filter === 'today' ? '' : 'today' })
          }
        >
          <span className="metric-label">Due Today</span>
          <span className={`metric-value ${dueTodayCount > 0 ? 'warn' : ''}`}>{dueTodayCount}</span>
          <span className="metric-hint">Scheduled for today</span>
        </button>

        <button
          type="button"
          className={`metric-tile ${choreFilters.status_filter === 'upcoming' ? 'selected' : ''}`}
          onClick={() =>
            onFilterChange({ status_filter: choreFilters.status_filter === 'upcoming' ? '' : 'upcoming' })
          }
        >
          <span className="metric-label">Upcoming</span>
          <span className="metric-value accent">{upcomingCount}</span>
          <span className="metric-hint">Scheduled ahead</span>
        </button>
      </section>

      <section className="chores-toolbar" aria-label="Filter chores">
        <div className="pill-strip" role="group" aria-label="Chore status filter">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id || 'all'}
              type="button"
              className={`filter-pill ${choreFilters.status_filter === opt.id ? 'active' : ''}`}
              onClick={() => onFilterChange({ status_filter: opt.id })}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <select
          id="filter-chore-member"
          className="select toolbar-select"
          value={choreFilters.assigned_to}
          onChange={(e) => onFilterChange({ assigned_to: e.target.value })}
          aria-label="Filter by assigned member"
        >
          <option value="">All members</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>{m.display_name}</option>
          ))}
        </select>
      </section>

      {chores.length === 0 ? (
        <section className="surface-card">
          <div className="empty-state">
            <div className="empty-state-icon">
              <ClipboardCheck size={24} />
            </div>
            <h3>No chores match this view</h3>
            <p style={{ maxWidth: 360, fontSize: 14 }}>
              {choreFilters.status_filter || choreFilters.assigned_to
                ? 'Try clearing your status or member filter to see all household tasks.'
                : 'Add recurring tasks like sanitizing baby bottles, changing air filters, or taking out trash.'}
            </p>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              style={{ marginTop: 6 }}
              onClick={() => {
                setEditingChore(null);
                setModalOpen(true);
              }}
            >
              <Plus size={15} />
              Add Chore
            </button>
          </div>
        </section>
      ) : (
        <div className="card-stack">
          {chores.map((chore) => {
            const dueLabel = formatChoreDueLabel(chore);
            const catColor = CATEGORY_COLORS[chore.category] || '#2D6A54';
            const isCompleting = completingId === chore.id;

            return (
              <article key={chore.id} className="chore-row">
                  <div className="item-primary">
                    <div className="item-title-line">
                      <span className="cat-dot" style={{ background: catColor }} title={chore.category} />
                      <span className="item-name">{chore.title}</span>
                      <span className="meta-tag">{chore.category || 'Cleaning'}</span>
                      <span className="meta-tag">
                        <Repeat size={11} />
                        {formatRecurrence(chore.frequency_days)}
                      </span>
                    </div>

                    <div className="item-meta-line">
                      {chore.assigned_to_name ? (
                        <span className="updated-by">
                          <span
                            className="avatar avatar-xs"
                            style={{
                              background: chore.assigned_to_color || '#2D6A54',
                              width: 18,
                              height: 18,
                              fontSize: 9,
                            }}
                          >
                            {getInitials(chore.assigned_to_name)}
                          </span>
                          {chore.assigned_to_name}
                        </span>
                      ) : (
                        <span className="updated-by">
                          <User size={12} />
                          Anyone
                        </span>
                      )}

                      {chore.due_date && (
                        <span className="tabular">· Due {chore.due_date}</span>
                      )}

                      {chore.last_completed_at && (
                        <span>
                          · Last done
                          {chore.last_completed_by_name ? ` by ${chore.last_completed_by_name}` : ''}{' '}
                          {formatRelativeTime(chore.last_completed_at)}
                        </span>
                      )}

                      {chore.notes && <span>· {chore.notes}</span>}
                    </div>
                  </div>

                  <div className="chore-row-right">
                    <div className="chore-due-col">
                      {dueLabel ? (
                        <span className={`status-pill ${dueBadgeClass(chore.due_status)}`}>
                          {chore.due_status === 'overdue' ? (
                            <AlertTriangle size={12} />
                          ) : (
                            <CalendarClock size={12} />
                          )}
                          {dueLabel}
                        </span>
                      ) : (
                        <span className="status-pill ok">
                          <CheckCircle2 size={12} />
                          Completed
                        </span>
                      )}
                    </div>

                    <div className="chore-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm chore-done-btn"
                        onClick={() => handleMarkDone(chore)}
                        disabled={isCompleting}
                        aria-label={`Mark ${chore.title} done`}
                      >
                        <CheckCircle2 size={14} />
                        {isCompleting ? 'Saving...' : 'Mark Done'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        onClick={() => {
                          setEditingChore(chore);
                          setModalOpen(true);
                        }}
                        title="Edit chore"
                        aria-label={`Edit ${chore.title}`}
                      >
                        <Edit3 size={15} />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
      )}

      {modalOpen && (
        <ChoreModal
          chore={editingChore}
          members={members}
          onClose={() => {
            setModalOpen(false);
            setEditingChore(null);
          }}
          onSave={handleSaveChore}
          onDelete={handleDeleteChore}
        />
      )}
    </>
  );
}
