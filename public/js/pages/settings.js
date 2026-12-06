import { state } from '../state.js';
import { esc, toast, formatDate, formatDateTime } from '../utils.js';
import { doLogout, applyTheme, applyAccent, renderPage } from '../app.js';
import { showChangePassword } from './auth.js';
import { showEditLocationModal } from './locations.js';
import { showModal, closeModal } from '../components/overlays.js';

// ============================================
// === SETTINGS
// ============================================

// Common IANA timezones for the settings selector. Always includes the
// currently-configured value even if it is not in the curated list.
const COMMON_TIMEZONES = [
  'Pacific/Honolulu', 'America/Anchorage', 'America/Los_Angeles', 'America/Denver',
  'America/Chicago', 'America/New_York', 'America/Sao_Paulo', 'Europe/London',
  'Europe/Paris', 'Europe/Berlin', 'Europe/Moscow', 'Asia/Dubai', 'Asia/Kolkata',
  'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Auckland', 'UTC'
];

function buildTimezoneOptions(current) {
  const list = [...COMMON_TIMEZONES];
  if (current && !list.includes(current)) list.unshift(current);
  return list.map(tz => `<option value="${esc(tz)}"${tz === current ? ' selected' : ''}>${esc(tz.replace(/_/g, ' '))}</option>`).join('');
}

async function renderSettings(main) {
  const isDark = state.theme === 'dark';
  const isAdmin = state.user?.is_admin;
  let settings = {};
  try { settings = await API.getSettings(); } catch { /* ok */ }

  const initials = (state.user?.display_name || '?').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
  // 0 means "keep forever"; only fall back to the default when unset.
  const retentionVal = settings.sensor_retention_days != null && settings.sensor_retention_days !== ''
    ? Number(settings.sensor_retention_days) : 90;

  main.innerHTML = `
    <header class="page-header"><div><h1>Settings</h1></div></header>
    <div style="max-width:720px">

      <div class="settings-profile" aria-label="Account">
        <div class="settings-avatar">${initials}</div>
        <div class="settings-profile-info">
          <div class="settings-profile-name">${esc(state.user?.display_name)}</div>
          <div class="settings-profile-meta">
            <span>@${esc(state.user?.username)}</span>
            ${isAdmin ? '<span class="badge badge-purple">Admin</span>' : ''}
          </div>
        </div>
        <div class="settings-profile-actions">
          <button class="btn btn-secondary btn-sm" type="button" id="changePasswordBtn">Change Password</button>
          <button class="btn btn-secondary btn-sm" type="button" id="logoutBtn">Sign Out</button>
        </div>
      </div>

      <section class="settings-section" aria-label="Preferences">
        <div class="settings-section-header">
          <span class="material-symbols-outlined">palette</span> Appearance & Units
        </div>
        <div class="settings-section-body">
          <div class="settings-item">
            <div><div class="settings-item-label">Dark Mode</div><div class="settings-item-desc">Toggle between light and dark theme</div></div>
            <button class="toggle ${isDark ? 'active' : ''}" type="button" id="themeToggle" role="switch" aria-checked="${isDark}" aria-label="Dark mode"></button>
          </div>
          <div class="settings-item">
            <div><div class="settings-item-label">Color Scheme</div><div class="settings-item-desc">Choose an accent color</div></div>
            <div class="accent-picker">
              <button class="accent-swatch${state.accent === 'emerald' ? ' active' : ''}" data-accent="emerald" style="background:#059669" title="Emerald" aria-label="Emerald accent"></button>
              <button class="accent-swatch${state.accent === 'blue' ? ' active' : ''}" data-accent="blue" style="background:#2563eb" title="Blue" aria-label="Blue accent"></button>
              <button class="accent-swatch${state.accent === 'purple' ? ' active' : ''}" data-accent="purple" style="background:#7c3aed" title="Purple" aria-label="Purple accent"></button>
              <button class="accent-swatch${state.accent === 'rose' ? ' active' : ''}" data-accent="rose" style="background:#e11d48" title="Rose" aria-label="Rose accent"></button>
              <button class="accent-swatch${state.accent === 'amber' ? ' active' : ''}" data-accent="amber" style="background:#d97706" title="Amber" aria-label="Amber accent"></button>
              <button class="accent-swatch${state.accent === 'teal' ? ' active' : ''}" data-accent="teal" style="background:#0d9488" title="Teal" aria-label="Teal accent"></button>
              <span class="accent-custom-wrap">
                <button class="accent-swatch accent-swatch-custom${state.accent === 'custom' ? ' active' : ''}" data-accent="custom" style="background:${state.accent === 'custom' ? state.customAccent : ''}" title="Custom" aria-label="Custom accent"></button>
                <input type="color" class="accent-color-input" value="${state.customAccent}" aria-label="Pick custom color">
              </span>
            </div>
          </div>
          ${isAdmin ? `
          <div class="settings-item">
            <div><div class="settings-item-label">Default Units</div><div class="settings-item-desc">${settings.default_units === 'imperial' ? 'Imperial (°F, in)' : 'Metric (°C, cm)'}</div></div>
            <button class="btn btn-secondary btn-sm" type="button" id="editUnitsBtn">Change</button>
          </div>
          <div class="settings-item">
            <div><div class="settings-item-label">Timezone</div><div class="settings-item-desc">${esc(settings.timezone || 'Browser local')} — affects all timestamps and charts</div></div>
            <select id="settingsTimezoneSelect" aria-label="Timezone" style="min-width:200px">${buildTimezoneOptions(settings.timezone)}</select>
          </div>
          <div class="settings-item">
            <div><div class="settings-item-label">USDA Hardiness Zone</div><div class="settings-item-desc">Zone ${parseInt(settings.usda_zone, 10) || 7} — affects planting calendar recommendations</div></div>
            <select id="settingsZoneSelect" aria-label="USDA Hardiness Zone" style="min-width:100px">${(() => { const z = parseInt(settings.usda_zone, 10) || 7; let o = ''; for (let i = 1; i <= 13; i++) o += '<option value="' + i + '"' + (i === z ? ' selected' : '') + '>Zone ' + i + '</option>'; return o; })()}</select>
          </div>` : ''}
        </div>
      </section>

      ${isAdmin ? `
      <section class="settings-section" aria-label="Garden types">
        <div class="settings-section-header">
          <span class="material-symbols-outlined">category</span> Garden Types
        </div>
        <div class="settings-section-body" id="settingsGardenTypes"><div class="settings-item"><div class="loading-text">Loading...</div></div></div>
      </section>

      <section class="settings-section" aria-label="User management">
        <div class="settings-section-header">
          <span class="material-symbols-outlined">group</span> Users
          <button class="btn btn-primary btn-sm section-action" type="button" id="createUserBtn">+ Create</button>
        </div>
        <div class="settings-section-body" id="usersList"><div class="settings-item"><div class="loading-text">Loading...</div></div></div>
      </section>

      <section class="settings-section" aria-label="Devices">
        <div class="settings-section-header">
          <span class="material-symbols-outlined">sensors</span> Devices & Sensors
          <button class="btn btn-primary btn-sm section-action" type="button" id="createDeviceBtn">+ Add</button>
        </div>
        <div class="settings-section-body" id="devicesList"><div class="settings-item"><div class="loading-text">Loading...</div></div></div>
      </section>

      <section class="settings-section" aria-label="Webhooks">
        <div class="settings-section-header">
          <span class="material-symbols-outlined">webhook</span> Webhooks
          <button class="btn btn-primary btn-sm section-action" type="button" id="createWebhookBtn">+ Add</button>
        </div>
        <div class="settings-section-body" id="webhooksList"><div class="settings-item"><div class="loading-text">Loading...</div></div></div>
      </section>

      <section class="settings-section" aria-label="Integrations">
        <div class="settings-section-header">
          <span class="material-symbols-outlined">extension</span> Integrations
        </div>
        <div class="settings-section-body">
          <div class="settings-item">
            <div>
              <div class="settings-item-label">Perenual API Key</div>
              <div class="settings-item-desc">For plant lookup in the Planting Calendar. Get a key at perenual.com</div>
            </div>
            <div style="display:flex;gap:8px">
              <input class="form-input" id="perenualKeyInput" type="password" value="" style="width:240px" placeholder="${settings.perenual_api_key_configured ? 'Configured (enter new key to replace)' : 'Enter API key'}" autocomplete="off">
              <button class="btn btn-secondary btn-sm" type="button" id="savePerenualKey">Save</button>
            </div>
          </div>
          <div class="settings-item">
            <div>
              <div class="settings-item-label">Sensor Data Retention</div>
              <div class="settings-item-desc">Days to keep sensor readings before automatic purging (0 = keep forever)</div>
            </div>
            <div style="display:flex;gap:8px">
              <input class="form-input" id="sensorRetentionInput" type="number" min="0" max="3650" style="width:120px" value="${retentionVal}" aria-label="Sensor retention days">
              <button class="btn btn-secondary btn-sm" type="button" id="saveRetention">Save</button>
            </div>
          </div>
        </div>
      </section>

      <section class="settings-section" aria-label="Audit log">
        <div class="settings-section-header">
          <span class="material-symbols-outlined">history</span> Audit Log
        </div>
        <div style="overflow-x:auto" id="auditContainer"><div class="settings-item"><div class="loading-text">Loading...</div></div></div>
      </section>
      ` : ''}

      <section class="settings-section" aria-label="About">
        <div class="settings-section-header">
          <span class="material-symbols-outlined">info</span> About
        </div>
        <div class="settings-section-body">
          <div class="settings-item">
            <div><div class="settings-item-label">CultiVue</div><div class="settings-item-desc">Version 2.0.0 — Garden Management System</div></div>
          </div>
        </div>
      </section>

    </div>`;

  // Event listeners
  document.getElementById('logoutBtn').addEventListener('click', doLogout);
  document.getElementById('changePasswordBtn').addEventListener('click', () => showChangePassword(false));
  document.getElementById('themeToggle').addEventListener('click', function() {
    const newTheme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme(newTheme);
    if (state.accent === 'custom') applyAccent('custom');
    this.classList.toggle('active', newTheme === 'dark');
    this.setAttribute('aria-checked', String(newTheme === 'dark'));
  });

  document.querySelectorAll('.accent-swatch').forEach(btn => {
    btn.addEventListener('click', function(e) {
      if (this.dataset.accent === 'custom') {
        this.closest('.accent-custom-wrap').querySelector('.accent-color-input').click();
        return;
      }
      document.querySelectorAll('.accent-swatch').forEach(b => b.classList.remove('active'));
      this.classList.add('active');
      applyAccent(this.dataset.accent);
    });
  });

  document.querySelector('.accent-color-input').addEventListener('input', function(e) {
    const swatch = this.closest('.accent-custom-wrap').querySelector('.accent-swatch');
    swatch.style.background = this.value;
    document.querySelectorAll('.accent-swatch').forEach(b => b.classList.remove('active'));
    swatch.classList.add('active');
    applyAccent('custom', this.value);
  });

  // Admin sections
  if (isAdmin) {
    document.getElementById('createUserBtn').addEventListener('click', showCreateUserModal);
    document.getElementById('editUnitsBtn')?.addEventListener('click', () => {
      const current = settings.default_units === 'imperial' ? 'imperial' : 'metric';
      const newUnits = current === 'metric' ? 'imperial' : 'metric';
      API.updateSetting('default_units', newUnits).then(() => { state.settings.default_units = newUnits; toast(`Units changed to ${newUnits}`); renderPage(); });
    });
    document.getElementById('settingsZoneSelect')?.addEventListener('change', (e) => {
      API.updateSetting('usda_zone', e.target.value).then(() => { toast(`Zone updated to ${e.target.value}`); renderPage(); });
    });
    document.getElementById('settingsTimezoneSelect')?.addEventListener('change', (e) => {
      API.updateSetting('timezone', e.target.value).then(() => { state.settings.timezone = e.target.value; toast('Timezone updated'); renderPage(); });
    });
    loadUsersPanel();
    loadAuditPanel();
    loadGardenTypesSettings();
    loadDevicesPanel();
    document.getElementById('createDeviceBtn').addEventListener('click', showCreateDeviceModal);
    document.getElementById('settingsGardenTypes').addEventListener('click', async (e) => {
      // 1. Container / category toggle switch clicked
      const catToggle = e.target.closest('[data-toggle-category]');
      if (catToggle) {
        e.stopPropagation();
        const category = catToggle.dataset.toggleCategory;
        const catGroup = catToggle.closest('.settings-accordion-group');
        const childToggles = catGroup ? [...catGroup.querySelectorAll('[data-toggle-type]')] : [];
        const anyEnabled = childToggles.some(btn => btn.dataset.enabled === 'true');
        const newEnabled = !anyEnabled;

        catToggle.disabled = true;
        try {
          await API.updateGardenTypeCategory(category, { is_enabled: newEnabled });
          state.gardenTypes.forEach(t => {
            if (t.category === category) t.is_enabled = newEnabled;
          });
          childToggles.forEach(btn => {
            btn.classList.toggle('active', newEnabled);
            btn.setAttribute('aria-checked', String(newEnabled));
            btn.dataset.enabled = String(newEnabled);
          });
          updateCategoryContainerUI(catGroup);
          const catName = catToggle.dataset.categoryName || category;
          toast(`All ${catName} types ${newEnabled ? 'enabled' : 'disabled'}`);
        } catch (err) {
          toast(err.message || 'Failed to update category', 'error');
        } finally {
          catToggle.disabled = false;
        }
        return;
      }

      // 2. Individual garden type toggle clicked
      const typeToggle = e.target.closest('[data-toggle-type]');
      if (typeToggle) {
        e.stopPropagation();
        const id = typeToggle.dataset.toggleType;
        const newEnabled = typeToggle.dataset.enabled !== 'true';
        const catGroup = typeToggle.closest('.settings-accordion-group');

        typeToggle.disabled = true;
        try {
          await API.updateGardenType(id, { is_enabled: newEnabled });
          typeToggle.classList.toggle('active', newEnabled);
          typeToggle.setAttribute('aria-checked', String(newEnabled));
          typeToggle.dataset.enabled = String(newEnabled);

          const gt = state.gardenTypes.find(t => t.id === id);
          if (gt) gt.is_enabled = newEnabled;

          if (catGroup) updateCategoryContainerUI(catGroup);
          toast(`Garden type ${newEnabled ? 'enabled' : 'disabled'}`);
        } catch (err) {
          toast(err.message || 'Failed to update garden type', 'error');
        } finally {
          typeToggle.disabled = false;
        }
        return;
      }

      // 3. Accordion header / trigger clicked
      const header = e.target.closest('.settings-accordion-header');
      if (header) {
        const group = header.closest('.settings-accordion-group');
        const trigger = group?.querySelector('.settings-accordion-trigger');
        const panel = group?.querySelector('.settings-accordion-panel');
        if (trigger && panel) {
          const isExpanded = trigger.getAttribute('aria-expanded') === 'true';
          const willExpand = !isExpanded;
          trigger.setAttribute('aria-expanded', String(willExpand));
          group.classList.toggle('expanded', willExpand);
          panel.hidden = !willExpand;
        }
        return;
      }
    });
    loadWebhooksPanel();
    document.getElementById('createWebhookBtn').addEventListener('click', showCreateWebhookModal);
    document.getElementById('savePerenualKey')?.addEventListener('click', async () => {
      const input = document.getElementById('perenualKeyInput');
      const val = input.value.trim();
      try {
        await API.updateSetting('perenual_api_key', val);
        state.settings.perenual_api_key_configured = Boolean(val);
        input.value = '';
        input.placeholder = val ? 'Configured (enter new key to replace)' : 'Enter API key';
        toast(val ? 'Perenual API key saved' : 'Perenual API key cleared');
      } catch { toast('Failed to save API key', 'error'); }
    });
    document.getElementById('saveRetention')?.addEventListener('click', async () => {
      const input = document.getElementById('sensorRetentionInput');
      const days = Math.max(0, Math.min(3650, parseInt(input.value, 10) || 0));
      try {
        await API.updateSetting('sensor_retention_days', days, 'number');
        input.value = days;
        toast(days === 0 ? 'Sensor data kept forever' : `Sensor retention set to ${days} days`);
      } catch { toast('Failed to save retention setting', 'error'); }
    });
  }
}

function updateCategoryContainerUI(catGroup) {
  if (!catGroup) return;
  const childToggles = [...catGroup.querySelectorAll('[data-toggle-type]')];
  const total = childToggles.length;
  const enabledCount = childToggles.filter(btn => btn.dataset.enabled === 'true').length;
  const allEnabled = total > 0 && enabledCount === total;
  const isPartial = enabledCount > 0 && enabledCount < total;

  const catToggle = catGroup.querySelector('[data-toggle-category]');
  if (catToggle) {
    catToggle.classList.toggle('active', allEnabled);
    catToggle.classList.toggle('partial', isPartial);
    catToggle.setAttribute('aria-checked', allEnabled ? 'true' : (isPartial ? 'mixed' : 'false'));
    catToggle.dataset.enabled = allEnabled ? 'true' : (isPartial ? 'partial' : 'false');
  }

  const badge = catGroup.querySelector('.settings-accordion-badge');
  if (badge) {
    badge.textContent = `${enabledCount}/${total} active`;
    const badgeClass = enabledCount === 0 ? 'badge-gray' : (allEnabled ? 'badge-green' : 'badge-amber');
    badge.className = `badge ${badgeClass} settings-accordion-badge`;
  }
}

async function loadGardenTypesSettings() {
  try {
    const types = await API.getGardenTypes();
    state.gardenTypes = types;
    const el = document.getElementById('settingsGardenTypes');
    if (!el) return;
    const catNames = { hydroponic: 'Hydroponic', soil: 'Soil', container: 'Container', aquaponics: 'Aquaponics' };
    const catIcons = { hydroponic: 'water_drop', soil: 'yard', container: 'potted_plant', aquaponics: 'waves' };
    const categories = {};
    for (const t of types) {
      if (!categories[t.category]) categories[t.category] = [];
      categories[t.category].push(t);
    }

    el.innerHTML = Object.entries(categories).map(([cat, items]) => {
      const total = items.length;
      const enabledCount = items.filter(t => t.is_enabled).length;
      const allEnabled = total > 0 && enabledCount === total;
      const isPartial = enabledCount > 0 && enabledCount < total;
      const catDisplayName = catNames[cat] || cat.charAt(0).toUpperCase() + cat.slice(1);
      const icon = catIcons[cat] || 'category';
      const badgeClass = enabledCount === 0 ? 'badge-gray' : (allEnabled ? 'badge-green' : 'badge-amber');

      return `
        <div class="settings-accordion-group" data-category="${esc(cat)}">
          <div class="settings-accordion-header">
            <button type="button" class="settings-accordion-trigger" aria-expanded="false" aria-controls="accordion-cat-${esc(cat)}" id="accordion-trigger-${esc(cat)}">
              <span class="material-symbols-outlined settings-accordion-chevron" aria-hidden="true">chevron_right</span>
              <span class="material-symbols-outlined settings-accordion-icon" aria-hidden="true">${icon}</span>
              <span class="settings-accordion-title">${esc(catDisplayName)}</span>
              <span class="badge ${badgeClass} settings-accordion-badge">${enabledCount}/${total} active</span>
            </button>
            <div class="settings-accordion-action">
              <button class="toggle ${allEnabled ? 'active' : ''} ${isPartial ? 'partial' : ''}"
                      type="button"
                      role="switch"
                      aria-checked="${allEnabled ? 'true' : (isPartial ? 'mixed' : 'false')}"
                      aria-label="Toggle all ${esc(catDisplayName)} types"
                      data-toggle-category="${esc(cat)}"
                      data-category-name="${esc(catDisplayName)}"
                      data-enabled="${allEnabled ? 'true' : (isPartial ? 'partial' : 'false')}"
                      title="Toggle all ${esc(catDisplayName)} types"></button>
            </div>
          </div>
          <div class="settings-accordion-panel" id="accordion-cat-${esc(cat)}" role="region" aria-labelledby="accordion-trigger-${esc(cat)}" hidden>
            <div class="settings-accordion-content">
              ${items.map(t => `
                <div class="settings-item">
                  <div class="settings-item-info">
                    <div class="settings-item-label">${esc(t.display_name)}</div>
                    ${t.subcategory ? `<div class="settings-item-desc">${esc(t.subcategory)}</div>` : ''}
                  </div>
                  <button class="toggle ${t.is_enabled ? 'active' : ''}"
                          type="button"
                          role="switch"
                          aria-checked="${t.is_enabled ? 'true' : 'false'}"
                          aria-label="Enable ${esc(t.display_name)}"
                          data-toggle-type="${esc(t.id)}"
                          data-category="${esc(cat)}"
                          data-enabled="${t.is_enabled ? 'true' : 'false'}"></button>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      `;
    }).join('');
  } catch {
    const el = document.getElementById('settingsGardenTypes');
    if (el) el.innerHTML = '<div class="settings-item"><div class="settings-item-desc">Could not load garden types.</div></div>';
  }
}

async function loadUsersPanel() {
  try {
    const users = await API.getUsers();
    const el = document.getElementById('usersList');
    if (!el) return;
    el.innerHTML = users.map(u => `
      <div class="settings-item">
        <div>
          <div class="settings-item-label">${esc(u.display_name)} <span class="secondary-text">@${esc(u.username)}</span>
            ${u.is_admin ? ' <span class="badge badge-purple">Admin</span>' : ''}
            ${!u.is_active ? ' <span class="badge badge-red">Disabled</span>' : ''}
            ${u.must_change_password ? ' <span class="badge badge-amber">Temp password</span>' : ''}</div>
          <div class="settings-item-desc">Created ${formatDate(u.created_at)}</div>
        </div>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
          <button class="btn btn-secondary btn-sm" type="button" data-reset-pw="${u.id}" data-username="${esc(u.username)}">Reset</button>
          ${u.id !== state.user.id ? `<button class="btn btn-secondary btn-sm" type="button" data-toggle-user="${u.id}" data-active="${!u.is_active}">${u.is_active ? 'Disable' : 'Enable'}</button>` : ''}
          ${u.id !== state.user.id && !u.is_admin ? `<button class="btn btn-danger btn-sm" type="button" data-delete-user="${u.id}" data-username="${esc(u.username)}">Delete</button>` : ''}
        </div>
      </div>`).join('');

    el.querySelectorAll('[data-reset-pw]').forEach(btn => {
      btn.addEventListener('click', () => showResetPasswordModal(btn.dataset.resetPw, btn.dataset.username));
    });
    el.querySelectorAll('[data-toggle-user]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const active = btn.dataset.active === 'true';
        if (!confirm(`Are you sure you want to ${active ? 'enable' : 'disable'} this user?`)) return;
        await API.setUserActive(btn.dataset.toggleUser, active);
        toast(`User ${active ? 'enabled' : 'disabled'}`);
        loadUsersPanel();
        loadAuditPanel();
      });
    });
    el.querySelectorAll('[data-delete-user]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        if (!confirm(`Are you sure you want to permanently delete user "${username}"? This cannot be undone.`)) return;
        try {
          await API.deleteUser(btn.dataset.deleteUser);
          toast(`User "${username}" deleted`);
          loadUsersPanel();
          loadAuditPanel();
        } catch (err) {
          toast(err.message || 'Failed to delete user', 'error');
        }
      });
    });
  } catch { /* ignore */ }
}

async function loadAuditPanel() {
  try {
    const logs = await API.getAuditLogs(50);
    const el = document.getElementById('auditContainer');
    if (!el) return;
    if (!logs.length) { el.innerHTML = '<div class="settings-item"><div class="settings-item-desc">No audit events yet.</div></div>'; return; }
    el.innerHTML = `<table class="audit-table"><thead><tr><th scope="col">Time</th><th scope="col">User</th><th scope="col">Action</th><th scope="col">Type</th><th scope="col">Details</th></tr></thead><tbody>
      ${logs.map(l => {
        const actionClass = ['create','update','delete','login','login_failed','register','setup'].includes(l.action) ? l.action : '';
        return `<tr><td style="white-space:nowrap">${formatDateTime(l.created_at)}</td><td>${esc(l.username)}</td>
          <td><span class="audit-action audit-action-${actionClass}">${esc(l.action)}</span></td>
          <td>${esc(l.entity_type)}</td><td style="max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(l.details || '')}</td></tr>`;
      }).join('')}</tbody></table>`;
  } catch { /* ignore */ }
}

// === Locations Panel ===
async function loadLocationsPanel() {
  const el = document.getElementById('locationsList');
  if (!el) return;
  try {
    const locations = await API.getLocations();
    state.locations = locations;
    if (!locations.length) { el.innerHTML = '<div class="settings-item"><div class="settings-item-desc">No locations yet.</div></div>'; return; }
    el.innerHTML = locations.map(l => `
      <div class="settings-item">
        <div>
          <div class="settings-item-label">${esc(l.name)} <span class="badge">${l.garden_count} garden${l.garden_count !== 1 ? 's' : ''}</span></div>
          ${l.description ? `<div class="settings-item-desc">${esc(l.description)}</div>` : ''}
        </div>
        <div style="display:flex;gap:6px">
          <button class="btn btn-secondary btn-sm" type="button" data-edit-location="${l.id}">Edit</button>
          <button class="btn btn-danger btn-sm" type="button" data-delete-location="${l.id}">Delete</button>
        </div>
      </div>`).join('');

    el.querySelectorAll('[data-edit-location]').forEach(btn => {
      btn.addEventListener('click', () => {
        const loc = locations.find(l => l.id === btn.dataset.editLocation);
        if (loc) showEditLocationModal(loc);
      });
    });
    el.querySelectorAll('[data-delete-location]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this location? Gardens at this location will keep their data but lose the location assignment.')) return;
        await API.deleteLocation(btn.dataset.deleteLocation);
        toast('Location deleted');
        loadLocationsPanel();
      });
    });
  } catch { el.innerHTML = '<div class="settings-item"><div class="settings-item-desc">Could not load locations.</div></div>'; }
}


// === Devices Panel ===
async function loadDevicesPanel() {
  const el = document.getElementById('devicesList');
  if (!el) return;
  try {
    const devices = await API.getDevices();
    if (!devices.length) { el.innerHTML = '<div class="settings-item"><div class="settings-item-desc">No devices registered yet.</div></div>'; return; }
    el.innerHTML = devices.map(d => `
      <div class="settings-item">
        <div>
          <div class="settings-item-label">${esc(d.name)} <span class="badge badge-${d.is_active ? 'green' : 'red'}">${d.is_active ? 'Active' : 'Inactive'}</span>
            <span class="badge">${esc(d.device_type)}</span></div>
          <div class="settings-item-desc">${d.description ? esc(d.description) + ' — ' : ''}${d.last_seen_at ? 'Last seen ' + formatDateTime(d.last_seen_at) : 'Never connected'}</div>
        </div>
        <div style="display:flex;gap:6px">
          <button class="btn btn-secondary btn-sm" type="button" data-device-keys="${d.id}" data-device-name="${esc(d.name)}">API Keys</button>
          <button class="btn btn-secondary btn-sm" type="button" data-device-readings="${d.id}" data-device-name="${esc(d.name)}">Readings</button>
          <button class="btn btn-danger btn-sm" type="button" data-delete-device="${d.id}">Delete</button>
        </div>
      </div>`).join('');

    el.querySelectorAll('[data-device-keys]').forEach(btn => {
      btn.addEventListener('click', () => showDeviceKeysModal(btn.dataset.deviceKeys, btn.dataset.deviceName));
    });
    el.querySelectorAll('[data-device-readings]').forEach(btn => {
      btn.addEventListener('click', () => showDeviceReadingsModal(btn.dataset.deviceReadings, btn.dataset.deviceName));
    });
    el.querySelectorAll('[data-delete-device]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this device and all its data?')) return;
        await API.deleteDevice(btn.dataset.deleteDevice);
        toast('Device deleted');
        loadDevicesPanel();
      });
    });
  } catch { el.innerHTML = '<div class="settings-item"><div class="settings-item-desc">Could not load devices.</div></div>'; }
}

function showCreateDeviceModal() {
  showModal(`<h2 id="modalTitle">Add Device</h2>
    <div class="auth-error" id="modalError" role="alert"></div>
    <form id="createDeviceForm">
      <div class="form-group"><label for="dev-name">Device Name</label><input class="form-input" id="dev-name" name="name" required maxlength="100" aria-required="true"></div>
      <div class="form-group"><label for="dev-type">Type</label><select class="form-input" id="dev-type" name="device_type">
        <option value="sensor">Sensor</option><option value="controller">Controller</option><option value="gateway">Gateway</option></select></div>
      <div class="form-group"><label for="dev-garden">Garden (optional)</label><select class="form-input" id="dev-garden" name="garden_id">
        <option value="">None</option>${state.gardens.map(g => `<option value="${g.id}">${esc(g.name)}</option>`).join('')}</select></div>
      <div class="form-group"><label for="dev-desc">Description</label><input class="form-input" id="dev-desc" name="description" maxlength="500"></div>
      <div class="modal-actions"><button type="button" class="btn btn-secondary" id="cancelDev">Cancel</button><button type="submit" class="btn btn-primary">Add Device</button></div>
    </form>`);
  document.getElementById('cancelDev').addEventListener('click', closeModal);
  document.getElementById('createDeviceForm').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const device = await API.createDevice({ name: fd.get('name'), device_type: fd.get('device_type'), garden_id: fd.get('garden_id') || null, description: fd.get('description') || null });
      closeModal();
      toast('Device created');
      // Immediately offer to create an API key
      const key = await API.createDeviceKey(device.id, 'default');
      showModal(`<h2 id="modalTitle">API Key Created</h2>
        <p>Save this key now — it will not be shown again.</p>
        <div class="form-group"><label>API Key</label><input class="form-input" value="${esc(key.raw_key)}" readonly id="apiKeyValue" style="font-family:monospace;font-size:12px"></div>
        <div class="modal-actions"><button type="button" class="btn btn-secondary" id="copyKey">Copy</button><button type="button" class="btn btn-primary" id="doneKey">Done</button></div>`);
      document.getElementById('copyKey').addEventListener('click', () => {
        navigator.clipboard.writeText(key.raw_key).then(() => toast('Copied to clipboard')).catch(() => { document.getElementById('apiKeyValue').select(); });
      });
      document.getElementById('doneKey').addEventListener('click', () => { closeModal(); loadDevicesPanel(); });
    } catch (err) {
      const errEl = document.getElementById('modalError');
      if (errEl) { errEl.textContent = err.message || 'Failed to create device'; errEl.classList.add('visible'); }
    }
  });
}

async function showDeviceKeysModal(deviceId, deviceName) {
  showModal(`<h2 id="modalTitle">API Keys — ${esc(deviceName)}</h2>
    <div id="keysContent"><p class="loading-text">Loading...</p></div>
    <div class="modal-actions"><button type="button" class="btn btn-primary btn-sm" id="addKeyBtn">+ New Key</button><button type="button" class="btn btn-secondary" id="closeKeys">Close</button></div>`);

  async function loadKeys() {
    const keys = await API.getDeviceKeys(deviceId);
    const el = document.getElementById('keysContent');
    if (!el) return;
    if (!keys.length) { el.innerHTML = '<p class="empty-text">No API keys.</p>'; return; }
    el.innerHTML = keys.map(k => `
      <div class="settings-item" style="padding:8px 0">
        <div><div class="settings-item-label" style="font-family:monospace">${esc(k.key_prefix)}... <span class="badge">${esc(k.label)}</span></div>
          <div class="settings-item-desc">${k.last_used_at ? 'Last used ' + formatDateTime(k.last_used_at) : 'Never used'}</div></div>
        <button class="btn btn-danger btn-sm" type="button" data-del-key="${k.id}">Revoke</button>
      </div>`).join('');
    el.querySelectorAll('[data-del-key]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Revoke this API key?')) return;
        await API.deleteDeviceKey(deviceId, btn.dataset.delKey);
        toast('Key revoked');
        loadKeys();
      });
    });
  }
  await loadKeys();

  document.getElementById('closeKeys').addEventListener('click', closeModal);
  document.getElementById('addKeyBtn').addEventListener('click', async () => {
    const label = prompt('Key label:', 'default');
    if (!label) return;
    const key = await API.createDeviceKey(deviceId, label);
    showModal(`<h2 id="modalTitle">New API Key</h2>
      <p>Save this key now — it will not be shown again.</p>
      <div class="form-group"><label>API Key</label><input class="form-input" value="${esc(key.raw_key)}" readonly id="apiKeyValue" style="font-family:monospace;font-size:12px"></div>
      <div class="modal-actions"><button type="button" class="btn btn-secondary" id="copyKey2">Copy</button><button type="button" class="btn btn-primary" id="doneKey2">Done</button></div>`);
    document.getElementById('copyKey2').addEventListener('click', () => {
      navigator.clipboard.writeText(key.raw_key).then(() => toast('Copied')).catch(() => { document.getElementById('apiKeyValue').select(); });
    });
    document.getElementById('doneKey2').addEventListener('click', () => { closeModal(); loadDevicesPanel(); });
  });
}

async function showDeviceReadingsModal(deviceId, deviceName) {
  showModal(`<h2 id="modalTitle">Readings — ${esc(deviceName)}</h2>
    <div id="readingsContent" style="max-height:400px;overflow-y:auto"><p class="loading-text">Loading...</p></div>
    <div class="modal-actions"><button type="button" class="btn btn-secondary" id="closeReadings">Close</button></div>`);

  try {
    const readings = await API.getSensorReadings(deviceId, 50);
    const el = document.getElementById('readingsContent');
    if (!el) return;
    if (!readings.length) { el.innerHTML = '<p class="empty-text">No readings yet.</p>'; return; }
    el.innerHTML = `<table class="audit-table"><thead><tr><th>Time</th><th>Metric</th><th>Value</th></tr></thead><tbody>
      ${readings.map(r => `<tr><td style="white-space:nowrap">${formatDateTime(r.recorded_at)}</td><td>${esc(r.metric_id)}</td><td>${r.value}</td></tr>`).join('')}
    </tbody></table>`;
  } catch { document.getElementById('readingsContent').innerHTML = '<p class="empty-text">Could not load readings.</p>'; }

  document.getElementById('closeReadings').addEventListener('click', closeModal);
}

// === Webhooks Panel ===
async function loadWebhooksPanel() {
  const el = document.getElementById('webhooksList');
  if (!el) return;
  try {
    const webhooks = await API.getWebhooks();
    if (!webhooks.length) { el.innerHTML = '<div class="settings-item"><div class="settings-item-desc">No webhooks configured.</div></div>'; return; }
    el.innerHTML = webhooks.map(w => `
      <div class="settings-item">
        <div>
          <div class="settings-item-label">${esc(w.name)} <span class="badge badge-${w.is_active ? 'green' : 'red'}">${w.is_active ? 'Active' : 'Inactive'}</span></div>
          <div class="settings-item-desc">${esc(w.url)} — Events: ${w.events.map(e => esc(e)).join(', ') || 'none'}</div>
        </div>
        <div style="display:flex;gap:6px">
          <button class="btn btn-secondary btn-sm" type="button" data-test-webhook="${w.id}">Test</button>
          <button class="btn btn-secondary btn-sm" type="button" data-webhook-logs="${w.id}" data-webhook-name="${esc(w.name)}">Logs</button>
          <button class="btn btn-danger btn-sm" type="button" data-delete-webhook="${w.id}">Delete</button>
        </div>
      </div>`).join('');

    el.querySelectorAll('[data-test-webhook]').forEach(btn => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const result = await API.testWebhook(btn.dataset.testWebhook);
          toast(result.success ? `Test OK (${result.status})` : `Test failed (${result.status}): ${result.body?.slice(0, 100)}`);
        } catch { toast('Test failed'); }
        btn.disabled = false;
      });
    });
    el.querySelectorAll('[data-webhook-logs]').forEach(btn => {
      btn.addEventListener('click', () => showWebhookLogsModal(btn.dataset.webhookLogs, btn.dataset.webhookName));
    });
    el.querySelectorAll('[data-delete-webhook]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this webhook?')) return;
        await API.deleteWebhook(btn.dataset.deleteWebhook);
        toast('Webhook deleted');
        loadWebhooksPanel();
      });
    });
  } catch { el.innerHTML = '<div class="settings-item"><div class="settings-item-desc">Could not load webhooks.</div></div>'; }
}

function showCreateWebhookModal() {
  const events = ['sensor_reading', 'metric_alert', 'task_due', 'harvest'];
  showModal(`<h2 id="modalTitle">Add Webhook</h2>
    <div class="auth-error" id="modalError" role="alert"></div>
    <form id="createWebhookForm">
      <div class="form-group"><label for="wh-name">Name</label><input class="form-input" id="wh-name" name="name" required maxlength="100" aria-required="true"></div>
      <div class="form-group"><label for="wh-url">URL</label><input class="form-input" id="wh-url" name="url" type="url" required maxlength="2000" aria-required="true" placeholder="https://..."></div>
      <div class="form-group"><label for="wh-secret">Secret (optional, for HMAC signing)</label><input class="form-input" id="wh-secret" name="secret" maxlength="200"></div>
      <div class="form-group"><label>Events</label>
        ${events.map(e => `<label class="checkbox-label"><input type="checkbox" name="events" value="${e}"> ${e.replace(/_/g, ' ')}</label>`).join('')}
      </div>
      <div class="form-group"><label for="wh-retries">Retry Count</label><input class="form-input" id="wh-retries" name="retry_count" type="number" min="0" max="10" value="3"></div>
      <div class="modal-actions"><button type="button" class="btn btn-secondary" id="cancelWh">Cancel</button><button type="submit" class="btn btn-primary">Add Webhook</button></div>
    </form>`);
  document.getElementById('cancelWh').addEventListener('click', closeModal);
  document.getElementById('createWebhookForm').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const selectedEvents = fd.getAll('events');
    try {
      await API.createWebhook({ name: fd.get('name'), url: fd.get('url'), secret: fd.get('secret') || null, events: selectedEvents, retry_count: parseInt(fd.get('retry_count')) || 3 });
      closeModal();
      toast('Webhook created');
      loadWebhooksPanel();
    } catch (err) {
      const errEl = document.getElementById('modalError');
      if (errEl) { errEl.textContent = err.message || 'Failed to create webhook'; errEl.classList.add('visible'); }
    }
  });
}

async function showWebhookLogsModal(webhookId, webhookName) {
  showModal(`<h2 id="modalTitle">Webhook Logs — ${esc(webhookName)}</h2>
    <div id="whLogsContent" style="max-height:400px;overflow-y:auto"><p class="loading-text">Loading...</p></div>
    <div class="modal-actions"><button type="button" class="btn btn-secondary" id="closeWhLogs">Close</button></div>`);

  try {
    const logs = await API.getWebhookLogs(webhookId);
    const el = document.getElementById('whLogsContent');
    if (!el) return;
    if (!logs.length) { el.innerHTML = '<p class="empty-text">No webhook logs yet.</p>'; return; }
    el.innerHTML = `<table class="audit-table"><thead><tr><th>Time</th><th>Event</th><th>Status</th><th>Result</th></tr></thead><tbody>
      ${logs.map(l => `<tr><td style="white-space:nowrap">${formatDateTime(l.attempted_at)}</td><td>${esc(l.event)}</td>
        <td>${l.response_status || '-'}</td>
        <td><span class="badge badge-${l.success ? 'green' : 'red'}">${l.success ? 'OK' : 'Failed'}</span></td></tr>`).join('')}
    </tbody></table>`;
  } catch { document.getElementById('whLogsContent').innerHTML = '<p class="empty-text">Could not load logs.</p>'; }

  document.getElementById('closeWhLogs').addEventListener('click', closeModal);
}

function showCreateUserModal() {
  showModal(`<h2 id="modalTitle">Create User Account</h2>
    <p class="wizard-desc">The user will be required to change their password on first login.</p>
    <div class="auth-error" id="modalError" role="alert"></div>
    <form id="createUserForm">
      <div class="form-group"><label for="cu-username">Username</label><input class="form-input" id="cu-username" name="username" required minlength="3" maxlength="30" pattern="[a-zA-Z0-9_.-]+" aria-required="true"></div>
      <div class="form-group"><label for="cu-display">Display Name</label><input class="form-input" id="cu-display" name="display_name" required maxlength="50" aria-required="true"></div>
      <div class="form-group"><label for="cu-password">Temporary Password</label><input class="form-input" id="cu-password" name="password" type="password" required minlength="8" aria-required="true">
        <div class="form-hint">Min 8 characters, at least 1 letter and 1 number</div></div>
      <div class="form-group"><label class="checkbox-label"><input type="checkbox" id="cu-admin" name="is_admin"> Admin privileges</label></div>
      <div class="modal-actions"><button type="button" class="btn btn-secondary" id="cancelUser">Cancel</button><button type="submit" class="btn btn-primary">Create User</button></div></form>`);
  document.getElementById('cancelUser').addEventListener('click', closeModal);
  document.getElementById('createUserForm').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const result = await API.createUser({ username: fd.get('username'), display_name: fd.get('display_name'), password: fd.get('password'), is_admin: !!fd.get('is_admin') });
      if (result.error) { const el = document.getElementById('modalError'); el.textContent = result.error; el.classList.add('visible'); return; }
      closeModal();
      toast('User created');
      renderPage();
    } catch (err) { const el = document.getElementById('modalError'); el.textContent = 'Failed to create user'; el.classList.add('visible'); }
  });
}

function showResetPasswordModal(userId, username) {
  showModal(`<h2 id="modalTitle">Reset Password</h2>
    <p class="wizard-desc">Set a new temporary password for <strong>@${esc(username)}</strong>. They will be required to change it on next login.</p>
    <div class="auth-error" id="modalError" role="alert"></div>
    <form id="resetPasswordForm">
      <div class="form-group"><label for="rp-password">New Temporary Password</label><input class="form-input" id="rp-password" name="password" type="password" required minlength="8" aria-required="true">
        <div class="form-hint">Min 8 characters, at least 1 letter and 1 number</div></div>
      <div class="modal-actions"><button type="button" class="btn btn-secondary" id="cancelReset">Cancel</button><button type="submit" class="btn btn-primary">Reset Password</button></div></form>`);
  document.getElementById('cancelReset').addEventListener('click', closeModal);
  document.getElementById('resetPasswordForm').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const result = await API.resetUserPassword(userId, fd.get('password'));
      if (result.error) { const el = document.getElementById('modalError'); el.textContent = result.error; el.classList.add('visible'); return; }
      closeModal();
      toast('Password reset');
      renderPage();
    } catch (err) { const el = document.getElementById('modalError'); el.textContent = 'Failed to reset password'; el.classList.add('visible'); }
  });
}


export { renderSettings, loadLocationsPanel };
