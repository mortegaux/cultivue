import { state } from '../state.js';
import { esc, formatDate, formatStage, toast, toDateInputValue } from '../utils.js';
import { showDrawer, closeDrawer, showModal, closeModal } from '../components/overlays.js';
import { renderPage } from '../app.js';

// ============================================
// === SEEDS
// ============================================
async function renderSeeds(main) {
  const isAdmin = state.user?.is_admin;
  main.innerHTML = `
    <header class="page-header"><div><h1>Seed Inventory</h1></div>
      <button class="btn btn-primary" type="button" id="addSeedBtn">+ New Seed</button>
    </header>
    <div id="seedsList"><p class="loading-text">Loading...</p></div>
  `;
  document.getElementById('addSeedBtn').addEventListener('click', showAddSeedModal);

  try {
    state.seeds = await API.getSeeds();
    const el = document.getElementById('seedsList');
    if (!state.seeds.length) {
      el.innerHTML = '<div class="empty-state"><h3>No seeds yet</h3><p>Add seeds to track your inventory and performance.</p></div>';
      return;
    }
    el.innerHTML = `<div class="card" style="padding:0">${state.seeds.map(seed => {
      const rate = seed.plant_count > 0 ? Math.round(((seed.plant_count - seed.failure_count) / seed.plant_count) * 100) : null;
      return `<button class="garden-row" type="button" data-seed-id="${seed.id}">
        <span class="material-symbols-outlined garden-row-icon">grain</span>
        <span class="garden-row-name">${esc(seed.name)}</span>
        <span class="garden-row-badges">
          ${seed.variety ? `<span class="badge badge-green">${esc(seed.variety)}</span>` : ''}
          ${seed.supplier ? `<span class="badge badge-purple">${esc(seed.supplier)}</span>` : ''}
        </span>
        <span class="garden-row-metrics">
          <span>${seed.quantity} ${esc(seed.quantity_unit)}</span>
          <span>${seed.plant_count} Plants</span>
          <span>${rate != null ? rate + '% Success' : ''}</span>
          <span>${seed.days_to_germination != null ? seed.days_to_germination + 'd germ.' : ''}</span>
        </span>
      </button>`;
    }).join('')}</div>`;
    el.querySelectorAll('[data-seed-id]').forEach(card => {
      card.addEventListener('click', () => showSeedDetail(card.dataset.seedId));
    });
  } catch {
    document.getElementById('seedsList').innerHTML = '<p class="empty-text">Failed to load seeds.</p>';
  }
}

async function showSeedDetail(seedId) {
  if (!seedId) return;
  const isAdmin = state.user?.is_admin;

  showDrawer(`
    <div class="drawer-header">
      <h2 id="drawerTitle">Loading...</h2>
      <button class="drawer-close" id="closeDrawerBtn" type="button" aria-label="Close"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
    </div>
    <div class="drawer-body"><p class="loading-text">Loading...</p></div>`);
  document.getElementById('closeDrawerBtn').addEventListener('click', closeDrawer);

  try {
    const [seed, metrics] = await Promise.all([API.getSeed(seedId), API.getSeedMetrics(seedId)]);
    const drawer = document.getElementById('drawer');
    if (!drawer || !drawer.classList.contains('open')) return; // drawer was closed

    drawer.innerHTML = `
      <div class="drawer-header">
        <h2 id="drawerTitle">${esc(seed.name)}</h2>
        <button class="drawer-close" id="closeDrawerBtn" type="button" aria-label="Close"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
      </div>
      <div class="drawer-body">
        <div style="display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap">
          ${seed.variety ? `<span class="badge badge-green">${esc(seed.variety)}</span>` : ''}
          ${seed.supplier ? `<span class="badge badge-purple">${esc(seed.supplier)}</span>` : ''}
        </div>
        <h3 class="section-heading" style="margin-top:0">Inventory Details</h3>
        <div class="detail-grid">
          <div><div class="detail-label">Quantity</div><div class="detail-value">${seed.quantity} ${esc(seed.quantity_unit)}</div></div>
          <div><div class="detail-label">Supplier</div><div class="detail-value">${esc(seed.supplier) || '--'}</div></div>
          <div><div class="detail-label">Purchase Date</div><div class="detail-value">${formatDate(seed.purchase_date)}</div></div>
          <div><div class="detail-label">Purchase Price</div><div class="detail-value">${seed.purchase_price != null ? '$' + seed.purchase_price.toFixed(2) : '--'}</div></div>
          <div><div class="detail-label">Expected Germ. Rate</div><div class="detail-value">${seed.expected_germination_rate != null ? seed.expected_germination_rate + '%' : '--'}</div></div>
          <div><div class="detail-label">Days to Germination</div><div class="detail-value">${seed.days_to_germination ?? '--'}</div></div>
        </div>
        ${seed.notes ? `<div class="detail-notes">${esc(seed.notes)}</div>` : ''}
        <h3 class="section-heading">Performance Metrics</h3>
        <div class="grid-2" style="margin-bottom:16px">
          <div class="metric-card"><div class="metric-icon green" aria-hidden="true"><span class="material-symbols-outlined">potted_plant</span></div><div><div class="metric-value">${metrics.total_plants}</div><div class="metric-label">Total Plants</div></div></div>
          <div class="metric-card"><div class="metric-icon blue" aria-hidden="true"><span class="material-symbols-outlined">check_circle</span></div><div><div class="metric-value">${metrics.past_germination}</div><div class="metric-label">Past Germination</div></div></div>
          <div class="metric-card"><div class="metric-icon ${metrics.germination_rate != null && metrics.germination_rate >= 70 ? 'green' : metrics.germination_rate != null && metrics.germination_rate >= 40 ? 'amber' : 'red'}" aria-hidden="true"><span class="material-symbols-outlined">percent</span></div><div><div class="metric-value">${metrics.germination_rate != null ? metrics.germination_rate + '%' : '--'}</div><div class="metric-label">Germination Rate</div></div></div>
          <div class="metric-card"><div class="metric-icon red" aria-hidden="true"><span class="material-symbols-outlined">cancel</span></div><div><div class="metric-value">${metrics.total_failures}</div><div class="metric-label">Failures</div></div></div>
        </div>
        ${metrics.failures.length ? `
          <h3 style="font-size:0.9rem;color:var(--text-secondary);margin-bottom:8px">Failure Breakdown</h3>
          ${metrics.failures.map(f => `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border)">
            <span>${esc(formatStage(f.failure_stage))}${f.failure_reason ? ': ' + esc(f.failure_reason) : ''}</span>
            <span class="badge badge-red">${f.count}</span>
          </div>`).join('')}
        ` : '<p class="empty-text">No failures recorded.</p>'}
      </div>
      <div class="drawer-actions">
        <button class="btn btn-danger btn-sm" type="button" id="deleteSeedBtn">Delete</button>
        <button class="btn btn-secondary" type="button" id="editSeedBtn">Edit</button>
      </div>`;

    document.getElementById('closeDrawerBtn').addEventListener('click', closeDrawer);
    document.getElementById('editSeedBtn').addEventListener('click', () => {
      closeDrawer();
      showEditSeedModal(seed);
    });
    document.getElementById('deleteSeedBtn').addEventListener('click', async () => {
      if (!confirm('Delete this seed? Plants will keep their data but lose the seed reference.')) return;
      try {
        await API.deleteSeed(seed.id);
      } catch {
        toast('Failed to delete seed', 'error');
        return;
      }
      closeDrawer();
      toast('Seed deleted');
      renderPage();
    });
  } catch {
    const drawer = document.getElementById('drawer');
    if (drawer && drawer.classList.contains('open')) {
      drawer.querySelector('.drawer-body').innerHTML = '<p class="empty-text">Failed to load seed details.</p>';
    }
  }
}

function getUniqueSuppliers() {
  const suppliers = new Set();
  for (const s of state.seeds) { if (s.supplier) suppliers.add(s.supplier); }
  return [...suppliers].sort();
}

function showAddSeedModal() {
  const suppliers = getUniqueSuppliers();
  showModal(`<h2 id="modalTitle">Add Seed</h2><form id="seedForm">
    <div class="form-group"><label for="sf-name">Name <span class="required" aria-hidden="true">*</span></label><input class="form-input" id="sf-name" name="name" required aria-required="true" placeholder="e.g., Cherry Tomato"></div>
    <div class="form-row">
      <div class="form-group"><label for="sf-variety">Variety</label><input class="form-input" id="sf-variety" name="variety" placeholder="e.g., Sweet Million"></div>
      <div class="form-group"><label for="sf-supplier">Supplier</label><input class="form-input" id="sf-supplier" name="supplier" list="supplierList" placeholder="e.g., Baker Creek" autocomplete="off"><datalist id="supplierList">${suppliers.map(s => `<option value="${esc(s)}">`).join('')}</datalist></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label for="sf-quantity">Quantity</label><input class="form-input" id="sf-quantity" name="quantity" type="number" min="0" value="1"></div>
      <div class="form-group"><label for="sf-unit">Unit</label><select class="form-input" id="sf-unit" name="quantity_unit"><option value="packets">Packets</option><option value="seeds">Seeds</option><option value="grams">Grams</option></select></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label for="sf-date">Purchase Date</label><input class="form-input" id="sf-date" name="purchase_date" type="date"></div>
      <div class="form-group"><label for="sf-price">Price</label><input class="form-input" id="sf-price" name="purchase_price" type="number" step="0.01" min="0" placeholder="0.00"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label for="sf-germ-rate">Expected Germ. Rate (%)</label><input class="form-input" id="sf-germ-rate" name="expected_germination_rate" type="number" min="0" max="100"></div>
      <div class="form-group"><label for="sf-germ-days">Days to Germination</label><input class="form-input" id="sf-germ-days" name="days_to_germination" type="number" min="0" max="365"></div>
    </div>
    <div class="form-group"><label for="sf-notes">Notes</label><textarea class="form-input" id="sf-notes" name="notes" rows="2"></textarea></div>
    <div class="modal-actions"><button type="button" class="btn btn-secondary" id="cancelSeed">Cancel</button><button type="submit" class="btn btn-primary">Add Seed</button></div></form>`);
  document.getElementById('cancelSeed').addEventListener('click', closeModal);
  document.getElementById('seedForm').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
      const parsedQty = parseInt(fd.get('quantity'), 10);
      try {
      await API.createSeed({
      name: fd.get('name'), variety: fd.get('variety') || null, supplier: fd.get('supplier') || null,
      purchase_date: fd.get('purchase_date') || null,
      purchase_price: fd.get('purchase_price') ? parseFloat(fd.get('purchase_price')) : null,
      quantity: Number.isNaN(parsedQty) ? 1 : parsedQty, quantity_unit: fd.get('quantity_unit'),
      expected_germination_rate: fd.get('expected_germination_rate') ? parseInt(fd.get('expected_germination_rate')) : null,
      days_to_germination: fd.get('days_to_germination') ? parseInt(fd.get('days_to_germination')) : null,
      notes: fd.get('notes') || null
    });
    } catch {
      toast('Failed to add seed', 'error');
      return;
    }
    closeModal();
    toast('Seed added');
    state.seeds = await API.getSeeds().catch(() => state.seeds);
    renderPage();
  });
}

function showEditSeedModal(seed) {
  const purchaseDate = toDateInputValue(seed.purchase_date);
  const suppliers = getUniqueSuppliers();
  showModal(`<h2 id="modalTitle">Edit Seed</h2><form id="seedForm">
    <div class="form-group"><label for="sf-name">Name <span class="required" aria-hidden="true">*</span></label><input class="form-input" id="sf-name" name="name" value="${esc(seed.name)}" required aria-required="true"></div>
    <div class="form-row">
      <div class="form-group"><label for="sf-variety">Variety</label><input class="form-input" id="sf-variety" name="variety" value="${esc(seed.variety || '')}"></div>
      <div class="form-group"><label for="sf-supplier">Supplier</label><input class="form-input" id="sf-supplier" name="supplier" value="${esc(seed.supplier || '')}" list="supplierList" autocomplete="off"><datalist id="supplierList">${suppliers.map(s => `<option value="${esc(s)}">`).join('')}</datalist></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label for="sf-quantity">Quantity</label><input class="form-input" id="sf-quantity" name="quantity" type="number" min="0" value="${seed.quantity}"></div>
      <div class="form-group"><label for="sf-unit">Unit</label><select class="form-input" id="sf-unit" name="quantity_unit"><option value="packets" ${seed.quantity_unit === 'packets' ? 'selected' : ''}>Packets</option><option value="seeds" ${seed.quantity_unit === 'seeds' ? 'selected' : ''}>Seeds</option><option value="grams" ${seed.quantity_unit === 'grams' ? 'selected' : ''}>Grams</option></select></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label for="sf-date">Purchase Date</label><input class="form-input" id="sf-date" name="purchase_date" type="date" value="${purchaseDate}"></div>
      <div class="form-group"><label for="sf-price">Price</label><input class="form-input" id="sf-price" name="purchase_price" type="number" step="0.01" min="0" value="${seed.purchase_price ?? ''}"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label for="sf-germ-rate">Expected Germ. Rate (%)</label><input class="form-input" id="sf-germ-rate" name="expected_germination_rate" type="number" min="0" max="100" value="${seed.expected_germination_rate ?? ''}"></div>
      <div class="form-group"><label for="sf-germ-days">Days to Germination</label><input class="form-input" id="sf-germ-days" name="days_to_germination" type="number" min="0" max="365" value="${seed.days_to_germination ?? ''}"></div>
    </div>
    <div class="form-group"><label for="sf-notes">Notes</label><textarea class="form-input" id="sf-notes" name="notes" rows="2">${esc(seed.notes || '')}</textarea></div>
    <div class="modal-actions"><button type="button" class="btn btn-secondary" id="cancelSeed">Cancel</button><button type="submit" class="btn btn-primary">Save Changes</button></div></form>`);
  document.getElementById('cancelSeed').addEventListener('click', closeModal);
  document.getElementById('seedForm').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
      const parsedQty = parseInt(fd.get('quantity'), 10);
      try {
      await API.updateSeed(seed.id, {
      name: fd.get('name'), variety: fd.get('variety') || null, supplier: fd.get('supplier') || null,
      purchase_date: fd.get('purchase_date') || null,
      purchase_price: fd.get('purchase_price') ? parseFloat(fd.get('purchase_price')) : null,
      quantity: Number.isNaN(parsedQty) ? 1 : parsedQty, quantity_unit: fd.get('quantity_unit'),
      expected_germination_rate: fd.get('expected_germination_rate') ? parseInt(fd.get('expected_germination_rate')) : null,
      days_to_germination: fd.get('days_to_germination') ? parseInt(fd.get('days_to_germination')) : null,
      notes: fd.get('notes') || null
    });
    } catch {
      toast('Failed to update seed', 'error');
      return;
    }
    closeModal();
    toast('Seed updated');
    state.seeds = await API.getSeeds().catch(() => state.seeds);
    renderPage();
  });
}


export { renderSeeds, showAddSeedModal };
