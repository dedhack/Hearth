import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Plus,
  ShoppingBag,
  Store,
  Trash2,
} from 'lucide-react';
import { formatQty } from '../utils';

export default function ShoppingView({
  shoppingData,
  meta,
  selectedStoreId,
  onSelectStore,
  onAddExtra,
  onToggleExtra,
  onDeleteExtra,
  onPurchaseItem,
  onBatchPurchase,
}) {
  const [extraName, setExtraName] = useState('');
  const [extraQty, setExtraQty] = useState('1');
  const [extraUnit, setExtraUnit] = useState('pcs');
  const [extraStoreId, setExtraStoreId] = useState('');
  const [addingExtra, setAddingExtra] = useState(false);

  // Selected items in cart for batch checkout: key = `inv:<id>` or `ext:<id>`
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());
  // Custom planned purchase quantity overrides per inventory item id
  const [buyQtyOverrides, setBuyQtyOverrides] = useState({});
  // Optional fresh expiry date per inventory item id during restock
  const [expiryOverrides, setExpiryOverrides] = useState({});
  const [checkingOut, setCheckingOut] = useState(false);

  const inventoryItems = shoppingData?.inventory_items || [];
  const extraItems = shoppingData?.extra_items || [];

  const groupedByStore = useMemo(() => {
    const groups = new Map();
    const ensureGroup = (label) => {
      if (!groups.has(label)) {
        groups.set(label, { storeName: label, inventory: [], extras: [] });
      }
      return groups.get(label);
    };

    for (const item of inventoryItems) {
      ensureGroup(item.store_name || 'Any Store').inventory.push(item);
    }
    for (const extra of extraItems) {
      ensureGroup(extra.store_name || 'Any Store').extras.push(extra);
    }
    return Array.from(groups.values());
  }, [inventoryItems, extraItems]);

  function toggleSelection(key) {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function handleQuickAddExtra(e) {
    e.preventDefault();
    if (!extraName.trim()) return;
    setAddingExtra(true);
    try {
      await onAddExtra({
        name: extraName.trim(),
        quantity: Math.max(0.1, Number(extraQty || 1)),
        unit: extraUnit.trim() || 'pcs',
        store_id: extraStoreId ? Number(extraStoreId) : selectedStoreId ? Number(selectedStoreId) : null,
      });
      setExtraName('');
      setExtraQty('1');
    } finally {
      setAddingExtra(false);
    }
  }

  async function handleSingleRestock(item) {
    const qty = Number(buyQtyOverrides[item.id] ?? item.suggested_buy_qty ?? 1);
    const exp = expiryOverrides[item.id] || null;
    await onPurchaseItem(item.id, {
      purchased_quantity: qty > 0 ? qty : 1,
      new_expiry_date: exp,
    });
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      next.delete(`inv:${item.id}`);
      return next;
    });
  }

  async function handleBatchCheckout() {
    if (selectedKeys.size === 0) return;
    setCheckingOut(true);
    try {
      const entries = [];
      for (const key of selectedKeys) {
        const [prefix, idStr] = key.split(':');
        const id = Number(idStr);
        if (prefix === 'inv') {
          const item = inventoryItems.find((i) => i.id === id);
          if (!item) continue;
          const qty = Number(buyQtyOverrides[id] ?? item.suggested_buy_qty ?? 1);
          entries.push({
            kind: 'inventory',
            id,
            purchased_quantity: qty > 0 ? qty : 1,
            new_expiry_date: expiryOverrides[id] || null,
          });
        } else if (prefix === 'ext') {
          entries.push({ kind: 'extra', id });
        }
      }
      if (entries.length > 0) {
        await onBatchPurchase(entries);
        setSelectedKeys(new Set());
      }
    } finally {
      setCheckingOut(false);
    }
  }

  const totalCount = inventoryItems.length + extraItems.length;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Shopping Plan</h1>
          <p className="page-subtitle">
            Automatically built from low-stock items, organized by store. Check items off as you shop to restock your inventory in one tap.
          </p>
        </div>
      </div>

      <div className="pill-strip" role="group" aria-label="Filter shopping list by store">
        <button
          type="button"
          className={`filter-pill ${!selectedStoreId ? 'active' : ''}`}
          onClick={() => onSelectStore('')}
        >
          All Stores
        </button>
        {meta.stores.map((st) => (
          <button
            key={st.id}
            type="button"
            className={`filter-pill ${String(selectedStoreId) === String(st.id) ? 'active' : ''}`}
            onClick={() => onSelectStore(String(selectedStoreId) === String(st.id) ? '' : String(st.id))}
          >
            <Store size={13} />
            {st.name}
          </button>
        ))}
      </div>

      <form className="quick-add-bar" onSubmit={handleQuickAddExtra}>
        <input
          id="extra-name-input"
          className="input"
          type="text"
          placeholder="Add one-off item (e.g. Birthday candles, Strawberries)..."
          value={extraName}
          onChange={(e) => setExtraName(e.target.value)}
        />
        <input
          className="input tabular"
          type="number"
          step="any"
          min="0.1"
          value={extraQty}
          onChange={(e) => setExtraQty(e.target.value)}
          aria-label="Quantity"
        />
        <input
          className="input"
          type="text"
          value={extraUnit}
          onChange={(e) => setExtraUnit(e.target.value)}
          placeholder="pcs"
          aria-label="Unit"
        />
        <select
          className="select"
          value={extraStoreId || selectedStoreId || ''}
          onChange={(e) => setExtraStoreId(e.target.value)}
          aria-label="Store"
        >
          <option value="">Any store</option>
          {meta.stores.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <button id="add-extra-btn" type="submit" className="btn btn-primary" disabled={addingExtra}>
          <Plus size={16} />
          Add
        </button>
      </form>

      {totalCount === 0 ? (
        <section className="surface-card">
          <div className="empty-state">
            <div className="empty-state-icon">
              <CheckCircle2 size={24} />
            </div>
            <h3>All stocked up</h3>
            <p style={{ maxWidth: 380, fontSize: 14 }}>
              Nothing needs restocking right now{selectedStoreId ? ' for this store' : ''}. When any item drops to its minimum threshold, it will show up here automatically.
            </p>
          </div>
        </section>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {groupedByStore.map((group) => (
            <section key={group.storeName} className="store-group">
              <div className="store-group-header">
                <div className="store-group-title">
                  <Store size={16} color="var(--accent)" />
                  <span>{group.storeName}</span>
                  <span className="nav-badge">{group.inventory.length + group.extras.length}</span>
                </div>
              </div>

              <div className="surface-card">
                {group.inventory.map((item) => {
                  const key = `inv:${item.id}`;
                  const isSelected = selectedKeys.has(key);
                  const plannedQty = buyQtyOverrides[item.id] ?? item.suggested_buy_qty ?? 1;

                  return (
                    <div key={key} className="shopping-row">
                      <div className="shopping-row-left">
                        <button
                          type="button"
                          className={`check-toggle ${isSelected ? 'checked' : ''}`}
                          onClick={() => toggleSelection(key)}
                          aria-label={`Select ${item.name} for checkout`}
                        >
                          {isSelected && <Check size={14} strokeWidth={3} />}
                        </button>
                        <div className="item-primary">
                          <div className="item-title-line">
                            <span className="cat-dot" style={{ background: item.category_color || '#2D6A54' }} />
                            <span className="item-name">{item.name}</span>
                            {item.brand && <span className="item-brand">{item.brand}</span>}
                            <span className={`status-pill ${item.stock_status}`}>
                              On hand: {formatQty(item.quantity)} {item.unit}
                            </span>
                          </div>
                          <div className="item-meta-line">
                            <span>
                              Auto-restock target: {formatQty(item.target_quantity)} {item.unit}
                            </span>
                            {item.location_name && <span>· {item.location_name}</span>}
                            {item.notes && <span>· {item.notes}</span>}
                          </div>
                        </div>
                      </div>

                      <div className="shopping-row-controls shopping-row-controls--inventory">
                        <label className="buy-qty-control">
                          <span className="buy-qty-label">Buy</span>
                          <input
                            className="input qty-inline-input"
                            type="number"
                            step="any"
                            min="0.1"
                            value={plannedQty}
                            onChange={(e) =>
                              setBuyQtyOverrides((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            aria-label={`Buy quantity for ${item.name}`}
                          />
                          <span className="buy-qty-unit">{item.unit}</span>
                        </label>

                        <input
                          className="input tabular expiry-inline-input"
                          type="date"
                          value={expiryOverrides[item.id] || ''}
                          onChange={(e) =>
                            setExpiryOverrides((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          title="Optional new expiration date"
                          aria-label={`New expiry date for ${item.name}`}
                        />

                        <button
                          type="button"
                          className="btn btn-secondary btn-sm restock-btn"
                          onClick={() => handleSingleRestock(item)}
                        >
                          <ShoppingBag size={14} />
                          Restock
                        </button>
                      </div>
                    </div>
                  );
                })}

                {group.extras.map((extra) => {
                  const key = `ext:${extra.id}`;
                  const isSelected = selectedKeys.has(key);

                  return (
                    <div key={key} className={`shopping-row ${extra.checked ? 'checked' : ''}`}>
                      <div className="shopping-row-left">
                        <button
                          type="button"
                          className={`check-toggle ${isSelected || extra.checked ? 'checked' : ''}`}
                          onClick={() => toggleSelection(key)}
                          aria-label={`Select ${extra.name}`}
                        >
                          {(isSelected || extra.checked) && <Check size={14} strokeWidth={3} />}
                        </button>
                        <div className="item-primary">
                          <div className="item-title-line">
                            <span
                              className="item-name"
                              style={extra.checked ? { textDecoration: 'line-through' } : undefined}
                            >
                              {extra.name}
                            </span>
                            <span className="meta-tag">One-off</span>
                            <span className="meta-tag tabular">
                              {formatQty(extra.quantity)} {extra.unit}
                            </span>
                          </div>
                          {extra.added_by_name && (
                            <div className="item-meta-line">
                              <span>Added by {extra.added_by_name}</span>
                              {extra.notes && <span>· {extra.notes}</span>}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="shopping-row-controls shopping-row-controls--extra">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => onToggleExtra(extra.id)}
                        >
                          {extra.checked ? 'Undo' : 'Done'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger-ghost btn-icon"
                          onClick={() => onDeleteExtra(extra.id)}
                          title="Remove from list"
                          aria-label={`Remove ${extra.name}`}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {selectedKeys.size > 0 && (
        <div className="checkout-bar">
          <div>
            <strong>{selectedKeys.size} item{selectedKeys.size === 1 ? '' : 's'} in your basket</strong>
            <div style={{ fontSize: 12.5, opacity: 0.85 }}>
              Inventory quantities and optional expiration dates will update automatically.
            </div>
          </div>
          <button
            id="batch-checkout-btn"
            type="button"
            className="btn btn-primary"
            onClick={handleBatchCheckout}
            disabled={checkingOut}
          >
            <Check size={16} />
            {checkingOut ? 'Restocking...' : `Restock All (${selectedKeys.size})`}
          </button>
        </div>
      )}
    </>
  );
}
