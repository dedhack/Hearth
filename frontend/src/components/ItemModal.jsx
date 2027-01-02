import { useEffect, useState } from 'react';
import { Barcode, ScanBarcode, Search, Trash2, X } from 'lucide-react';
import { api } from '../api';
import { COMMON_UNITS } from '../utils';
import BarcodeScannerModal from './BarcodeScannerModal';

export default function ItemModal({ item, prefill, meta, onClose, onSave, onDelete }) {
  const isEdit = Boolean(item);
  const [form, setForm] = useState({
    name: prefill?.name || '',
    brand: prefill?.brand || '',
    category_id: prefill?.category_id ?? meta.categories[0]?.id ?? '',
    location_id: prefill?.location_id ?? meta.locations[0]?.id ?? '',
    store_id: prefill?.store_id ?? meta.stores[0]?.id ?? '',
    quantity: prefill?.quantity ? String(prefill.quantity) : '1',
    unit: prefill?.unit || 'pcs',
    min_quantity: '1',
    target_quantity: '2',
    expiry_date: prefill?.expiry_date || '',
    estimated_price: '',
    barcode: prefill?.barcode || '',
    package_size: prefill?.package_size || '',
    image_url: prefill?.image_url || '',
    notes: prefill?.package_size ? `Size: ${prefill.package_size}` : '',
    force_shopping: false,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupStatus, setLookupStatus] = useState(null); // { tone: 'success'|'info'|'error', text: string }
  const [pickerOpen, setPickerOpen] = useState(false);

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
        estimated_price:
          item.estimated_price !== null && item.estimated_price !== undefined
            ? String(item.estimated_price)
            : '',
        barcode: item.barcode || '',
        package_size: item.package_size || '',
        image_url: item.image_url || '',
        notes: item.notes || '',
        force_shopping: Boolean(item.force_shopping),
      });
    }
  }, [item]);

  function updateField(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (key === 'barcode' && lookupStatus) {
      setLookupStatus(null);
    }
  }

  function applyLookupResult(code, res) {
    if (res?.found && res.source === 'local' && res.item) {
      const matched = res.item;
      setForm((prev) => ({
        ...prev,
        barcode: code,
        name: matched.name || prev.name,
        brand: matched.brand || prev.brand,
        unit: matched.unit || prev.unit,
        package_size: matched.package_size || prev.package_size,
        image_url: matched.image_url || prev.image_url,
        estimated_price:
          matched.estimated_price !== null && matched.estimated_price !== undefined
            ? String(matched.estimated_price)
            : prev.estimated_price,
        category_id: matched.category_id ?? prev.category_id,
        location_id: matched.location_id ?? prev.location_id,
        store_id: matched.store_id ?? prev.store_id,
      }));
      setLookupStatus({
        tone: 'success',
        text: `Found in your inventory: "${matched.name}" — details auto-filled.`,
      });
    } else if (res?.found && res.suggestion) {
      const sug = res.suggestion;
      setForm((prev) => ({
        ...prev,
        barcode: code,
        name: sug.name || prev.name,
        brand: sug.brand || prev.brand,
        unit: sug.unit || prev.unit,
        package_size: sug.package_size || prev.package_size,
        image_url: sug.image_url || prev.image_url,
        category_id: sug.suggested_category_id ?? prev.category_id,
      }));
      const sourceText =
        res.source === 'openfoodfacts'
          ? 'Open Food Facts'
          : res.source === 'openbeautyfacts'
          ? 'Open Beauty Facts'
          : res.source === 'openproductsfacts'
          ? 'Open Products Facts'
          : res.source === 'catalog'
          ? 'Saved Catalog'
          : res.source;
      setLookupStatus({
        tone: 'success',
        text: `Found via ${sourceText}: "${sug.name || code}" — details auto-filled & cached in DB.`,
      });
    } else {
      setForm((prev) => ({ ...prev, barcode: code }));
      setLookupStatus({
        tone: 'info',
        text: `No product match found for "${code}". Enter details below and save to remember this barcode.`,
      });
    }
  }

  async function handleBarcodeLookup() {
    const code = form.barcode.trim();
    if (!code) return;
    setLookingUp(true);
    setLookupStatus(null);
    try {
      const res = await api.lookupBarcode(code);
      applyLookupResult(code, res);
    } catch (err) {
      setLookupStatus({
        tone: 'error',
        text: err.message || 'Barcode lookup failed. You can still enter details manually.',
      });
    } finally {
      setLookingUp(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const hasPrice = form.estimated_price !== '' && form.estimated_price !== null;
      const parsedPrice = hasPrice ? Math.max(0, Number(form.estimated_price)) : null;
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
        estimated_price: Number.isNaN(parsedPrice) ? null : parsedPrice,
        clear_estimated_price: isEdit && !hasPrice,
        barcode: form.barcode.trim(),
        package_size: form.package_size.trim(),
        image_url: form.image_url.trim(),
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

            {form.image_url && (
              <div className="modal-product-preview">
                <img src={form.image_url} alt={form.name || 'Scanned product'} className="scan-product-thumb" />
                <div className="item-primary">
                  <strong>{form.name || 'Scanned Product'}</strong>
                  <div className="item-meta-line">
                    {form.brand && <span>{form.brand}</span>}
                    {form.package_size && <span className="meta-tag">{form.package_size}</span>}
                  </div>
                </div>
              </div>
            )}

            <div className="field">
              <label htmlFor="item-barcode">Barcode / UPC (optional)</label>
              <div className="barcode-input-row">
                <div className="barcode-input-wrap">
                  <Barcode size={16} />
                  <input
                    id="item-barcode"
                    className="input tabular"
                    type="text"
                    placeholder="Scan or enter UPC / EAN code..."
                    value={form.barcode}
                    onChange={(e) => updateField('barcode', e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && form.barcode.trim()) {
                        e.preventDefault();
                        handleBarcodeLookup();
                      }
                    }}
                  />
                </div>
                <button
                  id="item-modal-scan-btn"
                  type="button"
                  className="btn btn-soft btn-icon"
                  onClick={() => setPickerOpen(true)}
                  title="Scan barcode with camera"
                  aria-label="Scan barcode with camera"
                >
                  <ScanBarcode size={17} />
                </button>
                <button
                  id="barcode-lookup-btn"
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleBarcodeLookup}
                  disabled={!form.barcode.trim() || lookingUp}
                >
                  <Search size={14} />
                  {lookingUp ? '...' : 'Lookup'}
                </button>
              </div>
              {lookupStatus && (
                <div className={`lookup-status lookup-status--${lookupStatus.tone}`} role="status">
                  {lookupStatus.text}
                </div>
              )}
            </div>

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

            <div className="field-row-compact">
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
            </div>

            <div className="field-row-compact">
              <div className="field">
                <label htmlFor="item-min">Min stock alert</label>
                <input
                  id="item-min"
                  className="input tabular"
                  type="number"
                  step="any"
                  min="0"
                  value={form.min_quantity}
                  onChange={(e) => updateField('min_quantity', e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="item-target">Target stock</label>
                <input
                  id="item-target"
                  className="input tabular"
                  type="number"
                  step="any"
                  min="0"
                  value={form.target_quantity}
                  onChange={(e) => updateField('target_quantity', e.target.value)}
                />
              </div>
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="item-estimated-price">Estimated Price ($)</label>
                <input
                  id="item-estimated-price"
                  className="input tabular"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="e.g. 4.99"
                  value={form.estimated_price}
                  onChange={(e) => updateField('estimated_price', e.target.value)}
                />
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

      {pickerOpen && (
        <BarcodeScannerModal
          meta={meta}
          mode="pick"
          onClose={() => setPickerOpen(false)}
          onPickedBarcode={(code, res) => {
            setPickerOpen(false);
            applyLookupResult(code, res);
          }}
        />
      )}
    </div>
  );
}
