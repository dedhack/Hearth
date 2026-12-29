import {
  CalendarClock,
  Home,
  LogOut,
  Package,
  Settings,
  ShoppingCart,
} from 'lucide-react';
import { getInitials } from '../utils';

const NAV_ITEMS = [
  { id: 'inventory', label: 'Inventory', icon: Package },
  { id: 'shopping', label: 'Shopping Plan', icon: ShoppingCart },
  { id: 'expiring', label: 'Expiring & Log', icon: CalendarClock },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function Sidebar({ activeTab, onSelectTab, user, summary, onLogout }) {
  const expiringCount = (summary?.expired || 0) + (summary?.expiring_soon || 0);
  const toBuyCount = summary?.to_buy_count || 0;

  return (
    <>
      <header className="mobile-topbar">
        <div className="sidebar-brand" style={{ padding: 0 }}>
          <div className="brand-mark" style={{ width: 32, height: 32 }}>
            <Home size={16} />
          </div>
          <span className="brand-wordmark" style={{ fontSize: 19 }}>Hearth</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span
            className="avatar avatar-xs"
            style={{ background: user.avatar_color || '#2D6A54' }}
            title={user.display_name}
          >
            {getInitials(user.display_name)}
          </span>
          <button
            className="btn btn-ghost btn-icon"
            type="button"
            onClick={onLogout}
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut size={16} />
          </button>
        </div>
      </header>

      <aside className="sidebar">
        <div className="sidebar-top">
          <div className="sidebar-brand">
            <div className="brand-mark">
              <Home size={19} />
            </div>
            <div className="sidebar-brand-text">
              <span className="brand-wordmark">Hearth</span>
              <span className="sidebar-brand-sub">Home Management</span>
            </div>
          </div>

          <nav aria-label="Main navigation">
            <div className="nav-section-label">Household Items</div>
            <div className="nav-list">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                let badge = null;
                let badgeTone = '';
                if (item.id === 'shopping' && toBuyCount > 0) {
                  badge = toBuyCount;
                } else if (item.id === 'expiring' && expiringCount > 0) {
                  badge = expiringCount;
                  badgeTone = (summary?.expired || 0) > 0 ? 'danger' : 'warn';
                }

                return (
                  <button
                    key={item.id}
                    id={`nav-${item.id}`}
                    type="button"
                    className={`nav-item ${isActive ? 'active' : ''}`}
                    onClick={() => onSelectTab(item.id)}
                  >
                    <span className="nav-item-left">
                      <Icon size={17} />
                      <span>{item.label}</span>
                    </span>
                    {badge !== null && <span className={`nav-badge ${badgeTone}`}>{badge}</span>}
                  </button>
                );
              })}
            </div>

            <div className="sidebar-modules-hint">
              Modular home hub — ready for future modules like chores, maintenance schedules, and bills.
            </div>
          </nav>
        </div>

        <div className="sidebar-user">
          <div className="user-chip">
            <div className="avatar" style={{ background: user.avatar_color || '#2D6A54' }}>
              {getInitials(user.display_name)}
            </div>
            <div className="user-meta">
              <span className="user-name">{user.display_name}</span>
              <span className="user-role">{user.role}</span>
            </div>
          </div>
          <button
            id="logout-btn"
            className="btn btn-ghost btn-icon"
            type="button"
            onClick={onLogout}
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      <nav className="mobile-nav" aria-label="Mobile navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`mobile-nav-btn ${isActive ? 'active' : ''}`}
              onClick={() => onSelectTab(item.id)}
            >
              <Icon size={19} />
              <span>{item.label.split(' ')[0]}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
