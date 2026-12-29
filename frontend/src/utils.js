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
