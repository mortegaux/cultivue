import { timeGreeting, esc, getSeasonContext, formatDateTime, STAGE_COLORS, formatStage, getAvailableMetrics, computeGardenHealthStatus, getGardenCategory, CATEGORY_COLORS, CATEGORY_ICONS, getGardenTypeDisplay, isOverdueDate, formatDate, makeKeyboardButton } from '../utils.js';
import { formatMetricValue, toDisplayNumber, displayUnit } from '../units.js';
import { state } from '../state.js';
import { showAddLogModalGlobal } from './logs.js';
import { showAddPlantModal } from './plants.js';
import { showCreateGardenModal, viewGardenDetail } from './gardens.js';
import { showAddSeedModal } from './seeds.js';
import { showCreateLocationModal } from './locations.js';
import { loadGardens, navigateTo } from '../app.js';
import { showTaskDetailModal } from './tasks.js';

// ============================================
// === DASHBOARD
// ============================================

// Look up a metric definition for an environment alert (falls back gracefully
// if the metric id is unknown, e.g. older cached payloads).
function alertMetricDef(a) {
  return (state.metrics || []).find(m => m.id === a.metric_id) || null;
}

// Convert an alert's stored (canonical) value to the display unit system.
function formatAlertValue(a) {
  const def = alertMetricDef(a);
  if (!def) return `${a.value}${a.unit ? esc(a.unit) : ''}`;
  return formatMetricValue(a.value, def);
}

// Convert an alert's ideal range to the display unit system.
function formatAlertRange(a) {
  const def = alertMetricDef(a);
  if (!def) return `${a.ideal_min}–${a.ideal_max}`;
  const unit = displayUnit(def);
  return `${toDisplayNumber(a.ideal_min, def)}–${toDisplayNumber(a.ideal_max, def)}${unit ? ' ' + unit : ''}`;
}

async function renderDashboard(main) {
  main.innerHTML = `
    <header class="page-header">
      <div><p class="subtitle">${timeGreeting()}, ${esc(state.user?.display_name || '')}!</p><h1>Dashboard</h1><p class="season-context">${getSeasonContext()}</p></div>
      <div class="quick-add-wrap">
        <button class="btn btn-primary" type="button" id="dashQuickAdd">+ New <span class="material-symbols-outlined" style="font-size:18px;vertical-align:-3px">expand_more</span></button>
        <div class="quick-add-menu" id="dashQuickAddMenu" hidden>
          <button type="button" data-action="log"><span class="material-symbols-outlined">monitoring</span> Log Entry</button>
          <button type="button" data-action="plant"><span class="material-symbols-outlined">potted_plant</span> Plant</button>
          <button type="button" data-action="garden"><span class="material-symbols-outlined">yard</span> Garden</button>
          <button type="button" data-action="seed"><span class="material-symbols-outlined">grass</span> Seed</button>
          <button type="button" data-action="location"><span class="material-symbols-outlined">location_on</span> Location</button>
        </div>
      </div>
    </header>
    <div id="dashboardContent"><p class="loading-text">Loading...</p></div>
  `;

  // Quick-add dropdown
  const qaBtn = document.getElementById('dashQuickAdd');
  const qaMenu = document.getElementById('dashQuickAddMenu');
  qaBtn.addEventListener('click', () => { qaMenu.hidden = !qaMenu.hidden; });
  document.addEventListener('click', e => { if (!qaBtn.contains(e.target) && !qaMenu.contains(e.target)) qaMenu.hidden = true; }, { once: false });
  qaMenu.addEventListener('click', e => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    qaMenu.hidden = true;
    if (action === 'log') showAddLogModalGlobal();
    else if (action === 'plant') showAddPlantModal();
    else if (action === 'garden') showCreateGardenModal();
    else if (action === 'seed') showAddSeedModal();
    else if (action === 'location') showCreateLocationModal();
  });

  try {
    const [dashStats] = await Promise.all([API.getDashboardStats(), loadGardens()]);
    const container = document.getElementById('dashboardContent');
    if (!container) return;

    // Build environment alerts HTML (only if alerts exist)
    const alerts = dashStats.environment_alerts || [];
    const alertsHtml = alerts.length ? `
      <section aria-label="Environment alerts" style="margin-top:24px">
        <h2 class="section-heading"><span class="material-symbols-outlined" style="font-size:18px;vertical-align:-3px;color:var(--warning)">warning</span> Environment Alerts</h2>
        <div class="card" style="padding:0"><div class="alert-list">${alerts.map(a => `
          <div class="alert-item alert-${a.severity}" data-garden-id="${a.garden_id}">
            <span class="health-dot health-${a.severity}"></span>
            <span class="alert-garden">${esc(a.garden_name)}</span>
            <span class="alert-detail">${esc(a.metric_name)}: ${formatAlertValue(a)} <span class="alert-range">(ideal ${formatAlertRange(a)})</span></span>
            <span class="alert-time">${formatDateTime(a.timestamp)}</span>
          </div>
        `).join('')}</div></div>
      </section>` : '';

    // Build plants needing attention HTML (only if items exist)
    const attention = dashStats.plants_needing_attention || [];
    const attentionHtml = attention.length ? `
      <section aria-label="Plants needing attention" style="margin-top:24px">
        <h2 class="section-heading"><span class="material-symbols-outlined" style="font-size:18px;vertical-align:-3px;color:var(--error)">eco</span> Plants Needing Attention</h2>
        <div class="card" style="padding:0"><div class="attention-list">${attention.map(p => `
          <div class="attention-item" data-garden-id="${p.garden_id}">
            <span class="badge badge-${STAGE_COLORS[p.current_stage] || 'gray'}">${esc(formatStage(p.current_stage))}</span>
            <span class="attention-name">${esc(p.plant_name)}</span>
            <span class="attention-species">${esc(p.species)}</span>
            <span class="attention-garden">${esc(p.garden_name)}</span>
            <span class="attention-reason">${esc(p.reason)}</span>
          </div>
        `).join('')}</div></div>
      </section>` : '';

    // Overview stats
    container.innerHTML = `
      <section aria-label="Overview statistics">
        <div class="grid-4 dash-stats">
          <div class="card stat-card" data-nav="gardens" style="cursor:pointer"><div class="metric-icon green" aria-hidden="true"><span class="material-symbols-outlined">yard</span></div><div><div class="metric-value">${dashStats.total_gardens}</div><div class="metric-label">Gardens</div></div></div>
          <div class="card stat-card" data-nav="plants" style="cursor:pointer"><div class="metric-icon blue" aria-hidden="true"><span class="material-symbols-outlined">potted_plant</span></div><div><div class="metric-value">${dashStats.total_plants}</div><div class="metric-label">Plants</div></div></div>
          <div class="card stat-card" data-nav="tasks" style="cursor:pointer"><div class="metric-icon amber" aria-hidden="true"><span class="material-symbols-outlined">checklist</span></div><div><div class="metric-value">${dashStats.total_active_tasks}</div><div class="metric-label">Active Tasks</div></div></div>
          <div class="card stat-card" data-nav="logs" style="cursor:pointer"><div class="metric-icon blue" aria-hidden="true"><span class="material-symbols-outlined">monitoring</span></div><div><div class="metric-value">${dashStats.total_logs}</div><div class="metric-label">Log Entries</div></div></div>
        </div>
      </section>

      ${alertsHtml}
      ${attentionHtml}

      <section aria-label="Gardens" style="margin-top:24px">
        <div class="section-header"><h2 class="section-heading" style="margin:0">My Gardens</h2><button class="link-btn" onclick="navigateTo('gardens')">View all</button></div>
        <div id="dashGardenGrid"></div>
      </section>

      <div class="content-split" style="margin-top:24px">
        <section aria-label="Upcoming tasks">
          <h2 class="section-heading">Upcoming Tasks</h2>
          <div id="dashUpcomingTasks"></div>
        </section>
        <section aria-label="Recent activity">
          <h2 class="section-heading">Recent Activity</h2>
          <div id="dashRecentActivity"></div>
        </section>
      </div>
    `;

    // Stat card navigation
    main.querySelectorAll('.stat-card[data-nav]').forEach(card => {
      makeKeyboardButton(card);
      card.addEventListener('click', () => navigateTo(card.dataset.nav));
    });

    // Alert and attention item click → navigate to garden detail
    container.querySelectorAll('.alert-item[data-garden-id], .attention-item[data-garden-id]').forEach(el => {
      el.style.cursor = 'pointer';
      makeKeyboardButton(el);
      el.addEventListener('click', () => viewGardenDetail(el.dataset.gardenId));
    });

    // Garden grid
    const grid = document.getElementById('dashGardenGrid');
    if (!state.gardens.length) {
      grid.innerHTML = `<div class="empty-state"><h3>No gardens yet</h3><p>Create your first garden to start tracking.</p>
        <button class="btn btn-primary" type="button" style="margin-top:16px" id="emptyNewGarden">Create Garden</button></div>`;
      document.getElementById('emptyNewGarden')?.addEventListener('click', showCreateGardenModal);
    } else {
      const displayGardens = state.gardens.slice(0, 6);
      const [allStats, allMetrics] = await Promise.all([
        Promise.all(displayGardens.map(g => API.getStats(g.id))),
        Promise.all(displayGardens.map(g => getAvailableMetrics(g)))
      ]);
      grid.innerHTML = `<div class="card" style="padding:0"><table class="dash-garden-table"><tbody>${displayGardens.map((garden, i) => {
        const stats = allStats[i];
        const metrics = allMetrics[i];
        const health = computeGardenHealthStatus(stats.latest_log, metrics);
        const healthDot = health !== 'none' ? `<span class="health-dot health-${health}"></span> ` : '';
        const category = getGardenCategory(garden);
        const catColor = CATEGORY_COLORS[category] || 'green';
        const catIcon = CATEGORY_ICONS[category] || 'eco';
        const iconColor = catColor === 'green' ? 'green' : catColor === 'blue' ? 'secondary' : catColor === 'orange' ? 'warning' : 'green';
        return `<tr class="dash-garden-row" data-garden-id="${garden.id}">
          <td class="dgr-name">${healthDot}<span class="material-symbols-outlined" style="color:var(--${iconColor});font-size:20px;vertical-align:middle">${catIcon}</span> ${esc(garden.name)}</td>
          <td class="dgr-badges"><span class="badge badge-${catColor}">${esc(getGardenTypeDisplay(garden))}</span>${garden.location_name ? ` <span class="badge badge-purple">${esc(garden.location_name)}</span>` : ''}</td>
          <td class="dgr-stat">${stats.active_plants} <span class="dgr-label">plants</span></td>
          <td class="dgr-stat">${stats.total_logs} <span class="dgr-label">logs</span></td>
          <td class="dgr-stat">${stats.active_tasks} <span class="dgr-label">tasks</span></td>
        </tr>`;
      }).join('')}</tbody></table></div>`;
      grid.querySelectorAll('.dash-garden-row').forEach(row => {
        makeKeyboardButton(row);
        row.addEventListener('click', () => viewGardenDetail(row.dataset.gardenId));
      });
    }

    // Upcoming tasks
    const tasksEl = document.getElementById('dashUpcomingTasks');
    if (!dashStats.upcoming_tasks.length) {
      tasksEl.innerHTML = '<p class="empty-text">No upcoming tasks</p>';
    } else {
      tasksEl.innerHTML = `<div class="card" style="padding:0"><div class="task-list-compact">${dashStats.upcoming_tasks.map(t => {
        const isOverdue = isOverdueDate(t.due_date);
        return `<div class="task-item-compact" data-task-id="${t.id}">
          <span class="priority-dot priority-${t.priority}" aria-label="${t.priority} priority"></span>
          <span class="task-item-title">${esc(t.title)}</span>
          <span class="task-item-garden">${esc(t.garden_name)}</span>
          <span class="task-item-date ${isOverdue ? 'overdue' : ''}">${formatDate(t.due_date)}</span>
        </div>`;
      }).join('')}</div></div>`;
      tasksEl.querySelectorAll('.task-item-compact[data-task-id]').forEach(el => {
        makeKeyboardButton(el);
        el.addEventListener('click', () => {
          const task = dashStats.upcoming_tasks.find(t => t.id === el.dataset.taskId);
          if (task) showTaskDetailModal(task);
        });
      });
    }

    // Recent activity
    const actEl = document.getElementById('dashRecentActivity');
    if (!dashStats.recent_activity.length) {
      actEl.innerHTML = '<p class="empty-text">No recent activity</p>';
    } else {
      actEl.innerHTML = `<div class="card" style="padding:0"><div class="activity-list">${dashStats.recent_activity.map(a => `
        <div class="activity-item">
          <span class="audit-action audit-action-${a.action}">${esc(a.action)}</span>
          <span class="activity-detail">${esc(a.details || a.entity_type)}</span>
          <span class="activity-time">${formatDateTime(a.created_at)}</span>
        </div>
      `).join('')}</div></div>`;
    }
  } catch {
    const container = document.getElementById('dashboardContent');
    if (container) container.innerHTML = '<p class="empty-text">Failed to load dashboard data.</p>';
  }
}



export { renderDashboard };
