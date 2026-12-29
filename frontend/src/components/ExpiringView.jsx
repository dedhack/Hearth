import { useState } from 'react';
import { Activity, AlertTriangle, CalendarClock, Edit3 } from 'lucide-react';
import { formatExpiryLabel, formatQty, formatRelativeTime, getInitials } from '../utils';

export default function ExpiringView({ items, activity, onEditItem }) {
  const [mobileSection, setMobileSection] = useState('expiring');

  const datedItems = items
    .filter((i) => i.expiry_date)
    .sort((a, b) => (a.days_until_expiry ?? 9999) - (b.days_until_expiry ?? 9999));

  const urgentItems = datedItems.filter((i) => i.expiry_status === 'expired' || i.expiry_status === 'soon');
  const upcomingItems = datedItems.filter((i) => i.expiry_status === 'ok');

  return (
    <>
      <div className="page-header">
        <div className="page-header-copy">
          <h1 className="page-title">Expiring &amp; Activity</h1>
          <p className="page-subtitle">
            Stay ahead of groceries, formula, and medicine dates, and see recent updates across your household.
          </p>
        </div>
      </div>

      <div className="segmented-control mobile-only" role="tablist" aria-label="Expiring and Activity sections">
        <button
          id="seg-expiring"
          type="button"
          role="tab"
          aria-selected={mobileSection === 'expiring'}
          className={`segmented-btn ${mobileSection === 'expiring' ? 'active' : ''}`}
          onClick={() => setMobileSection('expiring')}
        >
          <CalendarClock size={15} />
          Expiring ({datedItems.length})
        </button>
        <button
          id="seg-activity"
          type="button"
          role="tab"
          aria-selected={mobileSection === 'activity'}
          className={`segmented-btn ${mobileSection === 'activity' ? 'active' : ''}`}
          onClick={() => setMobileSection('activity')}
        >
          <Activity size={15} />
          Activity ({activity.length})
        </button>
      </div>

      <div className="two-col-grid">
        <section className={`surface-card ${mobileSection !== 'expiring' ? 'mobile-panel-hidden' : ''}`}>
          <div className="section-header">
            <h2>
              <CalendarClock size={18} color="var(--warn)" />
              Expiration Watch
            </h2>
            <span className="meta-tag tabular">{datedItems.length} dated</span>
          </div>

          {datedItems.length === 0 ? (
            <div className="empty-state">
              <p>No items currently have expiration dates set.</p>
            </div>
          ) : (
            <div>
              {[...urgentItems, ...upcomingItems].map((item) => (
                <div key={item.id} className="expiring-row">
                  <div className="item-primary">
                    <div className="item-title-line">
                      <span className="cat-dot" style={{ background: item.category_color || '#2D6A54' }} />
                      <span className="item-name">{item.name}</span>
                      {item.brand && <span className="item-brand">{item.brand}</span>}
                    </div>
                    <div className="item-meta-line">
                      <span>
                        {formatQty(item.quantity)} {item.unit}
                      </span>
                      {item.location_name && <span>· {item.location_name}</span>}
                      <span className="tabular">· {item.expiry_date}</span>
                    </div>
                  </div>

                  <div className="expiring-row-right">
                    <span className={`status-pill ${item.expiry_status}`}>
                      {item.expiry_status === 'expired' && <AlertTriangle size={12} />}
                      {formatExpiryLabel(item)}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      onClick={() => onEditItem(item)}
                      title="Update item or expiry date"
                      aria-label={`Update ${item.name}`}
                    >
                      <Edit3 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className={`surface-card ${mobileSection !== 'activity' ? 'mobile-panel-hidden' : ''}`}>
          <div className="section-header">
            <h2>
              <Activity size={18} color="var(--accent)" />
              Household Activity
            </h2>
            <span className="meta-tag tabular">Latest {activity.length}</span>
          </div>

          {activity.length === 0 ? (
            <div className="empty-state">
              <p>No household activity recorded yet.</p>
            </div>
          ) : (
            <div className="activity-list">
              {activity.map((entry) => (
                <div key={entry.id} className="activity-item">
                  <span
                    className="avatar avatar-xs"
                    style={{ background: entry.avatar_color || '#2D6A54', marginTop: 2 }}
                  >
                    {getInitials(entry.user_name)}
                  </span>
                  <div className="activity-body">
                    <div className="activity-headline">
                      <strong>{entry.user_name}</strong>{' '}
                      <span style={{ color: 'var(--ink-secondary)' }}>{entry.action.replace('_', ' ')}</span>{' '}
                      <strong>{entry.item_name}</strong>
                    </div>
                    {entry.details && <div className="activity-details">{entry.details}</div>}
                  </div>
                  <span className="activity-time">{formatRelativeTime(entry.created_at)}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
