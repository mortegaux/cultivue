'use strict';

const assert = require('assert');

// Unit conversion + timezone display tests (#14). These import the real
// frontend ESM modules so the suite exercises the same code the browser runs.
describe('units.js conversions', () => {
  let units;
  let state;

  const waterTemp = { id: 'water_temp', name: 'Water Temperature', unit_metric: '°C', unit_imperial: '°F', decimal_places: 1, ideal_min: 18, ideal_max: 24, min_value: 0, max_value: 50 };
  const waterLevel = { id: 'water_level', name: 'Water Level', unit_metric: 'cm', unit_imperial: 'in', decimal_places: 1, ideal_min: null, ideal_max: null, min_value: 0, max_value: 500 };
  const ph = { id: 'ph', name: 'pH', unit_metric: '', unit_imperial: '', decimal_places: 1, ideal_min: 5.5, ideal_max: 6.5 };
  const ppm = { id: 'ppm', name: 'PPM', unit_metric: 'ppm', unit_imperial: 'ppm', decimal_places: 0 };

  before(async () => {
    state = (await import('../public/js/state.js')).state;
    units = await import('../public/js/units.js');
  });

  afterEach(() => { state.settings = {}; });

  describe('convertValue', () => {
    it('converts temperatures both directions', () => {
      assert.strictEqual(units.convertValue(0, '°C', '°F'), 32);
      assert.strictEqual(units.convertValue(100, '°C', '°F'), 212);
      assert.strictEqual(units.convertValue(20, '°C', '°F'), 68);
      assert.strictEqual(units.convertValue(32, '°F', '°C'), 0);
      assert.ok(Math.abs(units.convertValue(98.6, '°F', '°C') - 37) < 1e-9);
    });

    it('converts lengths', () => {
      assert.ok(Math.abs(units.convertValue(2.54, 'cm', 'in') - 1) < 1e-9);
      assert.ok(Math.abs(units.convertValue(100, 'cm', 'in') - 39.3700787) < 1e-6);
      assert.ok(Math.abs(units.convertValue(1, 'ft', 'cm') - 30.48) < 1e-9);
      assert.strictEqual(units.convertValue(1, 'm', 'cm'), 100);
      assert.ok(Math.abs(units.convertValue(10, 'mm', 'cm') - 1) < 1e-9);
    });

    it('converts volumes', () => {
      assert.ok(Math.abs(units.convertValue(1, 'gal', 'l') - 3.785411784) < 1e-9);
      assert.ok(Math.abs(units.convertValue(1000, 'ml', 'l') - 1) < 1e-9);
      assert.ok(Math.abs(units.convertValue(1, 'l', 'fl oz') - 33.814022) < 1e-5);
    });

    it('passes through identical, empty, and unknown units', () => {
      assert.strictEqual(units.convertValue(20, '°C', '°C'), 20);
      assert.strictEqual(units.convertValue(800, 'ppm', 'ppm'), 800);
      assert.strictEqual(units.convertValue(6.5, '', ''), 6.5);
      assert.strictEqual(units.convertValue(50, '%', 'ppm'), 50);
      assert.strictEqual(units.convertValue(null, '°C', '°F'), null);
    });
  });

  describe('display unit selection', () => {
    it('uses unit_imperial when imperial, unit_metric when metric', () => {
      state.settings = { default_units: 'imperial' };
      assert.strictEqual(units.displayUnit(waterTemp), '°F');
      assert.strictEqual(units.displayUnit(waterLevel), 'in');
      state.settings = { default_units: 'metric' };
      assert.strictEqual(units.displayUnit(waterTemp), '°C');
      assert.strictEqual(units.displayUnit(waterLevel), 'cm');
    });

    it('defaults to metric when unset and keeps unitless metrics unitless', () => {
      state.settings = {};
      assert.strictEqual(units.displayUnit(waterTemp), '°C');
      assert.strictEqual(units.displayUnit(ph), '');
      state.settings = { default_units: 'imperial' };
      assert.strictEqual(units.displayUnit(ph), '');
      assert.strictEqual(units.displayUnit(ppm), 'ppm');
    });
  });

  describe('round-trip (form input -> canonical storage -> display)', () => {
    it('round-trips temperature through display units', () => {
      state.settings = { default_units: 'imperial' };
      const displayed = units.toDisplayNumber(20, waterTemp);
      assert.strictEqual(displayed, 68);
      assert.ok(Math.abs(units.toCanonicalValue(displayed, waterTemp) - 20) < 0.06);
    });

    it('round-trips length through display units', () => {
      state.settings = { default_units: 'imperial' };
      const displayed = units.toDisplayNumber(10, waterLevel);
      assert.ok(Math.abs(displayed - 3.9) < 1e-9);
      assert.ok(Math.abs(units.toCanonicalValue(displayed, waterLevel) - 10) < 0.15);
    });

    it('is a no-op round-trip in metric mode', () => {
      state.settings = { default_units: 'metric' };
      assert.strictEqual(units.toDisplayNumber(20, waterTemp), 20);
      assert.strictEqual(units.toCanonicalValue(20, waterTemp), 20);
    });
  });

  describe('formatMetricValue', () => {
    it('formats with converted value, decimals, and unit', () => {
      state.settings = { default_units: 'metric' };
      assert.strictEqual(units.formatMetricValue(20, waterTemp), '20.0 °C');
      state.settings = { default_units: 'imperial' };
      assert.strictEqual(units.formatMetricValue(20, waterTemp), '68.0 °F');
      assert.strictEqual(units.formatMetricValue(6.5, ph), '6.5');
      assert.strictEqual(units.formatMetricValue(800, ppm), '800 ppm');
    });

    it('handles null and text values', () => {
      assert.strictEqual(units.formatMetricValue(null, waterTemp), '--');
      assert.strictEqual(units.formatMetricValue('10-10-10', { unit_metric: '', unit_imperial: '', decimal_places: 0 }), '10-10-10');
    });
  });
});

describe('timezone-aware formatting', () => {
  let state;
  let utils;

  before(async () => {
    state = (await import('../public/js/state.js')).state;
    utils = await import('../public/js/utils.js');
  });

  afterEach(() => { state.settings = {}; });

  it('formats instants in the configured timezone', () => {
    const iso = '2026-12-05T20:00:00Z';
    state.settings = { timezone: 'America/Chicago' };
    assert.strictEqual(utils.formatDateTime(iso), 'Dec 5, 2026, 2:00 PM');
    state.settings = { timezone: 'Asia/Tokyo' };
    assert.strictEqual(utils.formatDateTime(iso), 'Dec 6, 2026, 5:00 AM');
  });

  it('falls back to browser-local for missing or invalid timezones', () => {
    state.settings = {};
    assert.doesNotThrow(() => utils.formatDateTime('2026-12-05T20:00:00Z'));
    state.settings = { timezone: 'Not/AZone' };
    assert.doesNotThrow(() => utils.formatDateTime('2026-12-05T20:00:00Z'));
  });

  it('never shifts calendar dates when formatting date-only values', () => {
    state.settings = { timezone: 'Pacific/Kiritimati' };
    assert.strictEqual(utils.formatDate('2026-10-08'), 'Oct 8, 2026');
    state.settings = { timezone: 'Pacific/Niue' };
    assert.strictEqual(utils.formatDate('2026-10-08'), 'Oct 8, 2026');
  });

  it('todayLocal returns a valid calendar date in the configured timezone', () => {
    state.settings = { timezone: 'America/Chicago' };
    assert.match(utils.todayLocal(), /^\d{4}-\d{2}-\d{2}$/);
  });
});