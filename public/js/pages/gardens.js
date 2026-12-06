import { loadGardens, navigateTo, renderPage } from '../app.js';
import { state } from '../state.js';
import { getGardenCategory, CATEGORY_COLORS, CATEGORY_ICONS, esc, getGardenTypeDisplay, daysAgo, getAvailableMetrics, formatDateTime, formatDate, toast, SYSTEM_TYPES, PLANT_TYPES } from '../utils.js';
import { toDisplayNumber, displayUnit } from '../units.js';
import { showAddPlantModal, renderPlantsGrid } from './plants.js';
import { showAddLogModal, renderLogsChart, renderLogsList, getSensorSeries } from './logs.js';
import { showAddTaskModal, renderTasksList } from './tasks.js';
import { showModal, closeModal } from '../components/overlays.js';

// ============================================
// === GARDENS PAGE
// ============================================
async function renderGardensPage(main) {
  main.innerHTML = `
    <header class="page-header"><div><h1>Gardens</h1></div>
      <button class="btn btn-primary" type="button" id="gardensNewBtn">+ New Garden</button>
    </header>
    <div id="gardensList"><p class="loading-text">Loading...</p></div>
  `;
  document.getElementById('gardensNewBtn').addEventListener('click', showCreateGardenModal);
  const el = document.getElementById('gardensList');
  try {
    await loadGardens();
    if (!state.gardens.length) {
      el.innerHTML = `<div class="empty-state"><h3>No gardens yet</h3><p>Create your first garden to start tracking.</p></div>`;
      return;
    }
    const allStats = await Promise.all(state.gardens.map(g => API.getStats(g.id)));
    el.innerHTML = `<div class="card" style="padding:0">${state.gardens.map((garden, i) => {
    const stats = allStats[i];
    const category = getGardenCategory(garden);
    const catColor = CATEGORY_COLORS[category] || 'green';
    const catIcon = CATEGORY_ICONS[category] || 'eco';
    return `<button class="garden-row" type="button" data-garden-id="${garden.id}">
      <span class="material-symbols-outlined garden-row-icon" style="color:var(--${catColor === 'green' ? 'green' : catColor === 'blue' ? 'secondary' : catColor === 'orange' ? 'warning' : 'green'})">${catIcon}</span>
      <span class="garden-row-name">${esc(garden.name)}</span>
      <span class="garden-row-badges">
        <span class="badge badge-${catColor}">${esc(getGardenTypeDisplay(garden))}</span>
        ${garden.location_name ? `<span class="badge badge-purple">${esc(garden.location_name)}</span>` : ''}
      </span>
      <span class="garden-row-metrics">
        <span>${stats.active_plants} Plants</span>
        <span>${stats.total_logs} Logs</span>
        <span>${stats.active_tasks} Tasks</span>
        <span>${daysAgo(garden.start_date)}d</span>
      </span>
    </button>`;
  }).join('')}</div>`;
    el.querySelectorAll('.garden-row').forEach(card => {
      card.addEventListener('click', () => viewGardenDetail(card.dataset.gardenId));
    });
  } catch {
    el.innerHTML = '<p class="empty-text">Failed to load gardens.</p>';
    toast('Failed to load gardens', 'error');
  }
}

function viewGardenDetail(id) {
  state.selectedGardenId = id;
  state._gardenDetailTab = 'plants';
  navigateTo('garden-detail');
}

async function renderGardenDetailPage(main, garden) {
  const tab = state._gardenDetailTab || 'plants';
  let stats;
  try {
    stats = await API.getStats(garden.id);
  } catch {
    main.innerHTML = '<p class="empty-text">Failed to load garden details.</p>';
    toast('Failed to load garden', 'error');
    return;
  }
  const category = getGardenCategory(garden);
  const catColor = CATEGORY_COLORS[category] || 'green';
  const catIcon = CATEGORY_ICONS[category] || 'eco';

  // Build latest reading strip if available
  let latestReadingHtml = '';
  if (stats.latest_log && stats.latest_log.metric_data) {
    const md = stats.latest_log.metric_data;
    const availMetrics = await getAvailableMetrics(garden);
    const pills = availMetrics.map(m => {
      const val = md[m.id] ?? null;
      if (val == null) return '';
      const shown = toDisplayNumber(val, m);
      const formatted = typeof shown === 'number' && m.decimal_places != null ? shown.toFixed(m.decimal_places) : shown;
      const unit = displayUnit(m);
      const inRange = m.ideal_min != null && m.ideal_max != null
        ? (val >= m.ideal_min && val <= m.ideal_max ? 'good' : val >= m.ideal_min * 0.8 && val <= m.ideal_max * 1.2 ? 'warn' : 'bad')
        : '';
      return `<div class="reading-pill"><span class="health-dot ${inRange ? 'health-' + inRange : ''}"></span><span class="reading-val">${formatted}</span>${unit ? `<span class="reading-unit">${esc(unit)}</span>` : ''}<span class="reading-name">${esc(m.name)}</span></div>`;
    }).filter(Boolean).join('');
    if (pills) {
      latestReadingHtml = `<div class="garden-latest-reading">
        <span class="reading-label">Latest Reading</span>
        <div class="reading-pills">${pills}</div>
        <span class="reading-time">${formatDateTime(stats.latest_log.timestamp)}</span>
      </div>`;
    }
  }

  main.innerHTML = `
    <p class="subtitle" style="margin-bottom:8px"><button class="link-btn" type="button" id="backToGardens">Gardens</button> / ${esc(garden.name)}</p>
    <div class="card garden-hero border-${catColor}">
      <div class="garden-hero-icon metric-icon ${catColor}"><span class="material-symbols-outlined">${catIcon}</span></div>
      <div class="garden-hero-info">
        <h1>${esc(garden.name)}</h1>
        <div class="garden-hero-badges">
          <span class="badge badge-${catColor}"><span class="material-symbols-outlined badge-icon">${catIcon}</span> ${esc(getGardenTypeDisplay(garden))}</span>
          ${garden.location_name ? `<span class="badge badge-purple">${esc(garden.location_name)}</span>` : ''}
        </div>
        <div class="garden-hero-subtitle">
          <span>Started ${formatDate(garden.start_date)}</span>
          ${garden.location_name ? `<span><span class="material-symbols-outlined" style="font-size:14px;vertical-align:-2px">location_on</span> ${esc(garden.location_name)}</span>` : ''}
        </div>
      </div>
      <div class="garden-hero-actions">
        <button class="btn btn-secondary btn-sm" type="button" id="editGardenBtn" aria-label="Edit garden">Edit</button>
        <button class="btn btn-danger btn-sm" type="button" id="deleteGardenBtn" aria-label="Delete garden">Delete</button>
      </div>
    </div>
    <div class="garden-stat-strip">
      <div class="garden-stat-card"><div class="metric-icon green"><span class="material-symbols-outlined">potted_plant</span></div><div><div class="metric-value">${stats.active_plants}</div><div class="metric-label">Plants</div></div></div>
      <div class="garden-stat-card"><div class="metric-icon blue"><span class="material-symbols-outlined">monitoring</span></div><div><div class="metric-value">${stats.total_logs}</div><div class="metric-label">Logs</div></div></div>
      <div class="garden-stat-card"><div class="metric-icon amber"><span class="material-symbols-outlined">checklist</span></div><div><div class="metric-value">${stats.active_tasks}</div><div class="metric-label">Tasks</div></div></div>
      <div class="garden-stat-card"><div class="metric-icon green"><span class="material-symbols-outlined">calendar_today</span></div><div><div class="metric-value">${daysAgo(garden.start_date)}d</div><div class="metric-label">Age</div></div></div>
    </div>
    ${latestReadingHtml}
    <div class="tabs" style="max-width:400px" role="tablist">
      <button class="tab ${tab === 'plants' ? 'active' : ''}" role="tab" aria-selected="${tab === 'plants'}" data-tab="plants" type="button">Plants</button>
      <button class="tab ${tab === 'logs' ? 'active' : ''}" role="tab" aria-selected="${tab === 'logs'}" data-tab="logs" type="button">Logs</button>
      <button class="tab ${tab === 'tasks' ? 'active' : ''}" role="tab" aria-selected="${tab === 'tasks'}" data-tab="tasks" type="button">Tasks</button>
    </div>
    <div id="gardenDetailContent" role="tabpanel"></div>
  `;

  document.getElementById('backToGardens').addEventListener('click', () => navigateTo('gardens'));
  document.getElementById('editGardenBtn').addEventListener('click', () => showEditGardenModal(garden));
  document.getElementById('deleteGardenBtn').addEventListener('click', () => deleteGarden(garden.id));

  main.querySelectorAll('.tabs .tab').forEach(tabBtn => {
    tabBtn.addEventListener('click', () => {
      state._gardenDetailTab = tabBtn.dataset.tab;
      main.querySelectorAll('.tabs .tab').forEach(t => { t.classList.remove('active'); t.setAttribute('aria-selected', 'false'); });
      tabBtn.classList.add('active');
      tabBtn.setAttribute('aria-selected', 'true');
      renderGardenDetailTab(garden, tabBtn.dataset.tab);
    });
  });

  await renderGardenDetailTab(garden, tab);
}

async function renderGardenDetailTab(garden, tab) {
  const container = document.getElementById('gardenDetailContent');
  if (!container) return;

  if (tab === 'plants') {
    let plants;
    try {
      plants = await API.getPlants(garden.id);
    } catch {
      container.innerHTML = '<p class="empty-text">Failed to load plants.</p>';
      toast('Failed to load plants', 'error');
      return;
    }
    window._plants = plants;
    const active = plants.filter(p => p.is_active);
    container.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
        <span class="secondary-text">${active.length} active plant${active.length !== 1 ? 's' : ''}</span>
        <button class="btn btn-primary" type="button" id="addPlantBtn">+ Add Plant</button>
      </div>
      <div id="gardenPlantsList"></div>
    `;
    document.getElementById('addPlantBtn').addEventListener('click', () => showAddPlantModal(garden.id));
    renderPlantsGrid(active, document.getElementById('gardenPlantsList'));
  } else if (tab === 'logs') {
    container.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:8px">
        <div></div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-secondary btn-sm" type="button" id="exportLogsBtn">Export CSV</button>
          <button class="btn btn-primary" type="button" id="addLogBtn">+ Add Log</button>
        </div>
      </div>
      <div class="content-split"><div>
        <div class="metric-tabs" role="tablist" aria-label="Metric selector" id="metricTabs"></div>
        <div class="card"><div class="chart-container"><canvas id="logsChart"></canvas></div></div></div>
        <div><div class="card" style="padding:0">
          <div style="padding:16px 20px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center"><h3>Recent Logs</h3><span id="logCount" class="secondary-text"></span></div>
          <div id="logsList" style="padding:0 20px;max-height:400px;overflow-y:auto"></div></div></div></div>`;

    document.getElementById('addLogBtn').addEventListener('click', () => showAddLogModal(garden));
    document.getElementById('exportLogsBtn').addEventListener('click', () => API.exportLogs(garden.id));

    let logs;
    try {
      logs = await API.getLogs(garden.id);
    } catch {
      container.innerHTML = '<p class="empty-text">Failed to load activity logs.</p>';
      toast('Failed to load logs', 'error');
      return;
    }
    document.getElementById('logCount').textContent = `${logs.length} entries`;

    // Build metric tabs from garden type
    const availableMetrics = await getAvailableMetrics(garden);
    const tabsEl = document.getElementById('metricTabs');
    const defaultMetric = availableMetrics[0]?.id || 'ph';
    tabsEl.innerHTML = availableMetrics.slice(0, 6).map((m, i) => `<button class="metric-tab ${i === 0 ? 'active' : ''}" role="tab" aria-selected="${i === 0}" data-metric="${m.id}" type="button">${esc(m.name)}</button>`).join('');

    // Overlay downsampled sensor telemetry for the selected metric (#21).
    const renderChartForMetric = async (metricId) => {
      const series = await getSensorSeries(garden.id, metricId);
      renderLogsChart(logs, metricId, availableMetrics, series);
    };

    tabsEl.querySelectorAll('.metric-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        tabsEl.querySelectorAll('.metric-tab').forEach(t => { t.classList.remove('active'); t.setAttribute('aria-selected', 'false'); });
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');
        renderChartForMetric(btn.dataset.metric);
      });
    });

    renderChartForMetric(defaultMetric);
    renderLogsList(logs, availableMetrics);
  } else if (tab === 'tasks') {
    container.innerHTML = `
      <div style="display:flex;justify-content:flex-end;margin-bottom:16px">
        <button class="btn btn-primary" type="button" id="addTaskBtn">+ Add Task</button>
      </div>
      <div class="tabs" style="max-width:300px" role="tablist">
        <button class="tab active" role="tab" aria-selected="true" data-tab="active" type="button">Active</button>
        <button class="tab" role="tab" aria-selected="false" data-tab="completed" type="button">Completed</button>
      </div>
      <div id="tasksList"></div>`;
    document.getElementById('addTaskBtn').addEventListener('click', () => showAddTaskModal(garden.id));
    container.querySelectorAll('.tabs .tab').forEach(btn => {
      btn.addEventListener('click', () => {
        container.querySelectorAll('.tabs .tab').forEach(t => { t.classList.remove('active'); t.setAttribute('aria-selected', 'false'); });
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');
        renderTasksList(window._tasks, btn.dataset.tab);
      });
    });
    let tasks;
    try {
      tasks = await API.getTasks(garden.id);
    } catch {
      container.innerHTML = '<p class="empty-text">Failed to load tasks.</p>';
      toast('Failed to load tasks', 'error');
      return;
    }
    window._tasks = tasks;
    renderTasksList(tasks, 'active');
  }
}


function renderLocationField(selectedId) {
  return `<div class="form-group"><label for="gf-location">Location</label>
    <div style="display:flex;gap:8px;align-items:start">
      <select class="form-input" id="gf-location" name="location_id" style="flex:1">
        <option value="">None</option>
        ${state.locations.map(l => `<option value="${l.id}" ${selectedId === l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}
        <option value="__new__">+ Create New Location</option>
      </select>
    </div>
    <div id="newLocationInline" hidden style="margin-top:8px">
      <div style="display:flex;gap:8px;align-items:center">
        <input class="form-input" id="newLocName" placeholder="Location name" style="flex:1">
        <button type="button" class="btn btn-primary btn-sm" id="createLocInlineBtn">Add</button>
        <button type="button" class="btn btn-secondary btn-sm" id="cancelLocInlineBtn">Cancel</button>
      </div>
    </div>
  </div>`;
}

function setupLocationField() {
  const select = document.getElementById('gf-location');
  const inline = document.getElementById('newLocationInline');
  if (!select || !inline) return;

  select.addEventListener('change', () => {
    if (select.value === '__new__') {
      inline.hidden = false;
      document.getElementById('newLocName').focus();
    } else {
      inline.hidden = true;
    }
  });

  document.getElementById('cancelLocInlineBtn').addEventListener('click', () => {
    inline.hidden = true;
    select.value = '';
  });

  document.getElementById('createLocInlineBtn').addEventListener('click', async () => {
    const name = document.getElementById('newLocName').value.trim();
    if (!name) { document.getElementById('newLocName').focus(); return; }
    try {
      const result = await API.createLocation({ name, description: null, sort_order: 0 });
      state.locations = await API.getLocations().catch(() => state.locations);
      // Add new option and select it
      const opt = document.createElement('option');
      opt.value = result.id;
      opt.textContent = name;
      select.insertBefore(opt, select.querySelector('[value="__new__"]'));
      select.value = result.id;
      inline.hidden = true;
      document.getElementById('newLocName').value = '';
      toast('Location created');
    } catch {
      toast('Failed to create location', 'error');
    }
  });
}

function showCreateGardenModal() {
  const enabledTypes = state.gardenTypes.filter(t => t.is_enabled);
  const categories = {};
  for (const t of enabledTypes) {
    if (!categories[t.category]) categories[t.category] = [];
    categories[t.category].push(t);
  }
  const catNames = { hydroponic: 'Hydroponic', soil: 'Soil', container: 'Container', aquaponics: 'Aquaponics' };

  showModal(`
    <h2 id="modalTitle">Create New Garden</h2>
    <form id="gardenForm">
      <div class="form-group"><label for="gf-name">Garden Name <span class="required" aria-hidden="true">*</span></label>
        <input class="form-input" id="gf-name" name="name" placeholder="My Garden" required aria-required="true"></div>
      <div class="form-group"><label for="gf-type">Garden Type <span class="required" aria-hidden="true">*</span></label>
        <select class="form-input" id="gf-type" name="garden_type_id" required aria-required="true">
          ${Object.entries(categories).map(([cat, items]) => `
            <optgroup label="${catNames[cat] || cat}">
              ${items.map(t => `<option value="${t.id}">${esc(t.display_name)}</option>`).join('')}
            </optgroup>
          `).join('')}
          ${!enabledTypes.length ? Object.entries(SYSTEM_TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('') : ''}
        </select></div>
      ${renderLocationField(null)}
      <div class="form-group"><label>Plant Types</label>
        <div class="checkbox-group">${PLANT_TYPES.map(t => `<label class="checkbox-label"><input type="checkbox" name="plant_types" value="${t}"> ${t.charAt(0).toUpperCase() + t.slice(1)}</label>`).join('')}</div></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" id="cancelGarden">Cancel</button>
        <button type="submit" class="btn btn-primary">Create</button></div>
    </form>
  `);
  setupLocationField();
  document.getElementById('cancelGarden').addEventListener('click', closeModal);
  document.getElementById('gardenForm').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const plant_types = fd.getAll('plant_types');
    if (!plant_types.length) plant_types.push('other');
    const gardenTypeId = fd.get('garden_type_id');
    const locationId = fd.get('location_id');
    try {
      await API.createGarden({ name: fd.get('name'), garden_type_id: gardenTypeId, system_type: gardenTypeId, plant_types, start_date: new Date().toISOString(), location_id: locationId && locationId !== '__new__' ? locationId : null });
    } catch {
      toast('Failed to create garden', 'error');
      return;
    }
    closeModal();
    toast('Garden created');
    await loadGardens();
    renderPage();
  });
}

function showEditGardenModal(garden) {
  const enabledTypes = state.gardenTypes.filter(t => t.is_enabled);
  const categories = {};
  for (const t of enabledTypes) {
    if (!categories[t.category]) categories[t.category] = [];
    categories[t.category].push(t);
  }
  const catNames = { hydroponic: 'Hydroponic', soil: 'Soil', container: 'Container', aquaponics: 'Aquaponics' };
  const plantTypes = garden.plant_types || [];

  showModal(`
    <h2 id="modalTitle">Edit Garden</h2>
    <form id="gardenForm">
      <div class="form-group"><label for="gf-name">Garden Name <span class="required" aria-hidden="true">*</span></label>
        <input class="form-input" id="gf-name" name="name" value="${esc(garden.name)}" required aria-required="true"></div>
      <div class="form-group"><label for="gf-type">Garden Type</label>
        <select class="form-input" id="gf-type" name="garden_type_id">
          ${Object.entries(categories).map(([cat, items]) => `
            <optgroup label="${catNames[cat] || cat}">
              ${items.map(t => `<option value="${t.id}" ${garden.garden_type_id === t.id ? 'selected' : ''}>${esc(t.display_name)}</option>`).join('')}
            </optgroup>
          `).join('')}
        </select></div>
      ${renderLocationField(garden.location_id)}
      <div class="form-group"><label>Plant Types</label>
        <div class="checkbox-group">${PLANT_TYPES.map(t => `<label class="checkbox-label"><input type="checkbox" name="plant_types" value="${t}" ${plantTypes.includes(t) ? 'checked' : ''}> ${t.charAt(0).toUpperCase() + t.slice(1)}</label>`).join('')}</div></div>
      <div class="form-group"><label class="checkbox-label"><input type="checkbox" name="is_active" ${garden.is_active ? 'checked' : ''}> Active</label></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" id="cancelEdit">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Changes</button></div>
    </form>
  `);
  setupLocationField();
  document.getElementById('cancelEdit').addEventListener('click', closeModal);
  document.getElementById('gardenForm').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const plant_types = fd.getAll('plant_types');
    if (!plant_types.length) plant_types.push('other');
    const locationId = fd.get('location_id');
    try {
      await API.updateGarden(garden.id, {
        name: fd.get('name'),
        garden_type_id: fd.get('garden_type_id'),
        system_type: fd.get('garden_type_id') || garden.system_type,
        plant_types,
        is_active: !!fd.get('is_active'),
        location_id: locationId && locationId !== '__new__' ? locationId : null,
      });
    } catch {
      toast('Failed to update garden', 'error');
      return;
    }
    closeModal();
    toast('Garden updated');
    await loadGardens();
    renderPage();
  });
}

async function deleteGarden(id) {
  // Get impact count
  let stats;
  try {
    stats = await API.getStats(id);
  } catch {
    toast('Failed to load garden stats', 'error');
    return;
  }
  const msg = `Delete this garden? This will also delete ${stats.active_plants} plant(s), ${stats.total_logs} log(s), and ${stats.active_tasks} task(s). This cannot be undone.`;
  if (!confirm(msg)) return;
  try {
    await API.deleteGarden(id);
  } catch {
    toast('Failed to delete garden', 'error');
    return;
  }
  if (state.selectedGardenId === id) state.selectedGardenId = null;
  toast('Garden deleted');
  await loadGardens();
  renderPage();
}


export { renderGardensPage, viewGardenDetail, renderGardenDetailPage, showCreateGardenModal };
