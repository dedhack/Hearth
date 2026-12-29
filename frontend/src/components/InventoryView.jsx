import {
  AlertTriangle,
  CalendarClock,
  Edit3,
  MapPin,
  Minus,
  Package,
  Plus,
  Search,
  ShoppingCart,
  Store,
} from 'lucide-react';
import { formatExpiryLabel, formatQty, formatRelativeTime, getInitials } from '../utils';

export default function InventoryView({
  items,
  meta,
  summary,
  filters,
  onFilterChange,
  onAddClick,
  onEditClick,
  onAdjustStock,
  onToggleShoppingPin,
  onOpenShopping,
}) {
  const expiringCount = (summary?.expired || 0) + (summary?.expiring_soon || 0);
  const lowTotal = (summary?.low_stock || 0) + (summary?.out_of_stock || 0);

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Household Inventory</h1>
          <p className="page-subtitle">
            Keep track of everything stocked at home. Items at or below minimum automatically appear on your Shopping Plan.
          </p>
        </div>
        <div className="header-actions">
          <button
            id="open-shopping-shortcut"
            type="button"
            className="btn btn-secondary"
            onClick={onOpenShopping}
          >
            <ShoppingCart size={16} />
            To Buy ({summary?.to_buy_count || 0})
          </button>
          <button id="add-item-btn" type="button" className="btn btn-primary" onClick={onAddClick}>
            <Plus size={16} />
            Add Item
          </button>
        </div>
      </div>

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
          <span className="metric-hint">{summary?.out_of_stock || 0} completely out</span>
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

      <section className="toolbar" aria-label="Filter inventory">
        <div className="toolbar-row">
          <div className="search-box">
            <Search size={16} />
            <input
              id="inventory-search"
              className="input"
              type="search"
              placeholder="Search milk, diapers, soap, brand, or notes..."
              value={filters.search}
              onChange={(e) => onFilterChange({ search: e.target.value })}
            />
          </div>

          <select
            id="filter-location"
            className="select toolbar-select"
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
            className="select toolbar-select"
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
            className="select toolbar-select"
            value={filters.sort}
            onChange={(e) => onFilterChange({ sort: e.target.value })}
            aria-label="Sort inventory"
          >
            <option value="name">Sort: A–Z</option>
            <option value="quantity_asc">Sort: Lowest stock</option>
            <option value="expiry">Sort: Expiring soonest</option>
            <option value="updated">Sort: Recently updated</option>
          </select>
        </div>

        <div className="pill-strip" role="group" aria-label="Category filter">
          <button
            type="button"
            className={`filter-pill ${!filters.category_id ? 'active' : ''}`}
            onClick={() => onFilterChange({ category_id: '' })}
          >
            All Categories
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

      <section className="surface-card">
        {items.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">
              <Package size={24} />
            </div>
            <h3>No matching household items</h3>
            <p style={{ maxWidth: 380, fontSize: 14 }}>
              Try clearing your filters or add a new item to start tracking your pantry, toiletries, or baby supplies.
            </p>
            <button type="button" className="btn btn-primary btn-sm" onClick={onAddClick} style={{ marginTop: 6 }}>
              <Plus size={15} />
              Add Household Item
            </button>
          </div>
        ) : (
          <div className="inventory-list">
            {items.map((item) => {
              const expLabel = formatExpiryLabel(item);
              const denom = Math.max(Number(item.target_quantity) || 1, Number(item.min_quantity) || 1, 1);
              const pct = Math.min(100, Math.round((Number(item.quantity) / denom) * 100));

              return (
                <article key={item.id} className="inventory-row">
                  <div className="item-primary">
                    <div className="item-title-line">
                      <span
                        className="cat-dot"
                        style={{ background: item.category_color || '#2D6A54' }}
                        title={item.category_name || 'Uncategorized'}
                      />
                      <span className="item-name">{item.name}</span>
                      {item.brand && <span className="item-brand">{item.brand}</span>}
                      {item.stock_status === 'out' && <span className="status-pill out">Out of stock</span>}
                      {item.stock_status === 'low' && <span className="status-pill low">Low stock</span>}
                    </div>

                    <div className="item-meta-line">
                      {item.category_name && <span>{item.category_name}</span>}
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

                  <div className="stock-meter-wrap inventory-col-meter">
                    <div className="stock-meter-bar">
                      <div className={`stock-meter-fill ${item.stock_status}`} style={{ width: `${pct}%` }} />
                    </div>
                    <span className="stock-sub">
                      Min {formatQty(item.min_quantity)} · Target {formatQty(item.target_quantity)} {item.unit}
                    </span>
                  </div>

                  <div className="inventory-col-expiry">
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

                  <div className="stepper" aria-label={`Adjust quantity for ${item.name}`}>
                    <button
                      type="button"
                      className="stepper-btn"
                      onClick={() => onAdjustStock(item, -1)}
                      disabled={Number(item.quantity) <= 0}
                      title="Decrease by 1"
                      aria-label={`Decrease ${item.name}`}
                    >
                      <Minus size={14} />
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
                      <Plus size={14} />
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
                      <ShoppingCart size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      onClick={() => onEditClick(item)}
                      title="Edit item"
                      aria-label={`Edit ${item.name}`}
                    >
                      <Edit3 size={15} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
