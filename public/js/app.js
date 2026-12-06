import { state, SECONDARY_PAGES } from './state.js';
import { showSetupWizard, showChangePassword, showAuth } from './pages/auth.js';
import { showMoreSheet, closeModal, closeDrawer, closeMoreSheet } from './components/overlays.js';
import { announce, esc, toast } from './utils.js';
import { renderDashboard } from './pages/dashboard.js';
import { renderGardensPage, renderGardenDetailPage } from './pages/gardens.js';
import { renderLocationsPage } from './pages/locations.js';
import { renderLogs } from './pages/logs.js';
import { renderTasks } from './pages/tasks.js';
import { renderPlants } from './pages/plants.js';
import { renderSeeds } from './pages/seeds.js';
import { renderCalendarPage } from './pages/calendar.js';
import { renderDevicesPage } from './pages/devices.js';
import { renderSettings } from './pages/settings.js';

function getSelectedGarden() {
  return state.gardens.find(g => g.id === state.selectedGardenId) || null;
}

// === Init ===
document.addEventListener('DOMContentLoaded', async () => {
  applyTheme(state.theme);
  applyAccent(state.accent);
  await checkAuth();
});

async function checkAuth() {
  try {
    const setupStatus = await API.setupStatus();
    if (setupStatus.needs_setup) {
      showSetupWizard();
      return;
    }
    const result = await API.me();
    if (result.user) {
      state.user = result.user;
      if (state.user.must_change_password) {
        showChangePassword(true);
        return;
      }
      await enterApp();
    } else {
      showAuth();
    }
  } catch {
    showAuth();
  }
}

async function enterApp() {
  document.getElementById('authScreen').hidden = true;
  document.getElementById('appLayout').hidden = false;
  setupNav();
  renderUserBadge();
  try {
    const [gardens, types, metrics, locations, seeds, settings] = await Promise.all([
      API.getGardens().catch(() => []),
      API.getGardenTypes().catch(() => []),
      API.getMetrics().catch(() => []),
      API.getLocations().catch(() => []),
      API.getSeeds().catch(() => []),
      API.getSettings().catch(() => ({})),
    ]);
    state.gardens = gardens;
    state.gardenTypes = types;
    state.metrics = metrics;
    state.locations = locations;
    state.seeds = seeds;
    state.settings = settings || {};
    if (state.gardens.length && !state.selectedGardenId) {
      state.selectedGardenId = state.gardens[0].id;
    }
  } catch { /* continue with empty data */ }
  window.addEventListener('popstate', routeFromPath);
  if (location.pathname !== '/') {
    routeFromPath();
  } else {
    navigateTo('dashboard');
  }
}


// ============================================
// === APP CORE
// ============================================
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  state.theme = theme;
  localStorage.setItem('theme', theme);
}

function applyAccent(accent, customColor) {
  const root = document.documentElement;
  // Clear any previous custom inline vars
  root.style.removeProperty('--primary');
  root.style.removeProperty('--primary-hover');
  root.style.removeProperty('--primary-light');
  root.style.removeProperty('--focus-ring');

  if (accent === 'custom') {
    const hex = customColor || state.customAccent;
    state.customAccent = hex;
    localStorage.setItem('customAccent', hex);
    root.removeAttribute('data-accent');
    // Parse hex to r,g,b
    const r = parseInt(hex.slice(1,3),16), g = parseInt(hex.slice(3,5),16), b = parseInt(hex.slice(5,7),16);
    const isDark = state.theme === 'dark';
    // Lighter variant for dark mode, darker for light
    const hover = isDark
      ? `rgb(${Math.min(r+40,255)},${Math.min(g+40,255)},${Math.min(b+40,255)})`
      : `rgb(${Math.max(r-20,0)},${Math.max(g-20,0)},${Math.max(b-20,0)})`;
    const light = isDark
      ? `rgba(${r},${g},${b},0.15)`
      : `rgba(${r},${g},${b},0.12)`;
    root.style.setProperty('--primary', hex);
    root.style.setProperty('--primary-hover', hover);
    root.style.setProperty('--primary-light', light);
    root.style.setProperty('--focus-ring', `0 0 0 3px rgba(${r},${g},${b},0.4)`);
  } else if (accent === 'emerald') {
    root.removeAttribute('data-accent');
  } else {
    root.setAttribute('data-accent', accent);
  }
  state.accent = accent;
  localStorage.setItem('accent', accent);
}

function setupNav() {
  document.querySelectorAll('.nav-link').forEach(link => {
    link.addEventListener('click', e => {
      e.preventDefault();
      if (link.id === 'moreNavBtn') {
        showMoreSheet();
      } else {
        navigateTo(link.dataset.page);
      }
    });
  });
}

function navigateTo(page, data) {
  state.currentPage = page;
  if (data) Object.assign(state, data);
  let path = '/' + page;
  if (page === 'garden-detail' && state.selectedGardenId) path += '/' + state.selectedGardenId;
  if (location.pathname !== path) history.pushState(null, '', path);
  updateNavHighlight(page);
  renderPage();
  announce(`Navigated to ${page.replace('-', ' ')}`);
}

function updateNavHighlight(page) {
  const moreBtn = document.getElementById('moreNavBtn');
  document.querySelectorAll('.nav-link').forEach(l => {
    if (l.id === 'moreNavBtn') return;
    const isActive = l.dataset.page === page || (page === 'garden-detail' && l.dataset.page === 'gardens');
    l.classList.toggle('active', isActive);
    if (isActive) l.setAttribute('aria-current', 'page');
    else l.removeAttribute('aria-current');
  });
  if (moreBtn) {
    moreBtn.classList.toggle('more-active', SECONDARY_PAGES.has(page));
  }
}

// Pages that renderPage() knows how to display (#30). Anything else falls
// back to the dashboard instead of a blank #main-content.
const KNOWN_PAGES = new Set([
  'dashboard', 'gardens', 'locations', 'logs', 'tasks', 'plants',
  'seeds', 'calendar', 'devices', 'settings', 'garden-detail',
]);

function routeFromPath() {
  // Close overlays left open from the previous page on back/forward (#30)
  if (!document.getElementById('modalBackdrop')?.hidden) closeModal();
  if (!document.getElementById('drawerBackdrop')?.hidden) closeDrawer();
  if (!document.getElementById('moreSheetBackdrop')?.hidden) closeMoreSheet();

  const path = location.pathname || '/dashboard';
  const parts = path.replace(/^\//, '').split('/');
  let page = parts[0] || 'dashboard';
  const id = parts[1] || null;
  if (!KNOWN_PAGES.has(page)) {
    // Unknown route: fall back to the dashboard and fix the URL (#30)
    page = 'dashboard';
    history.replaceState(null, '', '/dashboard');
  }
  if (page === 'garden-detail' && id) state.selectedGardenId = id;
  state.currentPage = page;
  updateNavHighlight(page);
  renderPage();
}

function renderUserBadge() {
  const el = document.getElementById('userBadge');
  if (!el || !state.user) return;
  const initials = (state.user.display_name || state.user.username).slice(0, 2).toUpperCase();
  el.innerHTML = `
    <div class="user-badge">
      <div class="user-avatar" aria-hidden="true">${esc(initials)}</div>
      <span class="user-badge-name">${esc(state.user.display_name)}</span>
      <button class="btn-icon user-logout-btn" type="button" id="sidebarLogout" title="Sign out" aria-label="Sign out"><span class="material-symbols-outlined">logout</span></button>
    </div>
  `;
  document.getElementById('sidebarLogout').addEventListener('click', doLogout);
}

async function loadGardens() {
  state.gardens = await API.getGardens();
  if (state.gardens.length && !state.selectedGardenId) {
    state.selectedGardenId = state.gardens[0].id;
  }
}


// Global safety net: page renderers are async; if one rejects (e.g., a failed
// fetch), surface it instead of leaving a stuck "Loading..." state.
function runPage(promise) {
  Promise.resolve(promise).catch(err => {
    console.error('Page render failed:', err);
    toast('Failed to load page data', 'error');
    announce('Failed to load page data');
  });
}

function renderPage() {
  const currentScroll = window.scrollY;
  const main = document.getElementById('main-content');
  switch (state.currentPage) {
    case 'dashboard': runPage(renderDashboard(main)); break;
    case 'gardens': runPage(renderGardensPage(main)); break;
    case 'locations': runPage(renderLocationsPage(main)); break;
    case 'logs': runPage(renderLogs(main)); break;
    case 'tasks': runPage(renderTasks(main)); break;
    case 'plants': runPage(renderPlants(main)); break;
    case 'seeds': runPage(renderSeeds(main)); break;
    case 'calendar': runPage(renderCalendarPage(main)); break;
    case 'devices': runPage(renderDevicesPage(main)); break;
    case 'settings': runPage(renderSettings(main)); break;
    case 'garden-detail': {
      const garden = getSelectedGarden();
      if (garden) runPage(renderGardenDetailPage(main, garden));
      else { state.currentPage = 'dashboard'; runPage(renderDashboard(main)); }
      break;
    }
    default: {
      // Unknown page state: render the dashboard instead of blank content (#30)
      state.currentPage = 'dashboard';
      runPage(renderDashboard(main));
      break;
    }
  }
  if (state.currentPage === 'calendar' && currentScroll > 0) {
    requestAnimationFrame(() => window.scrollTo(0, currentScroll));
  }
}


async function doLogout() {
  await API.logout();
  state.user = null;
  showAuth();
}


export { enterApp, applyTheme, applyAccent, navigateTo, loadGardens, getSelectedGarden, renderPage, doLogout };
