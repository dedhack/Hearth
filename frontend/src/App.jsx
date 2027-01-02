import { useCallback, useEffect, useState } from 'react';
import { api, setStoredToken } from './api';
import AuthScreen from './components/AuthScreen';
import BarcodeScannerModal from './components/BarcodeScannerModal';
import ChoresView from './components/ChoresView';
import ExpiringView from './components/ExpiringView';
import InventoryView from './components/InventoryView';
import ItemModal from './components/ItemModal';
import SettingsView from './components/SettingsView';
import ShoppingView from './components/ShoppingView';
import Sidebar from './components/Sidebar';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [initialized, setInitialized] = useState(false);
  const [user, setUser] = useState(null);

  const [activeTab, setActiveTab] = useState('inventory');
  const [meta, setMeta] = useState({ categories: [], locations: [], stores: [] });
  const [summary, setSummary] = useState(null);
  const [items, setItems] = useState([]);
  const [allItemsForExpiry, setAllItemsForExpiry] = useState([]);
  const [shoppingData, setShoppingData] = useState({
    inventory_items: [],
    extra_items: [],
    total_needed: 0,
    estimated_total: 0,
    store_totals: {},
  });
  const [spendSummary, setSpendSummary] = useState({
    total_30d: 0,
    purchase_count_30d: 0,
    by_store: [],
    recent_purchases: [],
  });
  const [chores, setChores] = useState([]);
  const [choresSummary, setChoresSummary] = useState({
    total: 0,
    overdue: 0,
    due_today: 0,
    upcoming: 0,
  });
  const [activity, setActivity] = useState([]);
  const [members, setMembers] = useState([]);

  const [filters, setFilters] = useState({
    search: '',
    category_id: '',
    location_id: '',
    store_id: '',
    status_filter: '',
    sort: 'name',
  });
  const [choreFilters, setChoreFilters] = useState({
    status_filter: '',
    assigned_to: '',
  });
  const [shoppingStoreId, setShoppingStoreId] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [itemPrefill, setItemPrefill] = useState(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [toast, setToast] = useState('');

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => {
      setToast((current) => (current === msg ? '' : current));
    }, 2800);
  }, []);

  // Boot: check setup status and restore session
  useEffect(() => {
    let active = true;
    async function boot() {
      try {
        const st = await api.authStatus();
        if (!active) return;
        setInitialized(st.initialized);
        if (st.initialized) {
          try {
            const me = await api.me();
            if (active) setUser(me);
          } catch {
            // not signed in yet
          }
        }
      } finally {
        if (active) setBooting(false);
      }
    }
    boot();
    return () => {
      active = false;
    };
  }, []);

  const refreshCore = useCallback(async () => {
    if (!user) return;
    const [
      metaRes,
      summaryRes,
      allItemsRes,
      shoppingRes,
      spendRes,
      choresSummaryRes,
      activityRes,
      membersRes,
    ] = await Promise.all([
      api.meta(),
      api.summary(),
      api.listItems({ sort: 'expiry' }),
      api.shoppingList(shoppingStoreId || undefined),
      api.spendSummary().catch(() => ({
        total_30d: 0,
        purchase_count_30d: 0,
        by_store: [],
        recent_purchases: [],
      })),
      api.choresSummary().catch(() => ({
        total: 0,
        overdue: 0,
        due_today: 0,
        upcoming: 0,
      })),
      api.activity(50),
      api.listMembers(),
    ]);
    setMeta(metaRes);
    setSummary(summaryRes);
    setAllItemsForExpiry(allItemsRes);
    setShoppingData(shoppingRes);
    setSpendSummary(spendRes);
    setChoresSummary(choresSummaryRes);
    setActivity(activityRes);
    setMembers(membersRes);
  }, [user, shoppingStoreId]);

  const refreshFilteredItems = useCallback(async () => {
    if (!user) return;
    const list = await api.listItems(filters);
    setItems(list);
  }, [user, filters]);

  const refreshChores = useCallback(async () => {
    if (!user) return;
    const list = await api.listChores(choreFilters).catch(() => []);
    setChores(list);
  }, [user, choreFilters]);

  const refreshAll = useCallback(async () => {
    await Promise.all([refreshCore(), refreshFilteredItems(), refreshChores()]);
  }, [refreshCore, refreshFilteredItems, refreshChores]);

  useEffect(() => {
    if (user) {
      refreshCore().catch(() => {});
    }
  }, [user, refreshCore]);

  useEffect(() => {
    if (user) {
      refreshFilteredItems().catch(() => {});
    }
  }, [user, refreshFilteredItems]);

  useEffect(() => {
    if (user) {
      refreshChores().catch(() => {});
    }
  }, [user, refreshChores]);

  function handleFilterChange(patch) {
    setFilters((prev) => ({ ...prev, ...patch }));
  }

  function handleChoreFilterChange(patch) {
    setChoreFilters((prev) => ({ ...prev, ...patch }));
  }

  async function handleLogout() {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setStoredToken(null);
    setUser(null);
  }

  async function handleSaveItem(payload, itemId) {
    if (itemId) {
      await api.updateItem(itemId, payload);
      showToast(`Updated ${payload.name}`);
    } else {
      await api.createItem(payload);
      showToast(`Added ${payload.name}`);
    }
    setModalOpen(false);
    setEditingItem(null);
    setItemPrefill(null);
    await refreshAll();
  }

  async function handleCreateFromScan(payload) {
    const created = await api.createItem(payload);
    showToast(`Saved "${created.name}" to inventory`);
    await refreshAll();
    return created;
  }

  async function handleDeleteItem(item) {
    await api.deleteItem(item.id);
    setModalOpen(false);
    setEditingItem(null);
    setItemPrefill(null);
    showToast(`Deleted ${item.name}`);
    await refreshAll();
  }

  async function handleAdjustStock(item, delta) {
    const updated = await api.adjustItem(item.id, delta);
    showToast(`${delta > 0 ? '+' : ''}${delta} ${item.name} (${updated.quantity} ${updated.unit})`);
    await refreshAll();
    return updated;
  }

  async function handleToggleShoppingPin(item) {
    const nextPin = !item.force_shopping;
    await api.updateItem(item.id, { force_shopping: nextPin });
    showToast(nextPin ? `Pinned ${item.name} to Shopping Plan` : `Unpinned ${item.name}`);
    await refreshAll();
  }

  async function handleAddExtra(payload) {
    await api.addShoppingExtra(payload);
    showToast(`Added ${payload.name} to Shopping Plan`);
    await refreshAll();
  }

  async function handleToggleExtra(id) {
    await api.toggleShoppingExtra(id);
    await refreshAll();
  }

  async function handleDeleteExtra(id) {
    await api.deleteShoppingExtra(id);
    await refreshAll();
  }

  async function handlePurchaseItem(itemId, payload) {
    const updated = await api.purchaseItem(itemId, payload);
    showToast(`Restocked ${updated.name} (${updated.quantity} ${updated.unit})`);
    await refreshAll();
  }

  async function handleBatchPurchase(entries) {
    const res = await api.batchPurchase(entries);
    const total = res.restocked_count + res.completed_extras_count;
    showToast(`Completed ${total} shopping item${total === 1 ? '' : 's'}`);
    await refreshAll();
  }

  async function handleCreateChore(payload) {
    await api.createChore(payload);
    showToast(`Added chore "${payload.title}"`);
    await refreshAll();
  }

  async function handleUpdateChore(id, payload) {
    await api.updateChore(id, payload);
    showToast(`Updated "${payload.title}"`);
    await refreshAll();
  }

  async function handleDeleteChore(chore) {
    await api.deleteChore(chore.id);
    showToast(`Deleted "${chore.title}"`);
    await refreshAll();
  }

  async function handleCompleteChore(chore) {
    const updated = await api.completeChore(chore.id);
    if (updated?.due_date && updated?.frequency_days) {
      showToast(`Completed "${chore.title}" — next due ${updated.due_date}`);
    } else {
      showToast(`Completed "${chore.title}"`);
    }
    await refreshAll();
  }

  if (booting) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: 'var(--ink-secondary)' }}>
        Loading Hearth...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        initialized={initialized}
        onAuthenticated={(authenticatedUser) => {
          setInitialized(true);
          setUser(authenticatedUser);
        }}
      />
    );
  }

  return (
    <div className="app-shell">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        user={user}
        summary={summary}
        choresSummary={choresSummary}
        onLogout={handleLogout}
      />

      <main className="main-content">
        {activeTab === 'inventory' && (
          <InventoryView
            items={items}
            meta={meta}
            summary={summary}
            filters={filters}
            onFilterChange={handleFilterChange}
            onScanClick={() => setScannerOpen(true)}
            onAddClick={() => {
              setEditingItem(null);
              setItemPrefill(null);
              setModalOpen(true);
            }}
            onEditClick={(item) => {
              setEditingItem(item);
              setItemPrefill(null);
              setModalOpen(true);
            }}
            onAdjustStock={handleAdjustStock}
            onToggleShoppingPin={handleToggleShoppingPin}
            onOpenShopping={() => setActiveTab('shopping')}
          />
        )}

        {activeTab === 'shopping' && (
          <ShoppingView
            shoppingData={shoppingData}
            spendSummary={spendSummary}
            meta={meta}
            selectedStoreId={shoppingStoreId}
            onSelectStore={setShoppingStoreId}
            onAddExtra={handleAddExtra}
            onToggleExtra={handleToggleExtra}
            onDeleteExtra={handleDeleteExtra}
            onPurchaseItem={handlePurchaseItem}
            onBatchPurchase={handleBatchPurchase}
            onToast={showToast}
          />
        )}

        {activeTab === 'chores' && (
          <ChoresView
            chores={chores}
            choresSummary={choresSummary}
            members={members}
            choreFilters={choreFilters}
            onFilterChange={handleChoreFilterChange}
            onCreateChore={handleCreateChore}
            onUpdateChore={handleUpdateChore}
            onDeleteChore={handleDeleteChore}
            onCompleteChore={handleCompleteChore}
          />
        )}

        {activeTab === 'expiring' && (
          <ExpiringView
            items={allItemsForExpiry}
            activity={activity}
            onEditItem={(item) => {
              setEditingItem(item);
              setItemPrefill(null);
              setModalOpen(true);
            }}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            user={user}
            members={members}
            meta={meta}
            onRefreshAll={refreshAll}
            onUserUpdated={setUser}
            onToast={showToast}
          />
        )}
      </main>

      {modalOpen && (
        <ItemModal
          item={editingItem}
          prefill={itemPrefill}
          meta={meta}
          onClose={() => {
            setModalOpen(false);
            setEditingItem(null);
            setItemPrefill(null);
          }}
          onSave={handleSaveItem}
          onDelete={handleDeleteItem}
        />
      )}

      {scannerOpen && (
        <BarcodeScannerModal
          meta={meta}
          mode="inventory"
          onClose={() => setScannerOpen(false)}
          onSaveNewItem={handleCreateFromScan}
          onAdjustExisting={handleAdjustStock}
          onEditExisting={(item) => {
            setScannerOpen(false);
            setEditingItem(item);
            setItemPrefill(null);
            setModalOpen(true);
          }}
          onOpenFullForm={(prefillData) => {
            setScannerOpen(false);
            setEditingItem(null);
            setItemPrefill(prefillData);
            setModalOpen(true);
          }}
        />
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
