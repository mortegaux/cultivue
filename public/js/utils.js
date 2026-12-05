import { state } from './state.js';
import { getTz } from './units.js';

// === Screen reader announcer ===
function announce(msg) {
  const el = document.getElementById('sr-announcer');
  if (el) { el.textContent = ''; requestAnimationFrame(() => { el.textContent = msg; }); }
}

// === Toast notification ===
function toast(message, type = 'success') {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const t = document.createElement('div');
  t.className = `toast toast-${type}`;
  t.setAttribute('role', 'alert');
  t.textContent = message;
  container.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 3000);
}


function getGardenType(id) { return state.gardenTypes.find(t => t.id === id); }

function getGardenTypeDisplay(garden) {
  if (garden.garden_type_id) {
    const gt = getGardenType(garden.garden_type_id);
    return gt ? gt.display_name : garden.garden_type_id;
  }
  return SYSTEM_TYPES[garden.system_type] || garden.system_type || 'Unknown';
}

function getGardenCategory(garden) {
  if (garden.garden_type_id) {
    const gt = getGardenType(garden.garden_type_id);
    return gt ? gt.category : 'hydroponic';
  }
  return 'hydroponic';
}

const CATEGORY_ICONS = { hydroponic: 'water_drop', soil: 'psychiatry', container: 'potted_plant', aquaponics: 'phishing' };
const CATEGORY_COLORS = { hydroponic: 'blue', soil: 'green', container: 'amber', aquaponics: 'purple' };


// === Utility ===
function esc(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Today's date as YYYY-MM-DD in the *configured* timezone (browser-local when
// unset). (new Date().toISOString() is UTC — after 7pm Central it returns
// tomorrow's date.)
function todayLocal() {
  const tz = getTz();
  if (tz) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
}

function formatDate(iso) {
  if (!iso) return '--';
  // Date-only values (YYYY-MM-DD) are calendar dates: format the components
  // directly so timezone conversion can never shift the day.
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[+m[2] - 1]} ${+m[3]}, ${m[1]}`;
  }
  const tz = getTz();
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', ...(tz ? { timeZone: tz } : {}) });
}

// Extract YYYY-MM-DD from a stored date for <input type="date"> prefill.
function toDateInputValue(iso) {
  if (!iso) return '';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
}

// A task is overdue when its due *date* is before today — a task due today
// is not overdue.
function isOverdueDate(dateStr) {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return false;
  return `${m[1]}-${m[2]}-${m[3]}` < todayLocal();
}

function formatDateTime(iso) {
  if (!iso) return '--';
  const tz = getTz();
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', ...(tz ? { timeZone: tz } : {}) });
}

function timeGreeting() {
  const tz = getTz();
  const h = tz
    ? Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hour12: false }).format(new Date()))
    : new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function daysAgo(iso) { return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000); }

function getSeasonContext() {
  const now = new Date();
  const month = now.getMonth(); // 0-11
  const day = now.getDate();
  const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];

  // Northern Hemisphere seasons
  let season, seasonStart;
  if (month < 2 || (month === 2 && day < 20)) { season = 'Winter'; seasonStart = new Date(month < 2 ? now.getFullYear() - 1 : now.getFullYear(), 11, 21); }
  else if (month < 5 || (month === 5 && day < 21)) { season = 'Spring'; seasonStart = new Date(now.getFullYear(), 2, 20); }
  else if (month < 8 || (month === 8 && day < 22)) { season = 'Summer'; seasonStart = new Date(now.getFullYear(), 5, 21); }
  else if (month < 11 || (month === 11 && day < 21)) { season = 'Autumn'; seasonStart = new Date(now.getFullYear(), 8, 22); }
  else { season = 'Winter'; seasonStart = new Date(now.getFullYear(), 11, 21); }

  const dayOfSeason = Math.floor((now - seasonStart) / 86400000) + 1;
  const part = day <= 10 ? 'Early' : day <= 20 ? 'Mid' : 'Late';
  return `${part} ${months[month]} · Day ${dayOfSeason} of ${season}`;
}

function computeGardenHealthStatus(latestLog, metrics) {
  if (!latestLog || !latestLog.metric_data) return 'none';
  const md = latestLog.metric_data;
  let worst = 'good';
  let hasAny = false;
  for (const m of metrics) {
    const val = md[m.id] ?? null;
    if (val == null || m.ideal_min == null || m.ideal_max == null) continue;
    hasAny = true;
    if (val < m.ideal_min || val > m.ideal_max) {
      if (val >= m.ideal_min * 0.8 && val <= m.ideal_max * 1.2) { if (worst === 'good') worst = 'warn'; }
      else return 'bad';
    }
  }
  return hasAny ? worst : 'none';
}

const SYSTEM_TYPES = {
  dwc: 'Deep Water Culture (DWC)', kratky: 'Kratky', nft: 'NFT (Nutrient Film Technique)',
  ebbAndFlow: 'Ebb & Flow', aeroponics: 'Aeroponics', drip: 'Drip System'
};

const PLANT_TYPES = ['vegetables', 'fruits', 'herbs', 'cannabis', 'flowers', 'houseplant', 'other'];
const GROWTH_STAGES = ['seed', 'germination', 'seedling', 'vegetative', 'flowering', 'fruiting', 'harvest'];
const HOUSEPLANT_STAGES = ['acquired', 'acclimating', 'established', 'thriving'];
const ALL_STAGES = [...GROWTH_STAGES, ...HOUSEPLANT_STAGES];
function stagesForType(plantType) {
  return plantType === 'houseplant' ? HOUSEPLANT_STAGES : GROWTH_STAGES;
}
const STAGE_COLORS = { seed: 'gray', germination: 'purple', seedling: 'blue', vegetative: 'green', flowering: 'amber', fruiting: 'red', harvest: 'green', acquired: 'blue', acclimating: 'amber', established: 'green', thriving: 'green' };
const STAGE_LABELS = {
  seed: 'Seed',
  germination: 'Germination',
  seedling: 'Seedling',
  vegetative: 'Vegetative',
  flowering: 'Flowering',
  fruiting: 'Fruiting',
  harvest: 'Harvest',
  acquired: 'Acquired',
  acclimating: 'Acclimating',
  established: 'Established',
  thriving: 'Thriving'
};
function formatStage(stage) {
  if (!stage) return '';
  return STAGE_LABELS[stage] || (stage.charAt(0).toUpperCase() + stage.slice(1));
}
const PLANT_TYPE_LABELS = {
  vegetables: 'Vegetables',
  fruits: 'Fruits',
  herbs: 'Herbs',
  cannabis: 'Cannabis',
  flowers: 'Flowers',
  houseplant: 'Houseplant',
  other: 'Other'
};
function formatPlantType(type) {
  if (!type) return '';
  return PLANT_TYPE_LABELS[type] || (type.charAt(0).toUpperCase() + type.slice(1));
}
const PLANT_ICONS = { vegetables: 'nutrition', fruits: 'local_florist', herbs: 'spa', cannabis: 'grass', flowers: 'filter_vintage', houseplant: 'potted_plant', other: 'eco' };


async function getAvailableMetrics(garden) {
  if (garden.garden_type_id) {
    try {
      return await API.getGardenTypeMetrics(garden.garden_type_id);
    } catch { /* fall through */ }
  }
  // Default hydroponic metrics
  return [
    { id: 'ph', name: 'pH', unit_metric: '', unit_imperial: '', ideal_min: 5.5, ideal_max: 6.5 },
    { id: 'ppm', name: 'PPM', unit_metric: 'ppm', unit_imperial: 'ppm', ideal_min: 800, ideal_max: 1500 },
    { id: 'water_temp', name: 'Water Temp', unit_metric: '°C', unit_imperial: '°F', ideal_min: 18, ideal_max: 24 },
  ];
}


function getSeedName(seedId) {
  if (!seedId) return null;
  const seed = state.seeds.find(s => s.id === seedId);
  return seed ? seed.name : null;
}

// Month range check that supports year wrap-around windows where the end
// month is before the start month (e.g., Oct-Feb winter harvest: start=10, end=2).
function monthInRange(m, start, end) {
  if (start == null || end == null) return false;
  if (start <= end) return m >= start && m <= end;
  return m >= start || m <= end;
}

// Make a non-semantic element keyboard-operable as a button: role, tabindex,
// and Enter/Space activation. Use for click-only <div>/<tr> elements that
// can't easily become real <button>s (e.g., rows containing nested buttons).
function makeKeyboardButton(el) {
  el.setAttribute('role', 'button');
  el.setAttribute('tabindex', '0');
  el.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); }
  });
}

// Helper: Build pre-populated plant data from a calendar crop and month
function buildInitialPlantData(crop, month) {
  if (!crop) return {};
  const currentMonth = new Date().getMonth() + 1;
  const m = month || currentMonth;

  const name = crop.name || '';
  const species = crop.name || '';

  // Map category to plant_type: 'vegetable' -> 'vegetables', 'herb' -> 'herbs', etc.
  const cat = (crop.category || '').toLowerCase();
  let plant_type;
  if (cat === 'vegetable') plant_type = 'vegetables';
  else if (cat === 'herb') plant_type = 'herbs';
  else if (cat === 'fruit') plant_type = 'fruits';
  else if (cat === 'flower') plant_type = 'flowers';
  else if (cat === 'cannabis') plant_type = 'cannabis';
  else if (cat === 'houseplant') plant_type = 'houseplant';
  else plant_type = 'other';

  // Growth Stage: determine by activity in clicked month, or current month
  let current_stage = cat === 'houseplant' ? 'acquired' : 'seed';
  if (monthInRange(m, crop.transplant_start, crop.transplant_end)) {
    current_stage = 'seedling';
  } else if (monthInRange(m, crop.harvest_start, crop.harvest_end)) {
    current_stage = 'harvest';
  } else if (monthInRange(m, crop.sow_indoor_start, crop.sow_indoor_end) ||
             monthInRange(m, crop.sow_outdoor_start, crop.sow_outdoor_end)) {
    current_stage = 'seed';
  } else if (monthInRange(currentMonth, crop.transplant_start, crop.transplant_end)) {
    current_stage = 'seedling';
  } else if (monthInRange(currentMonth, crop.harvest_start, crop.harvest_end)) {
    current_stage = 'harvest';
  }

  // Seeded Date: today if current month, else 1st of clicked month in current year
  let seeded_date = todayLocal();
  if (month && month !== currentMonth) {
    const year = new Date().getFullYear();
    seeded_date = `${year}-${String(month).padStart(2, '0')}-01`;
  }

  // Notes: include crop growing notes and days to maturity
  let notes = crop.notes ? crop.notes.trim() : '';
  if (crop.days_to_maturity_min) {
    const maturity = `Days to maturity: ${crop.days_to_maturity_min}${crop.days_to_maturity_max ? '–' + crop.days_to_maturity_max : ''} days.`;
    notes = notes ? `${notes}\n${maturity}` : maturity;
  }

  // Seed matching from user's inventory
  let seed_id = '';
  if (state.seeds && state.seeds.length) {
    const cName = name.toLowerCase().trim();
    let found = state.seeds.find(s => s.name && s.name.toLowerCase().trim() === cName);
    if (!found) found = state.seeds.find(s => s.variety && s.variety.toLowerCase().trim() === cName);
    if (!found) {
      found = state.seeds.find(s => {
        const sName = (s.name || '').toLowerCase();
        const vName = (s.variety || '').toLowerCase();
        return sName.includes(cName) || cName.includes(sName) || vName.includes(cName) || cName.includes(vName);
      });
    }
    if (found) seed_id = found.id;
  }

  return {
    name,
    species,
    plant_type,
    current_stage,
    seeded_date,
    notes,
    seed_id,
    garden_id: state.selectedGardenId || (state.gardens[0]?.id)
  };
}


export { announce, toast, getGardenType, getGardenTypeDisplay, getGardenCategory, CATEGORY_ICONS, CATEGORY_COLORS, esc, todayLocal, formatDate, toDateInputValue, isOverdueDate, formatDateTime, timeGreeting, daysAgo, getSeasonContext, computeGardenHealthStatus, SYSTEM_TYPES, PLANT_TYPES, GROWTH_STAGES, HOUSEPLANT_STAGES, ALL_STAGES, stagesForType, STAGE_COLORS, STAGE_LABELS, formatStage, PLANT_TYPE_LABELS, formatPlantType, PLANT_ICONS, getAvailableMetrics, getSeedName, monthInRange, makeKeyboardButton, buildInitialPlantData };
