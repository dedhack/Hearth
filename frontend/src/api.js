const TOKEN_STORAGE_KEY = 'hearth_auth_token';

export function getStoredToken() {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function request(path, { method = 'GET', body, raw = false } = {}) {
  const headers = {};
  const token = getStoredToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });

  if (res.status === 401) {
    setStoredToken(null);
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errData = await res.json();
      if (typeof errData.detail === 'string') {
        message = errData.detail;
      } else if (Array.isArray(errData.detail) && errData.detail.length > 0) {
        message = errData.detail[0].msg || message;
      }
    } catch {
      // ignore non-json error bodies
    }
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }

  if (res.status === 204) return null;
  if (raw) return res;
  return res.json();
}

export const api = {
  // Auth & Members
  authStatus: () => request('/api/auth/status'),
  setup: (data) => request('/api/auth/setup', { method: 'POST', body: data }),
  login: (data) => request('/api/auth/login', { method: 'POST', body: data }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  me: () => request('/api/auth/me'),
  updateMe: (data) => request('/api/auth/me', { method: 'PATCH', body: data }),
  listMembers: () => request('/api/auth/members'),
  createMember: (data) => request('/api/auth/members', { method: 'POST', body: data }),
  deleteMember: (id) => request(`/api/auth/members/${id}`, { method: 'DELETE' }),

  // Inventory & Taxonomy
  summary: () => request('/api/inventory/summary'),
  meta: () => request('/api/inventory/meta'),
  listItems: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/inventory/items${suffix}`);
  },
  createItem: (data) => request('/api/inventory/items', { method: 'POST', body: data }),
  updateItem: (id, data) => request(`/api/inventory/items/${id}`, { method: 'PATCH', body: data }),
  adjustItem: (id, delta) => request(`/api/inventory/items/${id}/adjust`, { method: 'POST', body: { delta } }),
  deleteItem: (id) => request(`/api/inventory/items/${id}`, { method: 'DELETE' }),
  lookupBarcode: (code) => request(`/api/inventory/barcode/${encodeURIComponent(code)}`),
  activity: (limit = 50) => request(`/api/inventory/activity?limit=${limit}`),

  createCategory: (data) => request('/api/inventory/categories', { method: 'POST', body: data }),
  deleteCategory: (id) => request(`/api/inventory/categories/${id}`, { method: 'DELETE' }),
  createLocation: (name) => request('/api/inventory/locations', { method: 'POST', body: { name } }),
  deleteLocation: (id) => request(`/api/inventory/locations/${id}`, { method: 'DELETE' }),
  createStore: (name) => request('/api/inventory/stores', { method: 'POST', body: { name } }),
  deleteStore: (id) => request(`/api/inventory/stores/${id}`, { method: 'DELETE' }),

  // Shopping & Spend
  shoppingList: (storeId) => {
    const suffix = storeId ? `?store_id=${storeId}` : '';
    return request(`/api/shopping${suffix}`);
  },
  spendSummary: () => request('/api/shopping/spend-summary'),
  addShoppingExtra: (data) => request('/api/shopping/extras', { method: 'POST', body: data }),
  toggleShoppingExtra: (id) => request(`/api/shopping/extras/${id}/toggle`, { method: 'PATCH' }),
  deleteShoppingExtra: (id) => request(`/api/shopping/extras/${id}`, { method: 'DELETE' }),
  purchaseItem: (id, data = {}) => request(`/api/shopping/purchase/${id}`, { method: 'POST', body: data }),
  batchPurchase: (entries) => request('/api/shopping/batch-purchase', { method: 'POST', body: { entries } }),

  // Chores & Maintenance
  listChores: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/chores${suffix}`);
  },
  choresSummary: () => request('/api/chores/summary'),
  createChore: (data) => request('/api/chores', { method: 'POST', body: data }),
  updateChore: (id, data) => request(`/api/chores/${id}`, { method: 'PATCH', body: data }),
  deleteChore: (id) => request(`/api/chores/${id}`, { method: 'DELETE' }),
  completeChore: (id) => request(`/api/chores/${id}/complete`, { method: 'POST' }),

  // Backup
  downloadBackup: async (format) => {
    const res = await request(`/api/backup/${format}`, { raw: true });
    const blob = await res.blob();
    const disposition = res.headers.get('content-disposition') || '';
    const match = disposition.match(/filename="([^"]+)"/);
    const filename = match ? match[1] : `hearth-backup.${format}`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
  importBackupJson: (data) => request('/api/backup/json', { method: 'POST', body: data }),
};
