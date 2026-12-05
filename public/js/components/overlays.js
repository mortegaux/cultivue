import { esc } from '../utils.js';
import { navigateTo } from '../app.js';

// === Tag Select Component ===
function initTagSelect(containerId, items, opts = {}) {
  const container = document.getElementById(containerId);
  if (!container) return { getSelected: () => [] };
  const selected = new Set(opts.selected || []);
  const placeholder = opts.placeholder || 'Type to search...';
  const labelKey = opts.labelKey || 'name';
  const idKey = opts.idKey || 'id';
  const disabledIds = new Set(opts.disabledIds || []);

  function render() {
    const tags = items.filter(it => selected.has(it[idKey]));
    container.innerHTML = `
      <div class="tag-select-tags" id="${containerId}-tags">
        ${tags.map(it => `<span class="tag-select-tag">${esc(it[labelKey])}<button type="button" data-remove="${it[idKey]}" aria-label="Remove ${esc(it[labelKey])}">&times;</button></span>`).join('')}
        <input class="tag-select-input" id="${containerId}-input" placeholder="${selected.size ? '' : esc(placeholder)}" autocomplete="off">
      </div>
      <div class="tag-select-dropdown" id="${containerId}-dropdown" hidden></div>`;

    const input = document.getElementById(`${containerId}-input`);
    const dropdown = document.getElementById(`${containerId}-dropdown`);
    let highlightIdx = -1;

    container.querySelector(`#${containerId}-tags`).addEventListener('click', e => {
      if (e.target.tagName !== 'BUTTON') input.focus();
    });

    container.querySelectorAll('[data-remove]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        selected.delete(btn.dataset.remove);
        render();
      });
    });

    function showDropdown(filter) {
      const available = items.filter(it => !selected.has(it[idKey]) && !disabledIds.has(it[idKey]));
      const filtered = filter ? available.filter(it => it[labelKey].toLowerCase().includes(filter.toLowerCase())) : available;
      if (!filtered.length) {
        dropdown.innerHTML = `<div class="tag-select-empty">${filter ? 'No matches' : 'No items available'}</div>`;
      } else {
        dropdown.innerHTML = filtered.map((it, i) =>
          `<div class="tag-select-option ${i === highlightIdx ? 'highlighted' : ''}" data-id="${it[idKey]}">${esc(it[labelKey])}</div>`
        ).join('');
        dropdown.querySelectorAll('.tag-select-option').forEach(opt => {
          opt.addEventListener('mousedown', e => {
            e.preventDefault();
            selected.add(opt.dataset.id);
            render();
          });
        });
      }
      dropdown.hidden = false;
    }

    input.addEventListener('focus', () => { highlightIdx = -1; showDropdown(input.value); });
    input.addEventListener('input', () => { highlightIdx = -1; showDropdown(input.value); });
    input.addEventListener('blur', () => { setTimeout(() => { dropdown.hidden = true; }, 150); });
    input.addEventListener('keydown', e => {
      const opts = dropdown.querySelectorAll('.tag-select-option');
      if (e.key === 'ArrowDown') { e.preventDefault(); highlightIdx = Math.min(highlightIdx + 1, opts.length - 1); updateHighlight(opts); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); highlightIdx = Math.max(highlightIdx - 1, 0); updateHighlight(opts); }
      else if (e.key === 'Enter' && highlightIdx >= 0 && opts[highlightIdx]) { e.preventDefault(); selected.add(opts[highlightIdx].dataset.id); render(); }
      else if (e.key === 'Backspace' && !input.value && selected.size) { const last = [...selected].pop(); selected.delete(last); render(); }
    });

    function updateHighlight(opts) {
      opts.forEach((o, i) => o.classList.toggle('highlighted', i === highlightIdx));
      if (opts[highlightIdx]) {
        const opt = opts[highlightIdx];
        const dd = opt.parentElement;
        if (opt.offsetTop < dd.scrollTop) dd.scrollTop = opt.offsetTop;
        else if (opt.offsetTop + opt.offsetHeight > dd.scrollTop + dd.clientHeight) dd.scrollTop = opt.offsetTop + opt.offsetHeight - dd.clientHeight;
      }
    }
  }

  render();
  return { getSelected: () => [...selected] };
}

// === Modal with focus trap ===
let _modalPreviousFocus = null;

function showModal(html) {
  _modalPreviousFocus = document.activeElement;
  const backdrop = document.getElementById('modalBackdrop');
  const modal = document.getElementById('modal');
  modal.innerHTML = html;
  backdrop.hidden = false;
  document.body.style.overflow = 'hidden';

  // Focus trap (re-queries on each Tab so dynamically revealed fields like
  // #recurringDaysGroup, #newLocationInline, #tf-plant-group are included)
  const focusable = modal.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
  if (focusable.length) focusable[0].focus();

  function trapFocus(e) {
    if (e.key === 'Escape') { closeModal(); return; }
    if (e.key !== 'Tab') return;
    const els = modal.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    if (!els.length) return;
    const first = els[0], last = els[els.length - 1];
    if (e.shiftKey) { if (document.activeElement === first) { e.preventDefault(); last.focus(); } }
    else { if (document.activeElement === last) { e.preventDefault(); first.focus(); } }
  }

  modal._trapFocus = trapFocus;
  modal.addEventListener('keydown', trapFocus);
  backdrop.addEventListener('click', e => { if (e.target === backdrop) closeModal(); });
}

function closeModal() {
  const backdrop = document.getElementById('modalBackdrop');
  const modal = document.getElementById('modal');
  backdrop.hidden = true;
  document.body.style.overflow = '';
  if (modal._trapFocus) { modal.removeEventListener('keydown', modal._trapFocus); delete modal._trapFocus; }
  if (_modalPreviousFocus) { _modalPreviousFocus.focus(); _modalPreviousFocus = null; }
}

// === Drawer (slide-out panel) with focus trap ===
let _drawerPreviousFocus = null;

function showDrawer(html) {
  _drawerPreviousFocus = document.activeElement;
  const backdrop = document.getElementById('drawerBackdrop');
  const drawer = document.getElementById('drawer');
  drawer.innerHTML = html;
  backdrop.hidden = false;
  backdrop.classList.remove('closing');
  document.body.style.overflow = 'hidden';

  // Trigger slide-in on next frame
  requestAnimationFrame(() => { drawer.classList.add('open'); });

  // Focus trap
  const focusable = drawer.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
  if (focusable.length) focusable[0].focus();

  function trapFocus(e) {
    if (e.key === 'Escape') { closeDrawer(); return; }
    if (e.key !== 'Tab') return;
    const els = drawer.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    const first = els[0], last = els[els.length - 1];
    if (e.shiftKey) { if (document.activeElement === first) { e.preventDefault(); last.focus(); } }
    else { if (document.activeElement === last) { e.preventDefault(); first.focus(); } }
  }

  drawer._trapFocus = trapFocus;
  drawer.addEventListener('keydown', trapFocus);

  function onBackdropClick(e) { if (e.target === backdrop) closeDrawer(); }
  backdrop._backdropClick = onBackdropClick;
  backdrop.addEventListener('click', onBackdropClick);
}

function closeDrawer() {
  const backdrop = document.getElementById('drawerBackdrop');
  const drawer = document.getElementById('drawer');

  drawer.classList.remove('open');
  backdrop.classList.add('closing');

  function onDone() {
    drawer.removeEventListener('transitionend', onDone);
    clearTimeout(fallback);
    backdrop.hidden = true;
    backdrop.classList.remove('closing');
    document.body.style.overflow = '';
    drawer.innerHTML = '';
    if (drawer._trapFocus) { drawer.removeEventListener('keydown', drawer._trapFocus); delete drawer._trapFocus; }
    if (backdrop._backdropClick) { backdrop.removeEventListener('click', backdrop._backdropClick); delete backdrop._backdropClick; }
    if (_drawerPreviousFocus) { _drawerPreviousFocus.focus(); _drawerPreviousFocus = null; }
  }

  drawer.addEventListener('transitionend', onDone, { once: true });
  const fallback = setTimeout(onDone, 350);
}

// === More Bottom Sheet ===
function showMoreSheet() {
  const backdrop = document.getElementById('moreSheetBackdrop');
  const sheet = document.getElementById('moreSheet');

  // Build sheet content from secondary nav items
  const secondaryItems = document.querySelectorAll('.nav-secondary-item .nav-link');
  let itemsHtml = '';
  secondaryItems.forEach(link => {
    const page = link.dataset.page;
    const icon = link.querySelector('.material-symbols-outlined').textContent;
    const label = link.querySelector('.nav-label').textContent;
    const isActive = link.classList.contains('active');
    itemsHtml += `<button class="more-sheet-item${isActive ? ' active' : ''}" data-page="${page}" type="button"><span class="material-symbols-outlined" aria-hidden="true">${page === 'calendar' ? 'calendar_month' : icon}</span>${label}</button>`;
  });

  sheet.innerHTML = `
    <div class="more-sheet-handle"></div>
    <nav class="more-sheet-items">${itemsHtml}</nav>
  `;

  backdrop.hidden = false;
  backdrop.classList.remove('closing');
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => sheet.classList.add('open'));

  // Item click handler
  sheet.addEventListener('click', function onItemClick(e) {
    const btn = e.target.closest('.more-sheet-item');
    if (!btn) return;
    sheet.removeEventListener('click', onItemClick);
    closeMoreSheet();
    navigateTo(btn.dataset.page);
  });

  // Backdrop click
  function onBackdropClick(e) {
    if (e.target === backdrop) closeMoreSheet();
  }
  backdrop.addEventListener('click', onBackdropClick);
  backdrop._moreBackdropClick = onBackdropClick;

  // Escape key
  function onKeyDown(e) {
    if (e.key === 'Escape') closeMoreSheet();
  }
  document.addEventListener('keydown', onKeyDown);
  backdrop._moreKeyDown = onKeyDown;

  // Focus first item
  const firstItem = sheet.querySelector('.more-sheet-item');
  if (firstItem) firstItem.focus();
}

function closeMoreSheet() {
  const backdrop = document.getElementById('moreSheetBackdrop');
  const sheet = document.getElementById('moreSheet');

  sheet.classList.remove('open');
  backdrop.classList.add('closing');

  function onDone() {
    sheet.removeEventListener('transitionend', onDone);
    clearTimeout(fallback);
    backdrop.hidden = true;
    backdrop.classList.remove('closing');
    document.body.style.overflow = '';
    sheet.innerHTML = '';
    if (backdrop._moreBackdropClick) {
      backdrop.removeEventListener('click', backdrop._moreBackdropClick);
      delete backdrop._moreBackdropClick;
    }
    if (backdrop._moreKeyDown) {
      document.removeEventListener('keydown', backdrop._moreKeyDown);
      delete backdrop._moreKeyDown;
    }
  }

  sheet.addEventListener('transitionend', onDone, { once: true });
  const fallback = setTimeout(onDone, 350);
}


export { initTagSelect, showModal, closeModal, showDrawer, closeDrawer, showMoreSheet, closeMoreSheet };
