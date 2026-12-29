import {
  CalendarClock,
  ClipboardCheck,
  Home,
  LogOut,
  Package,
  Settings,
  ShoppingCart,
} from 'lucide-react';
import { getInitials } from '../utils';

const NAV_ITEMS = [
  { id: 'inventory', label: 'Inventory', mobileLabel: 'Inventory', title: 'Household Inventory', icon: Package },
  { id: 'shopping', label: 'Shopping Plan', mobileLabel: 'Shopping', title: 'Shopping Plan', icon: ShoppingCart },
  { id: 'chores', label: 'Chores & Tasks', mobileLabel: 'Chores', title: 'Chores & Tasks', icon: ClipboardCheck },
  { id: 'expiring', label: 'Expiring & Log', mobileLabel: 'Expiring', title: 'Expiring & Activity', icon: CalendarClock },
  { id: 'settings', label: 'Settings', mobileLabel: 'Settings', title: 'Settings', icon: Settings },
];

export default function Sidebar({ activeTab, onSelectTab, user, summary, choresSummary, onLogout }) {
  const expiringCount = (summary?.expired || 0) + (summary?.expiring_soon || 0);
  const toBuyCount = summary?.to_buy_count || 0;
  const overdueChores = summary?.overdue_chores ?? choresSummary?.overdue ?? 0;
  const dueTodayChores = summary?.due_today_chores ?? choresSummary?.due_today ?? 0;
  const choresDueCount = overdueChores + dueTodayChores;

  const activeNavItem = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  function getBadgeInfo(itemId) {
    if (itemId === 'shopping' && toBuyCount > 0) {
      return { count: toBuyCount, tone: '' };
    }
    if (itemId === 'chores' && choresDueCount > 0) {
      return { count: choresDueCount, tone: overdueChores > 0 ? 'danger' : 'warn' };
    }
    if (itemId === 'expiring' && expiringCount > 0) {
      return { count: expiringCount, tone: (summary?.expired || 0) > 0 ? 'danger' : 'warn' };
    }
    return null;
  }

  return (
    <>
      <header className="mobile-topbar">
        <div className="mobile-topbar-left">
          <div className="brand-mark">
            <Home size={17} />
          </div>
          <div className="mobile-topbar-title">
            <span className="mobile-topbar-brand">Hearth</span>
            <span className="mobile-topbar-section">{activeNavItem.title}</span>
          </div>
        </div>
        <div className="mobile-topbar-right">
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
            <LogOut size={17} />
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
            <div className="nav-section-label">Household Hub</div>
            <div className="nav-list">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                const badge = getBadgeInfo(item.id);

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
                    {badge !== null && (
                      <span className={`nav-badge ${badge.tone}`}>{badge.count}</span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="sidebar-modules-hint">
              Self-hosted home hub — inventory, shopping plans, chores &amp; maintenance right on your NAS.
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
          const badge = getBadgeInfo(item.id);
          return (
            <button
              key={item.id}
              id={`mobile-nav-${item.id}`}
              type="button"
              className={`mobile-nav-btn ${isActive ? 'active' : ''}`}
              onClick={() => onSelectTab(item.id)}
            >
              <span className="mobile-nav-icon-wrap">
                <Icon size={19} strokeWidth={isActive ? 2.25 : 1.9} />
                {badge !== null && (
                  <span className={`mobile-nav-badge ${badge.tone}`}>
                    {badge.count > 99 ? '99+' : badge.count}
                  </span>
                )}
              </span>
              <span className="mobile-nav-label">{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
