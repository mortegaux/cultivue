import { state } from '../state.js';
import { esc, toast, getGardenCategory, CATEGORY_COLORS, CATEGORY_ICONS, getGardenTypeDisplay, daysAgo } from '../utils.js';
import { showDrawer, closeDrawer, showModal, initTagSelect, closeModal } from '../components/overlays.js';
import { renderPage, loadGardens } from '../app.js';
import { viewGardenDetail } from './gardens.js';
import { loadLocationsPanel } from './settings.js';

// ============================================
// === LOCATIONS
// ============================================
async function renderLocationsPage(main) {
  main.innerHTML = `
    <header class="page-header"><div><h1>Locations</h1></div>
      <button class="btn btn-primary" type="button" id="addLocationBtn">+ Add Location</button>
    </header>
    <div id="locationsList"><p class="loading-text">Loading...</p></div>
  `;
  document.getElementById('addLocationBtn').addEventListener('click', () => showCreateLocationModal(true));
  try {
    state.locations = await API.getLocations();
  } catch { /* use cached */ }
  const el = document.getElementById('locationsList');
  if (!state.locations.length) {
    el.innerHTML = `<div class="empty-state"><h3>No locations yet</h3><p>Add a location to organize your gardens.</p></div>`;
    return;
  }
  el.innerHTML = `<div class="card" style="padding:0">${state.locations.map(loc => `
    <button class="garden-row" type="button" data-location-id="${loc.id}">
      <span class="material-symbols-outlined garden-row-icon" style="color:var(--text-secondary)">location_on</span>
      <span class="garden-row-name">${esc(loc.name)}</span>
      <span class="garden-row-badges">
        <span class="badge badge-blue">${loc.garden_count} garden${loc.garden_count !== 1 ? 's' : ''}</span>
      </span>
      <span class="garden-row-metrics">
        ${loc.description ? `<span>${esc(loc.description)}</span>` : ''}
      </span>
    </button>
  `).join('')}</div>`;
  el.querySelectorAll('[data-location-id]').forEach(card => {
    card.addEventListener('click', () => showLocationDetail(card.dataset.locationId));
  });
}

async function showLocationDetail(locationId) {
  const loc = state.locations.find(l => l.id === locationId);
  if (!loc) return;

  showDrawer(`
    <div class="drawer-header">
      <h2 id="drawerTitle">${esc(loc.name)}</h2>
      <button class="drawer-close" id="closeDrawerBtn" type="button" aria-label="Close"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
    </div>
    <div class="drawer-body">
      ${loc.description ? `<p class="secondary-text" style="margin-bottom:16px">${esc(loc.description)}</p>` : ''}
      <div class="detail-grid" style="margin-bottom:20px">
        <div><div class="detail-label">Gardens</div><div class="detail-value">${loc.garden_count}</div></div>
        <div><div class="detail-label">Sort Order</div><div class="detail-value">${loc.sort_order || 0}</div></div>
      </div>
      <h3 class="section-heading" style="margin-top:0">Gardens at this location</h3>
      <div id="drawerLocationGardens"><p class="loading-text">Loading...</p></div>
    </div>
    <div class="drawer-actions">
      <button class="btn btn-danger btn-sm" type="button" id="deleteLocationBtn">Delete</button>
      <button class="btn btn-secondary" type="button" id="editLocationBtn">Edit</button>
    </div>`);

  document.getElementById('closeDrawerBtn').addEventListener('click', closeDrawer);
  document.getElementById('deleteLocationBtn').addEventListener('click', async () => {
    if (!confirm('Delete this location? Gardens at this location will keep their data but lose the location assignment.')) return;
    try {
      await API.deleteLocation(loc.id);
    } catch {
      toast('Failed to delete location', 'error');
      return;
    }
    closeDrawer();
    toast('Location deleted');
    state.locations = await API.getLocations().catch(() => state.locations);
    renderPage();
  });
  document.getElementById('editLocationBtn').addEventListener('click', () => {
    closeDrawer();
    showEditLocationModal(loc);
  });

  // Load gardens asynchronously into the drawer
  try {
    const gardens = await API.getLocationGardens(locationId);
    const el = document.getElementById('drawerLocationGardens');
    if (!el) return; // drawer was closed
    if (!gardens.length) {
      el.innerHTML = '<p class="empty-text">No gardens at this location.</p>';
      return;
    }
    const allStats = await Promise.all(gardens.map(g => API.getStats(g.id)));
    el.innerHTML = `<div style="display:flex;flex-direction:column;gap:12px">${gardens.map((garden, i) => {
      const stats = allStats[i];
      const category = getGardenCategory(garden);
      const catColor = CATEGORY_COLORS[category] || 'green';
      const catIcon = CATEGORY_ICONS[category] || 'eco';
      return `<button class="card garden-card" type="button" data-garden-id="${garden.id}" style="padding:16px">
        <div class="garden-card-header">
          <h3>${esc(garden.name)}</h3>
          <span class="badge badge-${catColor}"><span class="material-symbols-outlined badge-icon">${catIcon}</span> ${esc(getGardenTypeDisplay(garden))}</span>
        </div>
        <div class="grid-4">
          <div class="metric-card"><div class="metric-value">${stats.active_plants}</div><div class="metric-label">Plants</div></div>
          <div class="metric-card"><div class="metric-value">${stats.total_logs}</div><div class="metric-label">Logs</div></div>
          <div class="metric-card"><div class="metric-value">${stats.active_tasks}</div><div class="metric-label">Tasks</div></div>
          <div class="metric-card"><div class="metric-value">${daysAgo(garden.start_date)}d</div><div class="metric-label">Age</div></div>
        </div>
      </button>`;
    }).join('')}</div>`;
    el.querySelectorAll('.garden-card').forEach(card => {
      card.addEventListener('click', () => { closeDrawer(); viewGardenDetail(card.dataset.gardenId); });
    });
  } catch {
    const el = document.getElementById('drawerLocationGardens');
    if (el) el.innerHTML = '<p class="empty-text">Failed to load gardens.</p>';
  }
}


function showCreateLocationModal(fromLocationsPage) {
  const hasGardens = state.gardens.length > 0;
  const assignable = state.gardens.filter(g => !g.location_id);
  showModal(`<h2 id="modalTitle">Add Location</h2>
    <form id="locationForm">
      <div class="form-group"><label for="loc-name">Name <span class="required" aria-hidden="true">*</span></label><input class="form-input" id="loc-name" name="name" required maxlength="100" aria-required="true"></div>
      <div class="form-group"><label for="loc-desc">Description</label><textarea class="form-input" id="loc-desc" name="description" rows="2" maxlength="500"></textarea></div>
      ${hasGardens ? `<div class="form-group"><label>Assign Gardens</label><div class="tag-select" id="gardenTagSelect"></div>
        ${!assignable.length ? '<div class="form-hint">All gardens are already assigned to locations.</div>' : ''}
      </div>` : ''}
      <div class="form-group"><label for="loc-order">Sort Order</label><input class="form-input" id="loc-order" name="sort_order" type="number" min="0" value="0"></div>
      <div class="modal-actions"><button type="button" class="btn btn-secondary" id="cancelLoc">Cancel</button><button type="submit" class="btn btn-primary">Add Location</button></div>
    </form>`);

  let gardenSelect = { getSelected: () => [] };
  if (hasGardens) {
    const disabledIds = state.gardens.filter(g => g.location_id).map(g => g.id);
    gardenSelect = initTagSelect('gardenTagSelect', assignable, { placeholder: 'Search gardens...', labelKey: 'name', idKey: 'id' });
  }

  document.getElementById('cancelLoc').addEventListener('click', closeModal);
  document.getElementById('locationForm').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    let result;
    try {
      result = await API.createLocation({ name: fd.get('name'), description: fd.get('description') || null, sort_order: parseInt(fd.get('sort_order')) || 0 });
    } catch {
      toast('Failed to create location', 'error');
      return;
    }
    const gardenIds = gardenSelect.getSelected();
    if (gardenIds.length && result.id) {
      try {
        await Promise.all(gardenIds.map(gId => {
          const g = state.gardens.find(garden => garden.id === gId);
          if (!g) return;
          return API.updateGarden(gId, { name: g.name, garden_type_id: g.garden_type_id, system_type: g.garden_type_id || g.system_type, plant_types: g.plant_types, is_active: g.is_active, location_id: result.id });
        }));
        await loadGardens();
      } catch {
        toast('Location created, but assigning gardens failed', 'error');
      }
    }
    closeModal();
    toast('Location created');
    if (fromLocationsPage) {
      state.locations = await API.getLocations().catch(() => state.locations);
      renderPage();
    } else {
      loadLocationsPanel();
    }
  });
}

function showEditLocationModal(location) {
  showModal(`<h2 id="modalTitle">Edit Location</h2>
    <form id="locationForm">
      <div class="form-group"><label for="loc-name">Name <span class="required" aria-hidden="true">*</span></label><input class="form-input" id="loc-name" name="name" value="${esc(location.name)}" required maxlength="100" aria-required="true"></div>
      <div class="form-group"><label for="loc-desc">Description</label><textarea class="form-input" id="loc-desc" name="description" rows="2" maxlength="500">${esc(location.description || '')}</textarea></div>
      <div class="form-group"><label for="loc-order">Sort Order</label><input class="form-input" id="loc-order" name="sort_order" type="number" min="0" value="${location.sort_order || 0}"></div>
      <div class="modal-actions"><button type="button" class="btn btn-secondary" id="cancelLoc">Cancel</button><button type="submit" class="btn btn-primary">Save Changes</button></div>
    </form>`);
  document.getElementById('cancelLoc').addEventListener('click', closeModal);
  document.getElementById('locationForm').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await API.updateLocation(location.id, { name: fd.get('name'), description: fd.get('description') || null, sort_order: parseInt(fd.get('sort_order')) || 0 });
    } catch {
      toast('Failed to update location', 'error');
      return;
    }
    closeModal();
    toast('Location updated');
    state.locations = await API.getLocations().catch(() => state.locations);
    if (state.currentPage === 'locations') renderPage();
    else loadLocationsPanel();
  });
}


export { renderLocationsPage, showCreateLocationModal, showEditLocationModal };
