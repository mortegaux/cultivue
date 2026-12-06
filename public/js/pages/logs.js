import { state } from '../state.js';
import { getGardenCategory, CATEGORY_COLORS, CATEGORY_ICONS, todayLocal, esc, getGardenTypeDisplay, daysAgo, getAvailableMetrics, formatDateTime, toast } from '../utils.js';
import { formatMetricValue, toCanonicalValue, toDisplayNumber, displayUnit, getTz } from '../units.js';
import { renderPage, getSelectedGarden } from '../app.js';
import { showModal, closeModal } from '../components/overlays.js';

// ============================================
// === LOGS
// ============================================
async function renderLogs(main) {
  if (!state.gardens.length) {
    main.innerHTML = '<div class="empty-state"><h3>No gardens yet</h3><p>Create a garden from the Dashboard first.</p></div>';
    return;
  }
  const selectedId = state.selectedGardenId || state.gardens[0].id;
  const garden = state.gardens.find(g => g.id === selectedId) || state.gardens[0];
  const category = getGardenCategory(garden);
  const catColor = CATEGORY_COLORS[category] || 'green';
  const catIcon = CATEGORY_ICONS[category] || 'eco';
  const iconColor = catColor === 'green' ? 'green' : catColor === 'blue' ? 'secondary' : catColor === 'orange' ? 'warning' : 'green';

  // Default date range: last 30 days
  const today = todayLocal();
  const thirtyAgo = new Date(Date.now() - 30 * 86400000).toISOString().split('T')[0];
  const dateFrom = state._logsDateFrom || thirtyAgo;
  const dateTo = state._logsDateTo || today;

  main.innerHTML = `
    <header class="page-header">
      <div><h1>Logs</h1></div>
      <div style="display:flex;gap:8px;align-items:center">
        <button class="btn btn-secondary btn-sm" type="button" id="exportLogsBtn">Export CSV</button>
        <button class="btn btn-primary" type="button" id="addLogBtn">+ Add Log</button>
      </div>
    </header>

    <div class="card logs-garden-header">
      <div class="logs-garden-info">
        <span class="material-symbols-outlined" style="font-size:28px;color:var(--${iconColor})">${catIcon}</span>
        <div>
          <select class="logs-garden-select" id="logsGardenSelect" aria-label="Select garden">
            ${state.gardens.map(g => `<option value="${g.id}" ${g.id === garden.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
          </select>
          <div class="logs-garden-meta">
            <span class="badge badge-${catColor}">${esc(getGardenTypeDisplay(garden))}</span>
            ${garden.location_name ? `<span class="badge badge-purple">${esc(garden.location_name)}</span>` : ''}
            <span class="secondary-text">${daysAgo(garden.start_date)} days old</span>
          </div>
        </div>
      </div>
      <div class="logs-date-range">
        <label class="logs-date-label">From</label>
        <input type="date" class="form-input" id="logsDateFrom" value="${dateFrom}" style="width:auto">
        <label class="logs-date-label">To</label>
        <input type="date" class="form-input" id="logsDateTo" value="${dateTo}" style="width:auto">
        <div class="logs-range-presets">
          <button class="btn btn-secondary btn-sm" type="button" data-range="7">7d</button>
          <button class="btn btn-secondary btn-sm" type="button" data-range="30">30d</button>
          <button class="btn btn-secondary btn-sm" type="button" data-range="90">90d</button>
          <button class="btn btn-secondary btn-sm" type="button" data-range="all">All</button>
        </div>
      </div>
    </div>

    <div id="logsContent"><p class="loading-text">Loading...</p></div>
  `;

  document.getElementById('logsGardenSelect').addEventListener('change', e => {
    state.selectedGardenId = e.target.value;
    state._logsDateFrom = document.getElementById('logsDateFrom').value;
    state._logsDateTo = document.getElementById('logsDateTo').value;
    renderLogs(main);
  });

  function reloadWithDates() {
    state._logsDateFrom = document.getElementById('logsDateFrom').value;
    state._logsDateTo = document.getElementById('logsDateTo').value;
    loadLogsForGarden(garden).catch(() => {
      const c = document.getElementById('logsContent');
      if (c) c.innerHTML = '<p class="empty-text">Failed to load logs.</p>';
      toast('Failed to load logs', 'error');
    });
  }
  document.getElementById('logsDateFrom').addEventListener('change', reloadWithDates);
  document.getElementById('logsDateTo').addEventListener('change', reloadWithDates);
  document.getElementById('addLogBtn').addEventListener('click', () => showAddLogModal(garden));
  document.getElementById('exportLogsBtn').addEventListener('click', () => API.exportLogs(garden.id));

  document.querySelectorAll('[data-range]').forEach(btn => {
    btn.addEventListener('click', () => {
      const range = btn.dataset.range;
      const toDate = todayLocal();
      let fromDate;
      if (range === 'all') { fromDate = garden.start_date.split('T')[0]; }
      else { fromDate = new Date(Date.now() - parseInt(range) * 86400000).toISOString().split('T')[0]; }
      document.getElementById('logsDateFrom').value = fromDate;
      document.getElementById('logsDateTo').value = toDate;
      reloadWithDates();
    });
  });

  async function loadLogsForGarden(g) {
    const container = document.getElementById('logsContent');
    const from = document.getElementById('logsDateFrom').value;
    const to = document.getElementById('logsDateTo').value;
    const logs = await API.getLogs(g.id, { from, to });
    const availableMetrics = await getAvailableMetrics(g);

    container.innerHTML = `
      <div class="metric-tabs" role="tablist" aria-label="Metric selector" id="metricTabs"></div>
      <div class="card" style="margin-bottom:24px"><div class="chart-container"><canvas id="logsChart"></canvas></div></div>
      <div class="card" style="padding:0">
        <div style="padding:16px 20px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center"><h3>Log Entries</h3><span id="logCount" class="secondary-text">${logs.length} entries</span></div>
        <div id="logsList" style="padding:0 20px;max-height:500px;overflow-y:auto"></div>
      </div>`;

    const tabsEl = document.getElementById('metricTabs');
    const defaultMetric = availableMetrics[0]?.id || 'ph';
    tabsEl.innerHTML = availableMetrics.slice(0, 6).map((m, i) => `<button class="metric-tab ${i === 0 ? 'active' : ''}" role="tab" aria-selected="${i === 0}" data-metric="${m.id}" type="button">${esc(m.name)}</button>`).join('');

    // Overlay downsampled sensor telemetry for the selected metric (#21).
    const renderChartForMetric = async (metricId) => {
      const series = await getSensorSeries(g.id, metricId, from, to);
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
  }

  try { await loadLogsForGarden(garden); } catch {
    const c = document.getElementById('logsContent');
    if (c) c.innerHTML = '<p class="empty-text">Failed to load logs.</p>';
  }
}

// Cached sensor-series fetcher (#21): keyed by garden+metric+range so metric
// tab switches don't re-fetch. Sensor data is optional; failures degrade to
// an empty overlay rather than breaking the chart.
const _sensorSeriesCache = new Map();
async function getSensorSeries(gardenId, metricId, from, to) {
  const key = `${gardenId}:${metricId}:${from || ''}:${to || ''}`;
  if (_sensorSeriesCache.has(key)) return _sensorSeriesCache.get(key);
  let series;
  try {
    series = await API.getGardenSensorSeries(gardenId, { metricId, from, to });
  } catch { series = []; }
  _sensorSeriesCache.set(key, series);
  return series;
}

function renderLogsChart(logs, metric, availableMetrics, sensorSeries) {
  const canvas = document.getElementById('logsChart');
  if (!canvas) return;
  if (state.logsChart) { state.logsChart.destroy(); state.logsChart = null; }

  const metricDef = availableMetrics?.find(m => m.id === metric);
  const valid = logs.filter(l => {
    const md = l.metric_data || {};
    return md[metric] != null || (metric === 'ph' && l.ph != null) || (metric === 'ppm' && l.ppm != null) || (metric === 'water_temp' && l.water_temp != null);
  }).reverse();

  const getData = l => {
    const md = l.metric_data || {};
    if (md[metric] != null) return md[metric];
    if (metric === 'ph') return l.ph;
    if (metric === 'ppm') return l.ppm;
    if (metric === 'water_temp') return l.water_temp;
    return null;
  };

  const colors = { ph: '#0ea5e9', ppm: '#10b981', water_temp: '#f59e0b' };
  const color = colors[metric] || '#8b5cf6';

  // Optional downsampled sensor telemetry (#21). When present, the chart
  // switches to a true time axis so log entries and sensor averages line up.
  const sensorPoints = (sensorSeries || []).map(p => ({ x: new Date(p.t).getTime(), y: toDisplayNumber(p.value, metricDef) }));
  const useTimeAxis = sensorPoints.length > 0;

  const datasets = [{
    label: metricDef?.name || metric,
    data: useTimeAxis
      ? valid.map(l => ({ x: new Date(l.timestamp).getTime(), y: toDisplayNumber(getData(l), metricDef) }))
      : valid.map(l => toDisplayNumber(getData(l), metricDef)),
    borderColor: color, backgroundColor: color + '18', fill: true, tension: 0.3, pointRadius: 4, pointBackgroundColor: color,
  }];
  if (useTimeAxis) {
    datasets.push({ label: 'Sensor avg', data: sensorPoints, borderColor: '#8b5cf6', backgroundColor: 'transparent', fill: false, tension: 0.3, pointRadius: 2, borderDash: [6, 4] });
  }

  // Add ideal range band if available (converted to display units)
  const annotations = {};
  if (metricDef?.ideal_min != null && metricDef?.ideal_max != null) {
    annotations.idealRange = {
      type: 'box', yMin: toDisplayNumber(metricDef.ideal_min, metricDef), yMax: toDisplayNumber(metricDef.ideal_max, metricDef),
      backgroundColor: 'rgba(16, 185, 129, 0.08)', borderColor: 'rgba(16, 185, 129, 0.3)', borderWidth: 1
    };
  }

  const tz = getTz();
  state.logsChart = new Chart(canvas, {
    type: 'line',
    data: useTimeAxis
      ? { datasets }
      : { labels: valid.map(l => new Date(l.timestamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(tz ? { timeZone: tz } : {}) })), datasets },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: useTimeAxis } },
      scales: {
        x: useTimeAxis
          ? { type: 'linear', grid: { display: false }, ticks: { maxTicksLimit: 8, callback: v => new Date(v).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(tz ? { timeZone: tz } : {}) }) } }
          : { grid: { display: false } },
        y: { grid: { color: 'rgba(0,0,0,0.05)' }, title: { display: !!displayUnit(metricDef), text: displayUnit(metricDef) } },
      } }
  });
}

function renderLogsList(logs, availableMetrics) {
  const el = document.getElementById('logsList');
  if (!logs.length) { el.innerHTML = '<div class="empty-state" style="padding:40px"><h3>No logs yet</h3><p>Add your first log entry.</p></div>'; return; }

  const displayMetrics = (availableMetrics || []).slice(0, 3);
  el.innerHTML = logs.slice(0, 30).map(log => {
    const md = log.metric_data || {};
    const metricValues = displayMetrics.map(m => {
      const val = md[m.id] ?? (m.id === 'ph' ? log.ph : m.id === 'ppm' ? log.ppm : m.id === 'water_temp' ? log.water_temp : null);
      const formatted = val != null ? formatMetricValue(val, m) : '--';
      const inRange = val != null && m.ideal_min != null && m.ideal_max != null ? (val >= m.ideal_min && val <= m.ideal_max ? 'good' : val >= m.ideal_min * 0.8 && val <= m.ideal_max * 1.2 ? 'warn' : 'bad') : '';
      return `<div class="log-item-value ${inRange ? 'health-' + inRange : ''}"><div class="val">${formatted}</div><div class="label">${esc(m.name)}</div></div>`;
    }).join('');
    return `<div class="log-item">
      <div class="log-item-date">${formatDateTime(log.timestamp)}</div>
      ${metricValues}
      <button class="btn-icon btn-sm" type="button" data-log-id="${log.id}" aria-label="Delete log entry" title="Delete">&#x1F5D1;</button>
    </div>`;
  }).join('');

  el.querySelectorAll('[data-log-id]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this log entry?')) return;
      try {
        await API.deleteLog(btn.dataset.logId);
      } catch {
        toast('Failed to delete log entry', 'error');
        return;
      }
      toast('Log entry deleted');
      renderPage();
    });
  });
}

function showAddLogModalGlobal() {
  if (!state.gardens.length) { toast('Create a garden first', 'error'); return; }
  if (state.gardens.length === 1) { showAddLogModal(state.gardens[0]); return; }
  showModal(`<h2 id="modalTitle">Select Garden</h2>
    <div class="form-group"><label for="logGardenPicker">Which garden is this log for?</label>
      <select class="form-input" id="logGardenPicker">${state.gardens.map(g => `<option value="${g.id}">${esc(g.name)}</option>`).join('')}</select>
    </div>
    <div class="modal-actions"><button type="button" class="btn btn-secondary" id="cancelLogPicker">Cancel</button><button type="button" class="btn btn-primary" id="confirmLogPicker">Continue</button></div>`);
  document.getElementById('cancelLogPicker').addEventListener('click', closeModal);
  document.getElementById('confirmLogPicker').addEventListener('click', () => {
    const garden = state.gardens.find(g => g.id === document.getElementById('logGardenPicker').value);
    closeModal();
    if (garden) showAddLogModal(garden);
  });
}

async function showAddLogModal(garden) {
  if (!garden) garden = getSelectedGarden();
  if (!garden) return;
  const availableMetrics = await getAvailableMetrics(garden);

  const fieldsHtml = availableMetrics.map(m => {
    const hint = m.ideal_min != null && m.ideal_max != null ? `Ideal: ${toDisplayNumber(m.ideal_min, m)}-${toDisplayNumber(m.ideal_max, m)}${displayUnit(m) ? ' ' + displayUnit(m) : ''}` : '';
    const dispMin = m.min_value != null ? toDisplayNumber(m.min_value, m) : null;
    const dispMax = m.max_value != null ? toDisplayNumber(m.max_value, m) : null;
    if (m.data_type === 'text') {
      return `<div class="form-group"><label for="log-${m.id}">${esc(m.name)}${m.is_required ? ' <span class="required" aria-hidden="true">*</span>' : ''}</label>
        <input class="form-input" id="log-${m.id}" name="${m.id}" placeholder="${esc(m.name)}" ${m.is_required ? 'required aria-required="true"' : ''}>
        ${hint ? `<div class="form-hint">${hint}</div>` : ''}</div>`;
    }
    return `<div class="form-group"><label for="log-${m.id}">${esc(m.name)}${m.is_required ? ' <span class="required" aria-hidden="true">*</span>' : ''}</label>
      <input class="form-input" id="log-${m.id}" name="${m.id}" type="number" step="${m.decimal_places > 0 ? '0.' + '0'.repeat(m.decimal_places - 1) + '1' : '1'}" ${dispMin != null ? `min="${dispMin}"` : ''} ${dispMax != null ? `max="${dispMax}"` : ''} ${m.is_required ? 'required aria-required="true"' : ''}>
      ${hint ? `<div class="form-hint">${hint}</div>` : ''}</div>`;
  });

  // Show 2 columns for fields
  const half = Math.ceil(fieldsHtml.length / 2);
  const col1 = fieldsHtml.slice(0, half).join('');
  const col2 = fieldsHtml.slice(half).join('');

  showModal(`<h2 id="modalTitle">Add Log Entry</h2><form id="logForm">
    <div class="form-row">${col1 ? `<div>${col1}</div>` : ''}${col2 ? `<div>${col2}</div>` : ''}</div>
    <div class="form-group"><label for="log-nutrients">Nutrients</label><input class="form-input" id="log-nutrients" name="nutrients" placeholder="e.g., General Hydroponics Flora series"></div>
    <div class="form-group"><label for="log-notes">Notes</label><textarea class="form-input" id="log-notes" name="notes" rows="2" placeholder="Any observations..."></textarea></div>
    <div class="modal-actions"><button type="button" class="btn btn-secondary" id="cancelLog">Cancel</button><button type="submit" class="btn btn-primary">Save Log</button></div></form>`);
  document.getElementById('cancelLog').addEventListener('click', closeModal);
  document.getElementById('logForm').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const metricData = {};
    for (const m of availableMetrics) {
      const val = fd.get(m.id);
      if (val !== null && val !== '') {
        // Convert from display units back to canonical (metric) for storage.
        metricData[m.id] = m.data_type === 'text' ? val : toCanonicalValue(parseFloat(val), m);
      }
    }
    try {
      await API.createLog(garden.id, {
        ph: metricData.ph ?? null, ppm: metricData.ppm != null ? Math.round(metricData.ppm) : null,
        water_temp: metricData.water_temp ?? null, nutrients: fd.get('nutrients') || null,
        notes: fd.get('notes') || null, metric_data: metricData
      });
    } catch {
      toast('Failed to add log entry', 'error');
      return;
    }
    closeModal();
    toast('Log entry added');
    renderPage();
  });
}


export { renderLogs, renderLogsChart, renderLogsList, showAddLogModalGlobal, showAddLogModal, getSensorSeries };
