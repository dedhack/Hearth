import { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { COMMON_UNITS } from '../utils';

export default function ItemModal({ item, meta, onClose, onSave, onDelete }) {
  const isEdit = Boolean(item);
  const [form, setForm] = useState({
    name: '',
    brand: '',
    category_id: meta.categories[0]?.id || '',
    location_id: meta.locations[0]?.id || '',
    store_id: meta.stores[0]?.id || '',
    quantity: '1',
    unit: 'pcs',
    min_quantity: '1',
    target_quantity: '2',
    expiry_date: '',
    notes: '',
    force_shopping: false,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (item) {
      setForm({
        name: item.name || '',
        brand: item.brand || '',
        category_id: item.category_id ?? '',
        location_id: item.location_id ?? '',
        store_id: item.store_id ?? '',
        quantity: String(item.quantity ?? 0),
        unit: item.unit || 'pcs',
        min_quantity: String(item.min_quantity ?? 1),
        target_quantity: String(item.target_quantity ?? 2),
        expiry_date: item.expiry_date || '',
        notes: item.notes || '',
        force_shopping: Boolean(item.force_shopping),
      });
    }
  }, [item]);

  function updateField(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        brand: form.brand.trim(),
        category_id: form.category_id === '' ? null : Number(form.category_id),
        location_id: form.location_id === '' ? null : Number(form.location_id),
        store_id: form.store_id === '' ? null : Number(form.store_id),
        quantity: Math.max(0, Number(form.quantity || 0)),
        unit: form.unit.trim() || 'pcs',
        min_quantity: Math.max(0, Number(form.min_quantity || 0)),
        target_quantity: Math.max(0, Number(form.target_quantity || 0)),
        expiry_date: form.expiry_date || null,
        clear_expiry_date: isEdit && !form.expiry_date,
        notes: form.notes.trim(),
        force_shopping: Boolean(form.force_shopping),
      };
      await onSave(payload, item?.id);
    } catch (err) {
      setError(err.message || 'Could not save item');
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="item-modal-title">
        <div className="modal-header">
          <h2 id="item-modal-title">{isEdit ? 'Edit household item' : 'Add household item'}</h2>
          <button className="btn btn-ghost btn-icon" type="button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {error && <div className="alert-banner error">{error}</div>}

            <div className="field-row">
              <div className="field">
                <label htmlFor="item-name">Item name</label>
                <input
                  id="item-name"
                  className="input"
                  type="text"
                  placeholder="e.g. Baby Formula, Whole Milk"
                  value={form.name}
                  onChange={(e) => updateField('name', e.target.value)}
                  required
                  autoFocus
                />
              </div>

              <div className="field">
                <label htmlFor="item-brand">Brand / Variant (optional)</label>
                <input
                  id="item-brand"
                  className="input"
                  type="text"
                  placeholder="e.g. Kendamil Stage 1"
                  value={form.brand}
                  onChange={(e) => updateField('brand', e.target.value)}
                />
              </div>
            </div>

            <div className="field-row-3">
              <div className="field">
                <label htmlFor="item-category">Category</label>
                <select
                  id="item-category"
                  className="select"
                  value={form.category_id}
                  onChange={(e) => updateField('category_id', e.target.value)}
                >
                  <option value="">Uncategorized</option>
                  {meta.categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="item-location">Storage location</label>
                <select
                  id="item-location"
                  className="select"
                  value={form.location_id}
                  onChange={(e) => updateField('location_id', e.target.value)}
                >
                  <option value="">Unspecified</option>
                  {meta.locations.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="item-store">Preferred store</label>
                <select
                  id="item-store"
                  className="select"
                  value={form.store_id}
                  onChange={(e) => updateField('store_id', e.target.value)}
                >
                  <option value="">Any store</option>
                  {meta.stores.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field-row-3">
              <div className="field">
                <label htmlFor="item-qty">Current stock</label>
                <input
                  id="item-qty"
                  className="input tabular"
                  type="number"
                  step="any"
                  min="0"
                  value={form.quantity}
                  onChange={(e) => updateField('quantity', e.target.value)}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="item-unit">Unit</label>
                <input
                  id="item-unit"
                  className="input"
                  list="hearth-units"
                  value={form.unit}
                  onChange={(e) => updateField('unit', e.target.value)}
                  placeholder="pcs, packs, rolls..."
                />
                <datalist id="hearth-units">
                  {COMMON_UNITS.map((u) => (
                    <option key={u} value={u} />
                  ))}
                </datalist>
              </div>

              <div className="field">
                <label htmlFor="item-expiry">Expiration date</label>
                <input
                  id="item-expiry"
                  className="input tabular"
                  type="date"
                  value={form.expiry_date}
                  onChange={(e) => updateField('expiry_date', e.target.value)}
                />
              </div>
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="item-min">Restock alert at (min stock)</label>
                <input
                  id="item-min"
                  className="input tabular"
                  type="number"
                  step="any"
                  min="0"
                  value={form.min_quantity}
                  onChange={(e) => updateField('min_quantity', e.target.value)}
                />
                <span className="field-hint">Auto-adds to Shopping Plan when stock is at or below this level.</span>
              </div>

              <div className="field">
                <label htmlFor="item-target">Target stock level</label>
                <input
                  id="item-target"
                  className="input tabular"
                  type="number"
                  step="any"
                  min="0"
                  value={form.target_quantity}
                  onChange={(e) => updateField('target_quantity', e.target.value)}
                />
                <span className="field-hint">Used to calculate how many to buy when restocking.</span>
              </div>
            </div>

            <div className="field">
              <label htmlFor="item-notes">Notes</label>
              <textarea
                id="item-notes"
                className="textarea"
                placeholder="Size, preferred flavor, aisle note, or pack size..."
                value={form.notes}
                onChange={(e) => updateField('notes', e.target.value)}
              />
            </div>

            <label className="checkbox-row">
              <input
                id="item-force-shopping"
                type="checkbox"
                checked={form.force_shopping}
                onChange={(e) => updateField('force_shopping', e.target.checked)}
              />
              <span>Pin to Shopping Plan even if stock is above minimum</span>
            </label>
          </div>

          <div className="modal-footer">
            <div>
              {isEdit && (
                <button
                  type="button"
                  className="btn btn-danger-ghost btn-sm"
                  onClick={() => onDelete(item)}
                >
                  <Trash2 size={15} />
                  Delete item
                </button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Cancel
              </button>
              <button id="item-save-btn" type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving...' : isEdit ? 'Save changes' : 'Add to inventory'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
