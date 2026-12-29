import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Plus,
  Receipt,
  ShoppingBag,
  SlidersHorizontal,
  Store,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { formatCurrency, formatQty } from '../utils';

async function copyTextToClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand('copy');
  textarea.remove();
  if (!ok) {
    throw new Error('Copy command failed');
  }
}

export default function ShoppingView({
  shoppingData,
  spendSummary,
  meta,
  selectedStoreId,
  onSelectStore,
  onAddExtra,
  onToggleExtra,
  onDeleteExtra,
  onPurchaseItem,
  onBatchPurchase,
  onToast,
}) {
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [extraName, setExtraName] = useState('');
  const [extraQty, setExtraQty] = useState('1');
  const [extraUnit, setExtraUnit] = useState('pcs');
  const [extraPrice, setExtraPrice] = useState('');
  const [extraStoreId, setExtraStoreId] = useState('');
  const [addingExtra, setAddingExtra] = useState(false);
  const [copied, setCopied] = useState(false);

  // Selected items in cart for batch checkout: key = `inv:<id>` or `ext:<id>`
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());
  // Expanded inline adjust panels for customizing buy qty / new expiry date
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  // Custom planned purchase quantity overrides per inventory item id
  const [buyQtyOverrides, setBuyQtyOverrides] = useState({});
  // Optional fresh expiry date per inventory item id during restock
  const [expiryOverrides, setExpiryOverrides] = useState({});
  const [checkingOut, setCheckingOut] = useState(false);

  const inventoryItems = shoppingData?.inventory_items || [];
  const extraItems = shoppingData?.extra_items || [];
  const storeTotals = shoppingData?.store_totals || {};
  const estimatedTotal = Number(shoppingData?.estimated_total || 0);

  const groupedByStore = useMemo(() => {
    const inv = shoppingData?.inventory_items || [];
    const ext = shoppingData?.extra_items || [];
    const groups = new Map();
    const ensureGroup = (label) => {
      if (!groups.has(label)) {
        groups.set(label, { storeName: label, inventory: [], extras: [] });
      }
      return groups.get(label);
    };

    for (const item of inv) {
      ensureGroup(item.store_name || 'Any Store').inventory.push(item);
    }
    for (const extra of ext) {
      ensureGroup(extra.store_name || 'Any Store').extras.push(extra);
    }
    return Array.from(groups.values());
  }, [shoppingData]);

  function toggleSelection(key) {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleExpand(id) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleCopyList() {
    if (groupedByStore.length === 0) {
      onToast?.('Shopping list is empty');
      return;
    }

    const lines = ['Hearth Shopping List'];
    if (estimatedTotal > 0) {
      lines.push(`Estimated Total: ${formatCurrency(estimatedTotal)}`);
    }
    lines.push('');

    for (const group of groupedByStore) {
      const groupTotal = Number(storeTotals[group.storeName] || 0);
      const headerSuffix = groupTotal > 0 ? ` (${formatCurrency(groupTotal)})` : '';
      lines.push(`${group.storeName}${headerSuffix}:`);

      for (const item of group.inventory) {
        const qty = buyQtyOverrides[item.id] ?? item.suggested_buy_qty ?? 1;
        const brandPart = item.brand ? ` (${item.brand})` : '';
        lines.push(`- [ ] ${item.name}${brandPart} — ${formatQty(qty)} ${item.unit}`);
      }
      for (const extra of group.extras) {
        const mark = extra.checked ? 'x' : ' ';
        lines.push(`- [${mark}] ${extra.name} — ${formatQty(extra.quantity)} ${extra.unit}`);
      }
      lines.push('');
    }

    const text = lines.join('\n').trim();
    try {
      await copyTextToClipboard(text);
      setCopied(true);
      onToast?.(`Copied shopping list (${totalCount} item${totalCount === 1 ? '' : 's'})`);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onToast?.('Could not copy to clipboard');
    }
  }

  async function handleQuickAddExtra(e) {
    e.preventDefault();
    if (!extraName.trim()) return;
    setAddingExtra(true);
    try {
      const parsedPrice =
        extraPrice !== '' && !Number.isNaN(Number(extraPrice))
          ? Math.max(0, Number(extraPrice))
          : null;
      await onAddExtra({
        name: extraName.trim(),
        quantity: Math.max(0.1, Number(extraQty || 1)),
        unit: extraUnit.trim() || 'pcs',
        estimated_price: parsedPrice,
        store_id: extraStoreId ? Number(extraStoreId) : selectedStoreId ? Number(selectedStoreId) : null,
      });
      setExtraName('');
      setExtraQty('1');
      setExtraPrice('');
      setQuickAddOpen(false);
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
    setExpandedIds((prev) => {
      const next = new Set(prev);
      next.delete(item.id);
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
  const spendTotal30d = Number(spendSummary?.total_30d || 0);
  const spendCount30d = Number(spendSummary?.purchase_count_30d || 0);
  const spendByStore = spendSummary?.by_store || [];
  const storeSubtotalEntries = Object.entries(storeTotals).filter(([, val]) => Number(val) > 0);

  return (
    <>
      <div className="page-header">
        <div className="page-header-copy">
          <h1 className="page-title">Shopping Plan</h1>
          <p className="page-subtitle">
            Built automatically from low-stock items, organized by store. Tap Restock or check off items as you shop.
          </p>
        </div>
        <div className="header-actions">
          <button
            id="copy-shopping-list-btn"
            type="button"
            className="btn btn-secondary"
            onClick={handleCopyList}
            disabled={totalCount === 0}
          >
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied ? 'Copied!' : 'Copy List'}
          </button>
          <button
            id="open-quick-add-btn"
            type="button"
            className="btn btn-primary"
            onClick={() => setQuickAddOpen((v) => !v)}
          >
            <Plus size={16} />
            One-Off Item
          </button>
        </div>
      </div>

      <section className="shopping-budget-strip" aria-label="Shopping budget and 30-day spend">
        <div className="budget-card">
          <div className="budget-card-head">
            <span className="metric-label">
              <Wallet size={13} />
              Est. Trip
            </span>
            <span className="meta-tag tabular">{totalCount}</span>
          </div>
          <div className="metric-value accent tabular">{formatCurrency(estimatedTotal)}</div>
          {storeSubtotalEntries.length > 0 ? (
            <div className="store-subtotal-pills">
              {storeSubtotalEntries.map(([name, subtotal]) => (
                <span key={name} className="store-cost-pill tabular">
                  <span>{name}</span>
                  <strong>{formatCurrency(subtotal)}</strong>
                </span>
              ))}
            </div>
          ) : (
            <span className="metric-hint">Add item prices for totals</span>
          )}
        </div>

        <div className="budget-card">
          <div className="budget-card-head">
            <span className="metric-label">
              <Receipt size={13} />
              30d Spend
            </span>
            <span className="meta-tag tabular">{spendCount30d}</span>
          </div>
          <div className="metric-value tabular">{formatCurrency(spendTotal30d)}</div>
          {spendByStore.length > 0 ? (
            <div className="store-subtotal-pills">
              {spendByStore.slice(0, 4).map((entry) => (
                <span key={entry.store_name} className="store-cost-pill tabular">
                  <span>{entry.store_name}</span>
                  <strong>{formatCurrency(entry.total)}</strong>
                </span>
              ))}
            </div>
          ) : (
            <span className="metric-hint">Logged on restock</span>
          )}
        </div>
      </section>

      <div className="pill-strip" role="group" aria-label="Filter shopping list by store">
        <button
          type="button"
          className={`filter-pill ${!selectedStoreId ? 'active' : ''}`}
          onClick={() => onSelectStore('')}
        >
          All Stores
        </button>
        {meta.stores.map((st) => {
          const stTotal = Number(storeTotals[st.name] || 0);
          return (
            <button
              key={st.id}
              type="button"
              className={`filter-pill ${String(selectedStoreId) === String(st.id) ? 'active' : ''}`}
              onClick={() => onSelectStore(String(selectedStoreId) === String(st.id) ? '' : String(st.id))}
            >
              <Store size={13} />
              <span>{st.name}</span>
              {stTotal > 0 && <span className="pill-cost tabular">{formatCurrency(stTotal)}</span>}
            </button>
          );
        })}
      </div>

      {quickAddOpen ? (
        <form className="quick-add-bar" onSubmit={handleQuickAddExtra}>
          <input
            id="extra-name-input"
            className="input qa-name"
            type="text"
            placeholder="One-off item (e.g. Birthday candles, Strawberries)..."
            value={extraName}
            onChange={(e) => setExtraName(e.target.value)}
            autoFocus
            required
          />
          <input
            className="input tabular qa-qty"
            type="number"
            step="any"
            min="0.1"
            value={extraQty}
            onChange={(e) => setExtraQty(e.target.value)}
            aria-label="Quantity"
          />
          <input
            className="input qa-unit"
            type="text"
            value={extraUnit}
            onChange={(e) => setExtraUnit(e.target.value)}
            placeholder="pcs"
            aria-label="Unit"
          />
          <input
            id="extra-price-input"
            className="input tabular qa-price"
            type="number"
            step="0.01"
            min="0"
            value={extraPrice}
            onChange={(e) => setExtraPrice(e.target.value)}
            placeholder="Est. $"
            aria-label="Estimated price"
          />
          <select
            className="select qa-store"
            value={extraStoreId || selectedStoreId || ''}
            onChange={(e) => setExtraStoreId(e.target.value)}
            aria-label="Store"
          >
            <option value="">Any store</option>
            {meta.stores.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <div className="quick-add-actions">
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={() => setQuickAddOpen(false)}
              aria-label="Close quick add"
            >
              <X size={16} />
            </button>
            <button id="add-extra-btn" type="submit" className="btn btn-primary qa-submit" disabled={addingExtra}>
              <Plus size={16} />
              Add
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          className="quick-add-trigger"
          onClick={() => setQuickAddOpen(true)}
        >
          <Plus size={16} color="var(--accent)" />
          <span>Add a one-off item (e.g. Strawberries, Birthday candles)...</span>
        </button>
      )}

      {totalCount === 0 ? (
        <section className="surface-card">
          <div className="empty-state">
            <div className="empty-state-icon">
              <CheckCircle2 size={24} />
            </div>
            <h3>All stocked up</h3>
            <p style={{ maxWidth: 360, fontSize: 14 }}>
              Nothing needs restocking right now{selectedStoreId ? ' for this store' : ''}. Items automatically appear here when they drop to minimum stock.
            </p>
          </div>
        </section>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {groupedByStore.map((group) => {
            const groupSubtotal = Number(storeTotals[group.storeName] || 0);
            return (
              <section key={group.storeName} className="store-group">
                <div className="store-group-header">
                  <div className="store-group-title">
                    <Store size={15} color="var(--accent)" />
                    <span>{group.storeName}</span>
                    <span className="nav-badge">{group.inventory.length + group.extras.length}</span>
                  </div>
                  {groupSubtotal > 0 && (
                    <span className="store-subtotal-badge tabular">
                      Est. {formatCurrency(groupSubtotal)}
                    </span>
                  )}
                </div>

                <div className="surface-card">
                  {group.inventory.map((item) => {
                    const key = `inv:${item.id}`;
                    const isSelected = selectedKeys.has(key);
                    const isExpanded = expandedIds.has(item.id);
                    const plannedQty = buyQtyOverrides[item.id] ?? item.suggested_buy_qty ?? 1;
                    const lineCost =
                      item.estimated_price != null
                        ? Number(plannedQty || 0) * Number(item.estimated_price)
                        : item.estimated_line_cost;

                    return (
                      <div key={key} className="shopping-row">
                        <div className="shopping-row-main">
                          <div className="shopping-row-left">
                            <button
                              type="button"
                              className={`check-toggle ${isSelected ? 'checked' : ''}`}
                              onClick={() => toggleSelection(key)}
                              aria-label={`Select ${item.name} for checkout`}
                            >
                              {isSelected && <Check size={15} strokeWidth={3} />}
                            </button>
                            <div className="item-primary">
                              <div className="item-title-line">
                                <span className="cat-dot" style={{ background: item.category_color || '#2D6A54' }} />
                                <span className="item-name">{item.name}</span>
                                {item.brand && <span className="item-brand">{item.brand}</span>}
                              </div>
                              <div className="item-meta-line">
                                <span className="shopping-buy-chip tabular">
                                  Buy {formatQty(plannedQty)} {item.unit}
                                </span>
                                {lineCost != null && Number(lineCost) > 0 && (
                                  <span className="meta-tag tabular">~{formatCurrency(lineCost)}</span>
                                )}
                                <span className={`status-pill ${item.stock_status}`}>
                                  Have {formatQty(item.quantity)}
                                </span>
                              </div>
                              {(item.location_name || item.notes) && (
                                <div className="item-meta-line">
                                  {item.location_name && <span>{item.location_name}</span>}
                                  {item.notes && <span>· {item.notes}</span>}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="shopping-quick-actions">
                            <button
                              type="button"
                              className={`btn btn-ghost btn-icon ${isExpanded ? 'pin-active' : ''}`}
                              onClick={() => toggleExpand(item.id)}
                              title="Adjust buy quantity or set expiry date"
                              aria-label={`Adjust quantity or expiry for ${item.name}`}
                              aria-expanded={isExpanded}
                            >
                              <SlidersHorizontal size={16} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-soft btn-sm"
                              onClick={() => handleSingleRestock(item)}
                            >
                              <ShoppingBag size={14} />
                              Restock
                            </button>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="shopping-adjust-panel">
                            <div className="field">
                              <label htmlFor={`buy-qty-${item.id}`}>Buy ({item.unit})</label>
                              <input
                                id={`buy-qty-${item.id}`}
                                className="input tabular"
                                type="number"
                                step="any"
                                min="0.1"
                                value={plannedQty}
                                onChange={(e) =>
                                  setBuyQtyOverrides((prev) => ({ ...prev, [item.id]: e.target.value }))
                                }
                              />
                            </div>
                            <div className="field">
                              <label htmlFor={`buy-exp-${item.id}`}>New expiry (optional)</label>
                              <input
                                id={`buy-exp-${item.id}`}
                                className="input tabular"
                                type="date"
                                value={expiryOverrides[item.id] || ''}
                                onChange={(e) =>
                                  setExpiryOverrides((prev) => ({ ...prev, [item.id]: e.target.value }))
                                }
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {group.extras.map((extra) => {
                    const key = `ext:${extra.id}`;
                    const isSelected = selectedKeys.has(key);

                    return (
                      <div key={key} className={`shopping-row ${extra.checked ? 'checked' : ''}`}>
                        <div className="shopping-row-main">
                          <div className="shopping-row-left">
                            <button
                              type="button"
                              className={`check-toggle ${isSelected || extra.checked ? 'checked' : ''}`}
                              onClick={() => toggleSelection(key)}
                              aria-label={`Select ${extra.name}`}
                            >
                              {(isSelected || extra.checked) && <Check size={15} strokeWidth={3} />}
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
                              </div>
                              <div className="item-meta-line">
                                <span className="shopping-buy-chip tabular">
                                  {formatQty(extra.quantity)} {extra.unit}
                                </span>
                                {extra.estimated_line_cost != null && Number(extra.estimated_line_cost) > 0 && (
                                  <span className="meta-tag tabular">
                                    ~{formatCurrency(extra.estimated_line_cost)}
                                  </span>
                                )}
                                {extra.added_by_name && <span>· {extra.added_by_name}</span>}
                              </div>
                            </div>
                          </div>

                          <div className="shopping-quick-actions">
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
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {selectedKeys.size > 0 && (
        <div className="checkout-bar">
          <div className="checkout-bar-copy">
            <strong>{selectedKeys.size} item{selectedKeys.size === 1 ? '' : 's'} checked</strong>
            <div className="checkout-bar-sub">
              Tap to update inventory stock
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
            {checkingOut ? 'Saving...' : `Restock (${selectedKeys.size})`}
          </button>
        </div>
      )}
    </>
  );
}
