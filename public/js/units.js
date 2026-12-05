import { state } from './state.js';

// === Unit system & timezone display helpers ===
// Canonical storage: SQLite holds metric units (°C, cm, L, ...). Conversion
// happens ONLY at display and form-input boundaries, never in storage.

function isImperial() {
  return state.settings?.default_units === 'imperial';
}

// Configured IANA timezone, validated; undefined falls back to browser-local.
function getTz() {
  const tz = state.settings?.timezone;
  if (!tz || typeof tz !== 'string') return undefined;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return undefined;
  }
}

// Convert a value between units. Temperature is affine; length/volume are
// linear. Unknown unit pairs pass through unchanged (display as-is).
function convertValue(value, fromUnit, toUnit) {
  if (value == null || Number.isNaN(Number(value))) return value;
  const v = Number(value);
  const f = String(fromUnit || '').trim();
  const t = String(toUnit || '').trim();
  if (!f || !t || f === t) return v;

  // Temperature (affine)
  const norm = u => u.replace('°', '').toUpperCase();
  const temps = ['C', 'F'];
  if (temps.includes(norm(f)) && temps.includes(norm(t))) {
    const c = norm(f) === 'C' ? v : (v - 32) * 5 / 9;
    return norm(t) === 'C' ? c : c * 9 / 5 + 32;
  }

  // Length (linear, factor relative to cm)
  const len = { cm: 1, mm: 0.1, m: 100, in: 2.54, ft: 30.48 };
  if (len[f.toLowerCase()] && len[t.toLowerCase()]) return v * len[f.toLowerCase()] / len[t.toLowerCase()];

  // Volume (linear, factor relative to L)
  const vol = { l: 1, ml: 0.001, gal: 3.785411784, 'fl oz': 0.0295735295625 };
  const fl = u => u.toLowerCase();
  if (vol[fl(f)] && vol[fl(t)]) return v * vol[fl(f)] / vol[fl(t)];

  return v;
}

// Display unit label for a metric definition under the active unit system.
function displayUnit(metricDef) {
  if (!metricDef) return '';
  return isImperial() ? (metricDef.unit_imperial || metricDef.unit_metric || '') : (metricDef.unit_metric || '');
}

// Canonical (stored) value -> display value.
function toDisplayValue(value, metricDef) {
  if (!metricDef || value == null) return value;
  return convertValue(value, metricDef.unit_metric, displayUnit(metricDef));
}

// Convert to display units and round to the metric's decimal places
// (Number() drops trailing zeros). Non-numeric values pass through.
function toDisplayNumber(value, metricDef) {
  const v = toDisplayValue(value, metricDef);
  if (typeof v !== 'number' || Number.isNaN(v)) return v;
  const dp = metricDef?.decimal_places;
  return dp != null ? Number(v.toFixed(dp)) : v;
}

// Value entered in display units -> canonical value for storage (round-trip
// partner of toDisplayValue).
function toCanonicalValue(value, metricDef) {
  if (!metricDef || value == null) return value;
  return convertValue(value, displayUnit(metricDef), metricDef.unit_metric);
}

// Format a metric value for display: converted, rounded to the metric's
// decimal places, with its display unit label.
function formatMetricValue(value, metricDef) {
  if (value == null || value === '') return '--';
  const v = toDisplayValue(Number(value), metricDef);
  if (typeof v !== 'number' || Number.isNaN(v)) return String(value);
  const dp = metricDef?.decimal_places;
  const num = dp != null ? v.toFixed(dp) : String(v);
  const unit = displayUnit(metricDef);
  return `${num}${unit ? ' ' + unit : ''}`;
}

export { isImperial, getTz, convertValue, displayUnit, toDisplayValue, toDisplayNumber, toCanonicalValue, formatMetricValue };