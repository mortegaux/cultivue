'use strict';

// #30: unknown-route fallback, overlay close on popstate, aria-selected sync.
// The repo has no DOM harness, so frontend structure is verified by source
// scan (same precedent as garden-types-accordion.test.js).
const assert = require('assert');
const fs = require('fs');
const path = require('path');

function read(rel) { return fs.readFileSync(path.join(__dirname, '..', rel), 'utf8'); }

describe('Routing fallback and tab accessibility (#30)', function () {
  const appJs = read('public/js/app.js');
  const tasksJs = read('public/js/pages/tasks.js');
  const gardensJs = read('public/js/pages/gardens.js');
  const logsJs = read('public/js/pages/logs.js');
  const calendarJs = read('public/js/pages/calendar.js');

  it('renderPage has a default case that falls back to the dashboard', function () {
    assert.ok(/default:\s*\{[^}]*state\.currentPage = 'dashboard'/.test(appJs),
      'renderPage should default unknown pages to dashboard');
  });

  it('routeFromPath validates the page and falls back for unknown routes', function () {
    assert.ok(appJs.includes('KNOWN_PAGES'), 'routeFromPath should validate against KNOWN_PAGES');
    assert.ok(/if \(!KNOWN_PAGES\.has\(page\)\)/.test(appJs), 'unknown pages should be rejected');
    assert.ok(/history\.replaceState\(null, '', '\/dashboard'\)/.test(appJs),
      'URL should be rewritten to /dashboard for unknown routes');
  });

  it('routeFromPath closes open overlays on popstate', function () {
    assert.ok(appJs.includes('closeModal, closeDrawer, closeMoreSheet'),
      'overlay closers should be imported into app.js');
    assert.ok(/if \(!document\.getElementById\('modalBackdrop'\)\?\.hidden\) closeModal\(\);/.test(appJs),
      'open modal should be closed on route change');
    assert.ok(/if \(!document\.getElementById\('drawerBackdrop'\)\?\.hidden\) closeDrawer\(\);/.test(appJs),
      'open drawer should be closed on route change');
    assert.ok(/if \(!document\.getElementById\('moreSheetBackdrop'\)\?\.hidden\) closeMoreSheet\(\);/.test(appJs),
      'open more-sheet should be closed on route change');
  });

  it('tasks.js tabs carry and sync aria-selected', function () {
    assert.ok(tasksJs.includes('aria-selected="true" data-tab="active"'), 'active tab should start selected');
    assert.ok(tasksJs.includes('aria-selected="false" data-tab="disabled"'));
    assert.ok(tasksJs.includes('aria-selected="false" data-tab="completed"'));
    assert.ok(/t\.setAttribute\('aria-selected', 'false'\)/.test(tasksJs), 'handler should deselect others');
    assert.ok(/btn\.setAttribute\('aria-selected', 'true'\)/.test(tasksJs), 'handler should select clicked tab');
  });

  it('gardens.js metric and task tabs carry and sync aria-selected', function () {
    assert.ok(gardensJs.includes('aria-selected="${i === 0}"'), 'metric tabs should render aria-selected');
    assert.ok(gardensJs.includes('aria-selected="true" data-tab="active"'));
    assert.ok(gardensJs.includes('aria-selected="false" data-tab="completed"'));
    assert.ok(/t\.setAttribute\('aria-selected', 'false'\)/.test(gardensJs));
    assert.ok(/btn\.setAttribute\('aria-selected', 'true'\)/.test(gardensJs));
  });

  it('logs.js metric tabs carry and sync aria-selected', function () {
    assert.ok(logsJs.includes('aria-selected="${i === 0}"'));
    assert.ok(/t\.setAttribute\('aria-selected', 'false'\)/.test(logsJs));
    assert.ok(/btn\.setAttribute\('aria-selected', 'true'\)/.test(logsJs));
  });

  it('calendar.js category filters are a synced tablist', function () {
    assert.ok(calendarJs.includes('role="tablist" aria-label="Crop categories"'));
    assert.ok(calendarJs.includes('role="tab" aria-selected="${activeCategory === c}"'));
    assert.ok(/t\.setAttribute\('aria-selected', String\(t === btn\)\)/.test(calendarJs));
  });
});