import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  MapPin,
  Minus,
  Package,
  Plus,
  RotateCcw,
  ScanBarcode,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  Store,
} from 'lucide-react';
import { formatCurrency, formatExpiryLabel, formatQty, formatRelativeTime, getInitials } from '../utils';

export default function InventoryView({
  items,
  meta,
  summary,
  filters,
  onFilterChange,
  onScanClick,
  onAddClick,
  onEditClick,
  onAdjustStock,
  onToggleShoppingPin,
  onOpenShopping,
}) {
  const [auditMode, setAuditMode] = useState(false);
  const [verifiedIds, setVerifiedIds] = useState(() => new Set());
  const [filtersOpen, setFiltersOpen] = useState(false);

  const expiringCount = (summary?.expired || 0) + (summary?.expiring_soon || 0);
  const lowTotal = (summary?.low_stock || 0) + (summary?.out_of_stock || 0);

  const activeDrawerFilters =
    (filters.location_id ? 1 : 0) +
    (filters.store_id ? 1 : 0) +
    (filters.sort && filters.sort !== 'name' ? 1 : 0);

  const groupedByRoom = useMemo(() => {
    const map = new Map();
    for (const item of items) {
      const room = item.location_name || 'Unspecified Location';
      if (!map.has(room)) map.set(room, []);
      map.get(room).push(item);
    }
    return Array.from(map.entries()).map(([roomName, roomItems]) => ({
      roomName,
      items: roomItems,
      verifiedCount: roomItems.filter((i) => verifiedIds.has(i.id)).length,
    }));
  }, [items, verifiedIds]);

  const totalVerifiedInView = useMemo(
    () => items.filter((i) => verifiedIds.has(i.id)).length,
    [items, verifiedIds]
  );

  function toggleVerified(id) {
    setVerifiedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <>
      <div className="page-header">
        <div className="page-header-copy">
          <h1 className="page-title">Household Inventory</h1>
          <p className="page-subtitle">
            Keep track of everything stocked at home. Items at or below minimum automatically appear on your Shopping Plan.
          </p>
        </div>
        <div className="header-actions">
          <button
            id="scan-barcode-btn"
            type="button"
            className="btn btn-soft"
            onClick={onScanClick}
          >
            <ScanBarcode size={17} />
            Scan
          </button>
          <button
            id="quick-audit-toggle"
            type="button"
            className={`btn ${auditMode ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setAuditMode((v) => !v)}
            aria-pressed={auditMode}
          >
            <ClipboardCheck size={16} />
            {auditMode ? 'Exit' : 'Audit'}
          </button>
          <button
            id="open-shopping-shortcut"
            type="button"
            className="btn btn-secondary desktop-only"
            onClick={onOpenShopping}
          >
            <ShoppingCart size={16} />
            To Buy ({summary?.to_buy_count || 0})
          </button>
          <button id="add-item-btn" type="button" className="btn btn-primary" onClick={onAddClick}>
            <Plus size={16} />
            Add
          </button>
        </div>
      </div>

      {auditMode && (
        <section className="audit-banner" aria-label="Quick Audit Mode status">
          <div className="audit-banner-left">
            <div className="audit-banner-title">
              <ClipboardCheck size={17} color="var(--accent)" />
              <strong>Quick Audit Mode</strong>
              <span className="nav-badge tabular">
                {totalVerifiedInView} / {items.length} verified
              </span>
            </div>
            <p className="audit-banner-sub">
              Walk room by room, adjust counts with large − / + steppers, and tap Verify as you check each shelf.
            </p>
          </div>
          <div className="audit-banner-actions">
            {verifiedIds.size > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setVerifiedIds(new Set())}
              >
                <RotateCcw size={14} />
                Reset Checks
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setAuditMode(false)}
            >
              Done
            </button>
          </div>
        </section>
      )}

      {!auditMode && (
        <section className="metric-strip" aria-label="Inventory summary">
          <button
            type="button"
            className={`metric-tile ${!filters.status_filter ? 'selected' : ''}`}
            onClick={() => onFilterChange({ status_filter: '' })}
          >
            <span className="metric-label">Total Tracked</span>
            <span className="metric-value">{summary?.total_items ?? 0}</span>
            <span className="metric-hint">Across all rooms</span>
          </button>

          <button
            type="button"
            className={`metric-tile ${filters.status_filter === 'low' ? 'selected' : ''}`}
            onClick={() =>
              onFilterChange({ status_filter: filters.status_filter === 'low' ? '' : 'low' })
            }
          >
            <span className="metric-label">Low or Out</span>
            <span className={`metric-value ${lowTotal > 0 ? 'warn' : ''}`}>{lowTotal}</span>
            <span className="metric-hint">{summary?.out_of_stock || 0} out of stock</span>
          </button>

          <button
            type="button"
            className={`metric-tile ${filters.status_filter === 'to_buy' ? 'selected' : ''}`}
            onClick={() =>
              onFilterChange({ status_filter: filters.status_filter === 'to_buy' ? '' : 'to_buy' })
            }
          >
            <span className="metric-label">Shopping Plan</span>
            <span className="metric-value accent">{summary?.to_buy_count ?? 0}</span>
            <span className="metric-hint">Ready for next run</span>
          </button>

          <button
            type="button"
            className={`metric-tile ${filters.status_filter === 'expiring' ? 'selected' : ''}`}
            onClick={() =>
              onFilterChange({ status_filter: filters.status_filter === 'expiring' ? '' : 'expiring' })
            }
          >
            <span className="metric-label">Expiring Watch</span>
            <span
              className={`metric-value ${
                (summary?.expired || 0) > 0 ? 'danger' : expiringCount > 0 ? 'warn' : ''
              }`}
            >
              {expiringCount}
            </span>
            <span className="metric-hint">
              {summary?.expired || 0} expired · {summary?.expiring_soon || 0} soon
            </span>
          </button>
        </section>
      )}

      <section className="toolbar" aria-label="Filter inventory">
        <div className="toolbar-desktop-grid">
          <div className="toolbar-search-row">
            <div className="search-box">
              <Search size={16} />
              <input
                id="inventory-search"
                className="input"
                type="search"
                placeholder="Search item, barcode, or brand..."
                value={filters.search}
                onChange={(e) => onFilterChange({ search: e.target.value })}
              />
            </div>

            <button
              id="mobile-filter-toggle"
              type="button"
              className={`btn btn-secondary filter-toggle-btn mobile-only ${
                filtersOpen || activeDrawerFilters > 0 ? 'has-filters' : ''
              }`}
              onClick={() => setFiltersOpen((v) => !v)}
              aria-expanded={filtersOpen}
              aria-label="Toggle location, store, and sort filters"
            >
              <SlidersHorizontal size={16} />
              {activeDrawerFilters > 0 && (
                <span className="filter-count-dot tabular">{activeDrawerFilters}</span>
              )}
            </button>
          </div>

          <div className={`filter-drawer ${filtersOpen ? 'open' : ''}`}>
            <select
              id="filter-location"
              className="select"
              value={filters.location_id}
              onChange={(e) => onFilterChange({ location_id: e.target.value })}
              aria-label="Filter by storage location"
            >
              <option value="">All locations</option>
              {meta.locations.map((loc) => (
                <option key={loc.id} value={loc.id}>{loc.name}</option>
              ))}
            </select>

            <select
              id="filter-store"
              className="select"
              value={filters.store_id}
              onChange={(e) => onFilterChange({ store_id: e.target.value })}
              aria-label="Filter by preferred store"
            >
              <option value="">All stores</option>
              {meta.stores.map((st) => (
                <option key={st.id} value={st.id}>{st.name}</option>
              ))}
            </select>

            <select
              id="filter-sort"
              className="select"
              value={filters.sort}
              onChange={(e) => onFilterChange({ sort: e.target.value })}
              aria-label="Sort inventory"
            >
              <option value="name">Sort: A–Z</option>
              <option value="quantity_asc">Sort: Lowest stock</option>
              <option value="expiry">Sort: Expiring soonest</option>
              <option value="updated">Sort: Recently updated</option>
            </select>

            {activeDrawerFilters > 0 && (
              <div className="filter-drawer-footer">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onFilterChange({ location_id: '', store_id: '', sort: 'name' })}
                >
                  Clear filters
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="pill-strip" role="group" aria-label="Category filter">
          <button
            type="button"
            className={`filter-pill ${!filters.category_id ? 'active' : ''}`}
            onClick={() => onFilterChange({ category_id: '' })}
          >
            All
          </button>
          {meta.categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className={`filter-pill ${String(filters.category_id) === String(cat.id) ? 'active' : ''}`}
              onClick={() =>
                onFilterChange({
                  category_id: String(filters.category_id) === String(cat.id) ? '' : String(cat.id),
                })
              }
            >
              <span className="cat-dot" style={{ background: cat.color || '#2D6A54' }} />
              {cat.name}
            </button>
          ))}
        </div>
      </section>

      {items.length === 0 ? (
        <section className="surface-card">
          <div className="empty-state">
            <div className="empty-state-icon">
              <Package size={24} />
            </div>
            <h3>No matching household items</h3>
            <p style={{ maxWidth: 360, fontSize: 14 }}>
              Try clearing your filters or add a new item to start tracking your pantry, toiletries, or baby supplies.
            </p>
            <button type="button" className="btn btn-primary btn-sm" onClick={onAddClick} style={{ marginTop: 6 }}>
              <Plus size={15} />
              Add Household Item
            </button>
          </div>
        </section>
      ) : auditMode ? (
        <div className="audit-rooms-list">
          {groupedByRoom.map((group) => (
            <section key={group.roomName} className="store-group">
              <div className="store-group-header">
                <div className="store-group-title">
                  <MapPin size={16} color="var(--accent)" />
                  <span>{group.roomName}</span>
                  <span className="nav-badge tabular">
                    {group.verifiedCount}/{group.items.length}
                  </span>
                </div>
              </div>

              <div className="surface-card">
                {group.items.map((item) => {
                  const isVerified = verifiedIds.has(item.id);
                  return (
                    <article
                      key={item.id}
                      className={`audit-row ${isVerified ? 'audit-row--verified' : ''}`}
                    >
                      <div className="item-primary">
                        <div className="item-title-line">
                          <span
                            className="cat-dot"
                            style={{ background: item.category_color || '#2D6A54' }}
                          />
                          <span className="item-name">{item.name}</span>
                          {item.brand && <span className="item-brand">{item.brand}</span>}
                          {item.stock_status === 'out' && <span className="status-pill out">Out</span>}
                          {item.stock_status === 'low' && <span className="status-pill low">Low</span>}
                        </div>
                        <div className="item-meta-line">
                          <span>
                            Min {formatQty(item.min_quantity)} · Target {formatQty(item.target_quantity)} {item.unit}
                          </span>
                          {item.category_name && <span>· {item.category_name}</span>}
                        </div>
                      </div>

                      <div className="audit-row-controls">
                        <div className="stepper stepper--audit" aria-label={`Adjust quantity for ${item.name}`}>
                          <button
                            type="button"
                            className="stepper-btn stepper-btn--audit"
                            onClick={() => onAdjustStock(item, -1)}
                            disabled={Number(item.quantity) <= 0}
                            title="Decrease by 1"
                            aria-label={`Decrease ${item.name}`}
                          >
                            <Minus size={16} />
                          </button>
                          <span className="stepper-val stepper-val--audit">
                            {formatQty(item.quantity)} {item.unit}
                          </span>
                          <button
                            type="button"
                            className="stepper-btn stepper-btn--audit"
                            onClick={() => onAdjustStock(item, 1)}
                            title="Increase by 1"
                            aria-label={`Increase ${item.name}`}
                          >
                            <Plus size={16} />
                          </button>
                        </div>

                        <button
                          type="button"
                          className={`btn btn-sm audit-verify-btn ${
                            isVerified ? 'audit-verify-btn--done' : 'btn-secondary'
                          }`}
                          onClick={() => toggleVerified(item.id)}
                          aria-pressed={isVerified}
                        >
                          {isVerified ? <CheckCircle2 size={15} /> : <Check size={15} />}
                          {isVerified ? 'Verified' : 'Verify'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="card-stack">
          {items.map((item) => {
            const expLabel = formatExpiryLabel(item);
            const priceLabel = formatCurrency(item.estimated_price);
            const denom = Math.max(Number(item.target_quantity) || 1, Number(item.min_quantity) || 1, 1);
            const pct = Math.min(100, Math.round((Number(item.quantity) / denom) * 100));

            return (
              <article key={item.id} className="inventory-row">
                <div className="inventory-row-top">
                  <div className="item-primary">
                    <div className="item-title-line">
                      <span
                        className="cat-dot"
                        style={{ background: item.category_color || '#2D6A54' }}
                        title={item.category_name || 'Uncategorized'}
                      />
                      <span className="item-name">{item.name}</span>
                      {item.brand && <span className="item-brand">{item.brand}</span>}
                      {item.stock_status === 'out' && <span className="status-pill out">Out</span>}
                      {item.stock_status === 'low' && <span className="status-pill low">Low</span>}
                    </div>

                    <div className="item-meta-line">
                      {item.location_name && (
                        <span className="meta-tag">
                          <MapPin size={11} />
                          {item.location_name}
                        </span>
                      )}
                      {item.store_name && (
                        <span className="meta-tag">
                          <Store size={11} />
                          {item.store_name}
                        </span>
                      )}
                      {priceLabel && (
                        <span className="meta-tag tabular" title="Estimated unit price">
                          {priceLabel}
                        </span>
                      )}
                      {item.updated_by_name && (
                        <span className="updated-by">
                          <span
                            className="avatar avatar-xs"
                            style={{ background: item.updated_by_color || '#2D6A54', width: 18, height: 18, fontSize: 9 }}
                          >
                            {getInitials(item.updated_by_name)}
                          </span>
                          {item.updated_by_name} · {formatRelativeTime(item.updated_at)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="stock-meter-wrap">
                  <div className="stock-meter-bar">
                    <div className={`stock-meter-fill ${item.stock_status}`} style={{ width: `${pct}%` }} />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span className="stock-sub">
                      Min {formatQty(item.min_quantity)} · Target {formatQty(item.target_quantity)} {item.unit}
                    </span>
                    {expLabel && (
                      <span className={`status-pill mobile-only ${item.expiry_status === 'ok' ? 'ok' : item.expiry_status}`}>
                        {item.expiry_status === 'expired' ? (
                          <AlertTriangle size={11} />
                        ) : (
                          <CalendarClock size={11} />
                        )}
                        {expLabel}
                      </span>
                    )}
                  </div>
                </div>

                <div className="desktop-only">
                  {expLabel ? (
                    <span className={`status-pill ${item.expiry_status === 'ok' ? 'ok' : item.expiry_status}`}>
                      {item.expiry_status === 'expired' ? (
                        <AlertTriangle size={12} />
                      ) : (
                        <CalendarClock size={12} />
                      )}
                      {expLabel}
                    </span>
                  ) : (
                    <span style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>No expiry</span>
                  )}
                </div>

                <div className="inventory-row-bottom">
                  <div className="stepper" aria-label={`Adjust quantity for ${item.name}`}>
                    <button
                      type="button"
                      className="stepper-btn"
                      onClick={() => onAdjustStock(item, -1)}
                      disabled={Number(item.quantity) <= 0}
                      title="Decrease by 1"
                      aria-label={`Decrease ${item.name}`}
                    >
                      <Minus size={15} />
                    </button>
                    <span className="stepper-val">
                      {formatQty(item.quantity)} {item.unit}
                    </span>
                    <button
                      type="button"
                      className="stepper-btn"
                      onClick={() => onAdjustStock(item, 1)}
                      title="Increase by 1"
                      aria-label={`Increase ${item.name}`}
                    >
                      <Plus size={15} />
                    </button>
                  </div>

                  <div className="row-actions">
                    <button
                      type="button"
                      className={`btn btn-ghost btn-icon ${item.needs_restock ? 'pin-active' : ''}`}
                      onClick={() => onToggleShoppingPin(item)}
                      title={
                        item.force_shopping
                          ? 'Unpin from Shopping Plan'
                          : item.needs_restock
                          ? 'On Shopping Plan (low stock)'
                          : 'Add to Shopping Plan'
                      }
                      aria-label={`Toggle shopping plan for ${item.name}`}
                    >
                      <ShoppingCart size={16} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      onClick={() => onEditClick(item)}
                      title="Edit item"
                      aria-label={`Edit ${item.name}`}
                    >
                      <Edit3 size={16} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
