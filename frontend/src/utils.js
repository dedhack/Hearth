export function formatQty(val) {
  const num = Number(val);
  if (Number.isNaN(num)) return '0';
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(2)));
}

export function getInitials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatRelativeTime(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (Number.isNaN(diffSec)) return '';
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatExpiryLabel(item) {
  if (!item.expiry_date || item.days_until_expiry === null || item.days_until_expiry === undefined) {
    return null;
  }
  const d = item.days_until_expiry;
  if (d < 0) return `Expired ${Math.abs(d)}d ago`;
  if (d === 0) return 'Expires today';
  if (d === 1) return 'Expires tomorrow';
  if (d <= 30) return `Expires in ${d}d`;
  return `Exp ${item.expiry_date}`;
}

export function formatCurrency(val) {
  if (val === null || val === undefined || val === '') return '';
  const num = Number(val);
  if (Number.isNaN(num)) return '';
  return `$${num.toFixed(2)}`;
}

export function formatChoreDueLabel(chore) {
  if (!chore.due_date || chore.days_until_due === null || chore.days_until_due === undefined) {
    return null;
  }
  const d = chore.days_until_due;
  if (d < 0) return `Overdue ${Math.abs(d)}d`;
  if (d === 0) return 'Due today';
  if (d === 1) return 'Due tomorrow';
  if (d <= 30) return `Due in ${d}d`;
  return `Due ${chore.due_date}`;
}

export function formatRecurrence(days) {
  if (!days || Number(days) <= 0) return 'One-time';
  const n = Number(days);
  if (n === 1) return 'Daily';
  if (n === 7) return 'Weekly';
  if (n === 14) return 'Bi-weekly';
  if (n === 30) return 'Monthly';
  if (n === 90) return 'Quarterly';
  return `Every ${n}d`;
}

export function getTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const CHORE_CATEGORIES = [
  'Cleaning',
  'Baby Care',
  'Maintenance',
  'Laundry',
  'Kitchen',
  'Outdoors',
  'Other',
];

export const CHORE_FREQUENCY_PRESETS = [
  { label: 'Daily (1 day)', value: '1' },
  { label: 'Weekly (7 days)', value: '7' },
  { label: 'Bi-weekly (14 days)', value: '14' },
  { label: 'Monthly (30 days)', value: '30' },
  { label: 'Quarterly (90 days)', value: '90' },
  { label: 'Custom interval...', value: 'custom' },
  { label: 'One-time task', value: 'none' },
];

export const AVATAR_COLORS = [
  '#2D6A54',
  '#B66A43',
  '#3B6E8C',
  '#8A5E4B',
  '#6B5B8C',
  '#B24A42',
  '#5A7A42',
];

export const COMMON_UNITS = [
  'pcs',
  'packs',
  'bottles',
  'boxes',
  'rolls',
  'tins',
  'bags',
  'tubs',
  'cartons',
  'cans',
  'jugs',
  'tubes',
  'kg',
  'L',
];
