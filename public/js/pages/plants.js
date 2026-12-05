import { state } from '../state.js';
import { esc, ALL_STAGES, formatStage, PLANT_ICONS, STAGE_COLORS, stagesForType, toast, todayLocal, PLANT_TYPES, getSeedName, formatPlantType, formatDate, toDateInputValue } from '../utils.js';
import { showCreateGardenModal } from './gardens.js';
import { showModal, closeModal, showDrawer, closeDrawer } from '../components/overlays.js';
import { renderPage } from '../app.js';

// ============================================
// === PLANTS
// ============================================
async function renderPlants(main) {
  const locations = [...new Set(state.gardens.map(g => g.location_name).filter(Boolean))].sort();
  main.innerHTML = `<header class="page-header"><div><h1>All Plants</h1></div>
    ${state.gardens.length ? '<button class="btn btn-primary" type="button" id="addPlantGlobalBtn">+ New Plant</button>' : ''}
    </header>
    <div style="display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap">
      <select class="form-input" id="gardenFilter" style="width:auto" aria-label="Filter by garden"><option value="">All Gardens</option>${state.gardens.map(g => `<option value="${g.id}">${esc(g.name)}</option>`).join('')}</select>
      ${locations.length ? `<select class="form-input" id="locationFilter" style="width:auto" aria-label="Filter by location"><option value="">All Locations</option>${locations.map(l => `<option value="${esc(l)}">${esc(l)}</option>`).join('')}</select>` : ''}
      <select class="form-input" id="stageFilter" style="width:auto" aria-label="Filter by growth stage"><option value="">All Stages</option>${ALL_STAGES.map(s => `<option value="${s}">${formatStage(s)}</option>`).join('')}</select>
    </div>
    <div id="plantsList"><p class="loading-text">Loading...</p></div>`;

  if (state.gardens.length) {
    document.getElementById('addPlantGlobalBtn').addEventListener('click', () => showAddPlantModal(null));
  }

  if (!state.gardens.length) {
    document.getElementById('plantsList').innerHTML = '<div class="empty-state"><h3>No gardens yet</h3><p>Create a garden from the Dashboard first.</p></div>';
    return;
  }

  let allPlantArrays;
  try {
    allPlantArrays = await Promise.all(state.gardens.map(g => API.getPlants(g.id)));
  } catch {
    document.getElementById('plantsList').innerHTML = '<p class="empty-text">Failed to load plants.</p>';
    toast('Failed to load plants', 'error');
    return;
  }
  const allPlants = [];
  allPlantArrays.forEach((plants, i) => {
    const g = state.gardens[i];
    plants.forEach(p => { p._gardenName = g.name; p._gardenId = g.id; p._locationName = g.location_name || ''; allPlants.push(p); });
  });
  window._plants = allPlants;

  function applyPlantFilters() {
    const garden = document.getElementById('gardenFilter').value;
    const location = document.getElementById('locationFilter')?.value || '';
    const stage = document.getElementById('stageFilter').value;
    const filtered = allPlants.filter(p => p.is_active
      && (!garden || p._gardenId === garden)
      && (!location || p._locationName === location)
      && (!stage || p.current_stage === stage));
    renderPlantsGrid(filtered, document.getElementById('plantsList'), true);
  }

  applyPlantFilters();
  document.getElementById('gardenFilter').addEventListener('change', applyPlantFilters);
  document.getElementById('locationFilter')?.addEventListener('change', applyPlantFilters);
  document.getElementById('stageFilter').addEventListener('change', applyPlantFilters);
}

function renderPlantsGrid(plants, el, showGarden = false) {
  if (!plants.length) { el.innerHTML = '<div class="empty-state"><h3>No plants yet</h3><p>Add plants from within a garden.</p></div>'; return; }
  el.innerHTML = `<div class="card" style="padding:0">${plants.map(plant => {
    return `<button class="garden-row" type="button" data-plant-id="${plant.id}">
      <span class="material-symbols-outlined garden-row-icon">${PLANT_ICONS[plant.plant_type] || 'eco'}</span>
      <span class="garden-row-name">${esc(plant.name)}</span>
      <span class="garden-row-badges">
        <span class="badge badge-${STAGE_COLORS[plant.current_stage] || 'gray'}">${esc(formatStage(plant.current_stage))}</span>
        ${showGarden && plant._gardenName ? `<span class="badge badge-blue">${esc(plant._gardenName)}</span>` : ''}
      </span>
    </button>`;
  }).join('')}</div>`;
  el.querySelectorAll('[data-plant-id]').forEach(card => {
    card.addEventListener('click', () => showPlantDetail(card.dataset.plantId));
  });
}

// Show the right fields for the plant kind. Houseplants are bought, not
// grown from seed: "Seeded Date" becomes "Acquired Date", the stage list
// switches to the houseplant lifecycle, and seed/hydro fields are hidden.
function applyPlantTypeFields(plantType) {
  const isHouseplant = plantType === 'houseplant';
  const seededLabel = document.getElementById('pf-seeded-label');
  if (seededLabel) seededLabel.textContent = isHouseplant ? 'Acquired Date' : 'Seeded Date';
  const stageSelect = document.getElementById('pf-stage');
  if (stageSelect) {
    const current = stageSelect.value;
    const stages = stagesForType(plantType);
    stageSelect.innerHTML = stages.map(s => `<option value="${s}">${formatStage(s)}</option>`).join('');
    stageSelect.value = stages.includes(current) ? current : stages[0];
  }
  const seedRow = document.getElementById('pf-seed-row');
  if (seedRow) seedRow.hidden = isHouseplant;
  const hydroRow = document.getElementById('pf-hydro-row');
  if (hydroRow) hydroRow.hidden = isHouseplant;
  const harvestRow = document.getElementById('pf-harvest-row');
  if (harvestRow) harvestRow.hidden = isHouseplant;
  const yieldField = document.getElementById('pf-yield-field');
  if (yieldField) yieldField.hidden = isHouseplant;
}

function showAddPlantModal(gardenId, initialData = {}) {
  if (!gardenId && !state.gardens.length) {
    toast('Create a garden first before adding plants', 'error');
    showCreateGardenModal();
    return;
  }
  const showGardenPicker = !gardenId && state.gardens.length > 0;
  const defaultGardenId = gardenId || initialData.garden_id || state.selectedGardenId || (state.gardens[0]?.id);
  const nameVal = initialData.name || '';
  const qtyVal = initialData.quantity || 1;
  const plantTypeVal = initialData.plant_type || 'vegetables';
  const speciesVal = initialData.species || initialData.name || '';
  const seededDateVal = initialData.seeded_date || todayLocal();
  const stageVal = initialData.current_stage || (plantTypeVal === 'houseplant' ? 'acquired' : 'seed');
  const seedIdVal = initialData.seed_id || '';
  const initialPhVal = initialData.initial_ph != null ? initialData.initial_ph : '';
  const initialPpmVal = initialData.initial_ppm != null ? initialData.initial_ppm : '';
  const notesVal = initialData.notes || '';

  showModal(`<h2 id="modalTitle">${initialData.name ? `Add Plant: ${esc(initialData.name)}` : 'Add New Plant'}</h2><form id="plantForm">
    ${showGardenPicker ? `<div class="form-group"><label for="pf-garden">Garden <span class="required" aria-hidden="true">*</span></label><select class="form-input" id="pf-garden" name="garden_id" required aria-required="true">${state.gardens.map(g => `<option value="${g.id}" ${g.id === defaultGardenId ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></div>` : ''}
    <div class="form-row"><div class="form-group" style="flex:1"><label for="pf-name">Plant Name <span class="required" aria-hidden="true">*</span></label><input class="form-input" id="pf-name" name="name" placeholder="e.g., Cherry Tomato" value="${esc(nameVal)}" required aria-required="true"></div>
      <div class="form-group" style="max-width:100px"><label for="pf-qty">Quantity</label><input class="form-input" id="pf-qty" name="quantity" type="number" min="1" max="100" value="${qtyVal}"></div></div>
    <div class="form-hint" id="qtyHint" ${qtyVal <= 1 ? 'hidden' : ''} style="margin-top:-12px;margin-bottom:12px">Plants will be named "Name #1", "Name #2", etc.</div>
    <div class="form-row"><div class="form-group"><label for="pf-type">Plant Type <span class="required" aria-hidden="true">*</span></label><select class="form-input" id="pf-type" name="plant_type" required aria-required="true">${PLANT_TYPES.map(t => `<option value="${t}" ${t === plantTypeVal ? 'selected' : ''}>${t.charAt(0).toUpperCase() + t.slice(1)}</option>`).join('')}</select></div>
      <div class="form-group"><label for="pf-species">Species <span class="required" aria-hidden="true">*</span></label><input class="form-input" id="pf-species" name="species" placeholder="e.g., Cherry Tomato" value="${esc(speciesVal)}" required aria-required="true"></div></div>
    <div class="form-row"><div class="form-group"><label for="pf-seeded" id="pf-seeded-label">Seeded Date</label><input class="form-input" id="pf-seeded" name="seeded_date" type="date" value="${seededDateVal}"></div>
      <div class="form-group"><label for="pf-stage">Growth Stage</label><select class="form-input" id="pf-stage" name="current_stage">${stagesForType(plantTypeVal).map(s => `<option value="${s}" ${s === stageVal ? 'selected' : ''}>${formatStage(s)}</option>`).join('')}</select></div></div>
    ${state.seeds.length ? `<div class="form-group" id="pf-seed-row"><label for="pf-seed">Seed Source</label><select class="form-input" id="pf-seed" name="seed_id"><option value="">None</option>${state.seeds.map(s => `<option value="${s.id}" ${s.id === seedIdVal ? 'selected' : ''}>${esc(s.name)}${s.variety ? ' — ' + esc(s.variety) : ''}</option>`).join('')}</select></div>` : ''}
    <div class="form-row" id="pf-hydro-row"><div class="form-group"><label for="pf-ph">Initial pH</label><input class="form-input" id="pf-ph" name="initial_ph" type="number" step="0.1" placeholder="6.0" value="${initialPhVal}"></div>
      <div class="form-group"><label for="pf-ppm">Initial PPM</label><input class="form-input" id="pf-ppm" name="initial_ppm" type="number" placeholder="800" value="${initialPpmVal}"></div></div>
    <div class="form-group"><label for="pf-notes">Notes</label><textarea class="form-input" id="pf-notes" name="notes" rows="2" placeholder="Any notes...">${esc(notesVal)}</textarea></div>
    <div class="modal-actions"><button type="button" class="btn btn-secondary" id="cancelPlant">Cancel</button><button type="submit" class="btn btn-primary">Add Plant</button></div></form>`);
  document.getElementById('cancelPlant').addEventListener('click', closeModal);
  document.getElementById('pf-qty').addEventListener('input', e => {
    document.getElementById('qtyHint').hidden = parseInt(e.target.value) <= 1;
  });
  document.getElementById('pf-type').addEventListener('change', e => applyPlantTypeFields(e.target.value));
  applyPlantTypeFields(document.getElementById('pf-type').value);
  if (stageVal) {
    const sEl = document.getElementById('pf-stage');
    if (sEl && Array.from(sEl.options).some(o => o.value === stageVal)) {
      sEl.value = stageVal;
    }
  }
  document.getElementById('plantForm').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const targetGardenId = gardenId || fd.get('garden_id');
    const qty = Math.min(Math.max(parseInt(fd.get('quantity')) || 1, 1), 100);
    const baseName = fd.get('name');
    const plantData = {
      plant_type: fd.get('plant_type'), species: fd.get('species'),
      seeded_date: fd.get('seeded_date') || null,
      current_stage: fd.get('current_stage'), initial_ph: fd.get('initial_ph') ? parseFloat(fd.get('initial_ph')) : null,
      initial_ppm: fd.get('initial_ppm') ? parseInt(fd.get('initial_ppm')) : null, notes: fd.get('notes') || null,
      seed_id: fd.get('plant_type') === 'houseplant' ? null : (fd.get('seed_id') || null)
    };
    const promises = [];
    for (let i = 0; i < qty; i++) {
      const name = qty > 1 ? `${baseName} #${i + 1}` : baseName;
      promises.push(API.createPlant(targetGardenId, { ...plantData, name }));
    }
    try {
      await Promise.all(promises);
    } catch {
      toast('Failed to add plant', 'error');
      return;
    }
    closeModal();
    toast(qty > 1 ? `${qty} plants added` : `Plant "${baseName}" added`);
    renderPage();
  });
}

function showPlantDetail(id) {
  const plant = (window._plants || []).find(p => p.id === id);
  if (!plant) return;

  const seedName = getSeedName(plant.seed_id);
  const canFail = plant.is_active && ['seed', 'germination', 'seedling'].includes(plant.current_stage);
  showDrawer(`
    <div class="drawer-header">
      <h2 id="drawerTitle">${esc(plant.name)}</h2>
      <button class="drawer-close" id="closeDrawerBtn" type="button" aria-label="Close"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
    </div>
    <div class="drawer-body">
      <div style="margin-bottom:16px;display:flex;gap:8px;flex-wrap:wrap">
        <span class="badge badge-${STAGE_COLORS[plant.current_stage] || 'gray'}">${esc(formatStage(plant.current_stage))}</span>
        <span class="badge badge-gray">${esc(formatPlantType(plant.plant_type))}</span>
        ${seedName ? `<span class="badge badge-green">Seed: ${esc(seedName)}</span>` : ''}
      </div>
      <div class="detail-grid">
        <div><div class="detail-label">Species</div><div class="detail-value">${esc(plant.species)}</div></div>
        <div><div class="detail-label">${plant.plant_type === 'houseplant' ? 'Acquired' : 'Seeded'}</div><div class="detail-value">${formatDate(plant.seeded_date)}</div></div>
        <div><div class="detail-label">Transplanted</div><div class="detail-value">${formatDate(plant.transplanted_date)}</div></div>
        ${plant.plant_type === 'houseplant' ? '' : `
        <div><div class="detail-label">Initial pH</div><div class="detail-value">${plant.initial_ph ?? '--'}</div></div>
        <div><div class="detail-label">Initial PPM</div><div class="detail-value">${plant.initial_ppm ?? '--'}</div></div>
        <div><div class="detail-label">Harvest Date</div><div class="detail-value">${formatDate(plant.harvest_date)}</div></div>`}
        ${plant.yield_amount ? `<div><div class="detail-label">Yield</div><div class="detail-value">${plant.yield_amount}</div></div>` : ''}
      </div>
      ${plant.notes ? `<div class="detail-notes">${esc(plant.notes)}</div>` : ''}
    </div>
    <div class="drawer-actions">
      ${canFail ? '<button class="btn btn-danger btn-sm" type="button" id="failPlantBtn">Mark as Failed</button>' : ''}
      <button class="btn btn-danger btn-sm" type="button" id="deletePlantBtn">Delete</button>
      <button class="btn btn-secondary" type="button" id="editPlantBtn">Edit</button>
    </div>`);
  document.getElementById('closeDrawerBtn').addEventListener('click', closeDrawer);
  document.getElementById('deletePlantBtn').addEventListener('click', async () => {
    if (!confirm('Delete this plant?')) return;
    try {
      await API.deletePlant(plant.id);
    } catch {
      toast('Failed to delete plant', 'error');
      return;
    }
    closeDrawer();
    toast('Plant deleted');
    renderPage();
  });
  document.getElementById('editPlantBtn').addEventListener('click', () => {
    closeDrawer();
    showEditPlantModal(plant);
  });
  if (canFail) {
    document.getElementById('failPlantBtn').addEventListener('click', () => {
      closeDrawer();
      showMarkPlantFailedModal(plant);
    });
  }
}

function showEditPlantModal(plant) {
  const seededDate = toDateInputValue(plant.seeded_date);
  const transplantedDate = toDateInputValue(plant.transplanted_date);
  const harvestDate = toDateInputValue(plant.harvest_date);
  const isHouseplant = plant.plant_type === 'houseplant';

  showModal(`<h2 id="modalTitle">Edit Plant</h2><form id="plantForm">
    <div class="form-group"><label for="pf-name">Plant Name</label><input class="form-input" id="pf-name" name="name" value="${esc(plant.name)}" required></div>
    <div class="form-row"><div class="form-group"><label for="pf-type">Plant Type</label><select class="form-input" id="pf-type" name="plant_type" required>${PLANT_TYPES.map(t => `<option value="${t}" ${plant.plant_type === t ? 'selected' : ''}>${t.charAt(0).toUpperCase() + t.slice(1)}</option>`).join('')}</select></div>
      <div class="form-group"><label for="pf-species">Species</label><input class="form-input" id="pf-species" name="species" value="${esc(plant.species)}" required></div></div>
    <div class="form-row"><div class="form-group"><label for="pf-seeded" id="pf-seeded-label">${isHouseplant ? 'Acquired Date' : 'Seeded Date'}</label><input class="form-input" id="pf-seeded" name="seeded_date" type="date" value="${seededDate}"></div>
      <div class="form-group"><label for="pf-transplanted">Transplanted Date</label><input class="form-input" id="pf-transplanted" name="transplanted_date" type="date" value="${transplantedDate}"></div></div>
    <div class="form-row"><div class="form-group"><label for="pf-stage">Growth Stage</label><select class="form-input" id="pf-stage" name="current_stage">${stagesForType(plant.plant_type).map(s => `<option value="${s}" ${plant.current_stage === s ? 'selected' : ''}>${formatStage(s)}</option>`).join('')}</select></div>
      <div class="form-group" id="pf-harvest-row" ${isHouseplant ? 'hidden' : ''}><label for="pf-harvest">Harvest Date</label><input class="form-input" id="pf-harvest" name="harvest_date" type="date" value="${harvestDate}"></div></div>
    <div class="form-row"><div class="form-group" id="pf-yield-field" ${isHouseplant ? 'hidden' : ''}><label for="pf-yield">Yield Amount</label><input class="form-input" id="pf-yield" name="yield_amount" type="number" step="0.1" value="${plant.yield_amount || ''}"></div>
      <div class="form-group"><label class="checkbox-label" style="margin-top:28px"><input type="checkbox" name="is_active" ${plant.is_active ? 'checked' : ''}> Active</label></div></div>
    ${state.seeds.length ? `<div class="form-group" id="pf-seed-row" ${isHouseplant ? 'hidden' : ''}><label for="pf-seed">Seed Source</label><select class="form-input" id="pf-seed" name="seed_id"><option value="">None</option>${state.seeds.map(s => `<option value="${s.id}" ${plant.seed_id === s.id ? 'selected' : ''}>${esc(s.name)}${s.variety ? ' — ' + esc(s.variety) : ''}</option>`).join('')}</select></div>` : ''}
    <div class="form-row" id="pf-hydro-row" ${isHouseplant ? 'hidden' : ''}><div class="form-group"><label for="pf-ph">Initial pH</label><input class="form-input" id="pf-ph" name="initial_ph" type="number" step="0.1" value="${plant.initial_ph || ''}"></div>
      <div class="form-group"><label for="pf-ppm">Initial PPM</label><input class="form-input" id="pf-ppm" name="initial_ppm" type="number" value="${plant.initial_ppm || ''}"></div></div>
    <div class="form-group"><label for="pf-notes">Notes</label><textarea class="form-input" id="pf-notes" name="notes" rows="2">${esc(plant.notes || '')}</textarea></div>
    <div class="modal-actions"><button type="button" class="btn btn-secondary" id="cancelPlant">Cancel</button><button type="submit" class="btn btn-primary">Save Changes</button></div></form>`);
  document.getElementById('cancelPlant').addEventListener('click', closeModal);
  document.getElementById('pf-type').addEventListener('change', e => applyPlantTypeFields(e.target.value));
  document.getElementById('plantForm').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await API.updatePlant(plant.id, {
        name: fd.get('name'), plant_type: fd.get('plant_type'), species: fd.get('species'),
        seeded_date: fd.get('seeded_date') || null,
        transplanted_date: fd.get('transplanted_date') || null,
        current_stage: fd.get('current_stage'), harvest_date: fd.get('harvest_date') || null,
        yield_amount: fd.get('yield_amount') ? parseFloat(fd.get('yield_amount')) : null,
        is_active: !!fd.get('is_active'), initial_ph: fd.get('initial_ph') ? parseFloat(fd.get('initial_ph')) : null,
        initial_ppm: fd.get('initial_ppm') ? parseInt(fd.get('initial_ppm')) : null, notes: fd.get('notes') || null,
        seed_id: fd.get('plant_type') === 'houseplant' ? null : (fd.get('seed_id') || null)
      });
    } catch {
      toast('Failed to update plant', 'error');
      return;
    }
    closeModal();
    toast('Plant updated');
    renderPage();
  });
}

function showMarkPlantFailedModal(plant) {
  showModal(`<h2 id="modalTitle">Mark Plant as Failed</h2>
    <p class="wizard-desc">This will mark <strong>${esc(plant.name)}</strong> as inactive and record the failure.</p>
    <form id="failForm">
      <div class="form-group"><label for="ff-stage">Failure Stage <span class="required" aria-hidden="true">*</span></label>
        <select class="form-input" id="ff-stage" name="failure_stage" required aria-required="true">
          <option value="seed" ${plant.current_stage === 'seed' ? 'selected' : ''}>Seed</option>
          <option value="germination" ${plant.current_stage === 'germination' ? 'selected' : ''}>Germination</option>
          <option value="seedling" ${plant.current_stage === 'seedling' ? 'selected' : ''}>Seedling</option>
        </select></div>
      <div class="form-group"><label for="ff-reason">Reason</label><textarea class="form-input" id="ff-reason" name="failure_reason" rows="3" placeholder="What went wrong?"></textarea></div>
      <div class="modal-actions"><button type="button" class="btn btn-secondary" id="cancelFail">Cancel</button><button type="submit" class="btn btn-danger">Mark as Failed</button></div>
    </form>`);
  document.getElementById('cancelFail').addEventListener('click', closeModal);
  document.getElementById('failForm').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await API.markPlantFailed(plant.id, {
        failure_stage: fd.get('failure_stage'),
        failure_reason: fd.get('failure_reason') || null
      });
    } catch {
      toast('Failed to mark plant as failed', 'error');
      return;
    }
    closeModal();
    toast('Plant marked as failed');
    renderPage();
  });
}


export { renderPlants, renderPlantsGrid, showAddPlantModal };
