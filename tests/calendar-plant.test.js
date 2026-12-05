'use strict';

const assert = require('assert');

// Import the real frontend ES modules (pure JS, safe to load in Node) so
// tests exercise the same code the browser runs instead of a duplicate.
let utils;
let stateMod;

describe('monthInRange helper', function () {
  before(async function () {
    utils = await import('../public/js/utils.js');
  });

  it('handles normal ranges (start <= end)', function () {
    assert.strictEqual(utils.monthInRange(3, 2, 4), true);
    assert.strictEqual(utils.monthInRange(2, 2, 4), true);
    assert.strictEqual(utils.monthInRange(4, 2, 4), true);
    assert.strictEqual(utils.monthInRange(5, 2, 4), false);
    assert.strictEqual(utils.monthInRange(1, 2, 4), false);
  });

  it('handles single-month ranges', function () {
    assert.strictEqual(utils.monthInRange(5, 5, 5), true);
    assert.strictEqual(utils.monthInRange(4, 5, 5), false);
    assert.strictEqual(utils.monthInRange(6, 5, 5), false);
  });

  it('handles wrap-around ranges where end < start (e.g., Oct-Feb)', function () {
    // In range: Oct, Nov, Dec (after start) and Jan, Feb (before end)
    assert.strictEqual(utils.monthInRange(10, 10, 2), true);
    assert.strictEqual(utils.monthInRange(11, 10, 2), true);
    assert.strictEqual(utils.monthInRange(12, 10, 2), true);
    assert.strictEqual(utils.monthInRange(1, 10, 2), true);
    assert.strictEqual(utils.monthInRange(2, 10, 2), true);
    // Out of range: Mar-Sep
    assert.strictEqual(utils.monthInRange(3, 10, 2), false);
    assert.strictEqual(utils.monthInRange(6, 10, 2), false);
    assert.strictEqual(utils.monthInRange(9, 10, 2), false);
  });

  it('returns false when start or end is missing', function () {
    assert.strictEqual(utils.monthInRange(3, null, 5), false);
    assert.strictEqual(utils.monthInRange(3, 2, null), false);
    assert.strictEqual(utils.monthInRange(3, undefined, 5), false);
  });
});

describe('Calendar Plant Creation Helper', function () {
  const tomatoCrop = {
    id: 'tomato-temperate',
    name: 'Tomato',
    category: 'vegetable',
    sow_indoor_start: 2,
    sow_indoor_end: 3,
    transplant_start: 5,
    transplant_end: 6,
    harvest_start: 7,
    harvest_end: 10,
    days_to_maturity_min: 60,
    days_to_maturity_max: 85,
    notes: 'Start indoors 6-8 weeks before last frost.'
  };

  let savedSeeds;
  let savedGardenId;

  before(async function () {
    utils = await import('../public/js/utils.js');
    stateMod = await import('../public/js/state.js');
    savedSeeds = stateMod.state.seeds;
    savedGardenId = stateMod.state.selectedGardenId;
  });

  afterEach(function () {
    stateMod.state.seeds = savedSeeds;
    stateMod.state.selectedGardenId = savedGardenId;
  });

  it('auto-populates basic crop details (name, species, plant_type, notes)', function () {
    const data = utils.buildInitialPlantData(tomatoCrop, 2);
    assert.strictEqual(data.name, 'Tomato');
    assert.strictEqual(data.species, 'Tomato');
    assert.strictEqual(data.plant_type, 'vegetables');
    assert.ok(data.notes.includes('Start indoors 6-8 weeks before last frost.'));
    assert.ok(data.notes.includes('Days to maturity: 60\u201385 days.'));
  });

  it('selects seed stage during indoor/outdoor sow months', function () {
    const data = utils.buildInitialPlantData(tomatoCrop, 3);
    assert.strictEqual(data.current_stage, 'seed');
  });

  it('selects seedling stage during transplant months', function () {
    const data = utils.buildInitialPlantData(tomatoCrop, 5);
    assert.strictEqual(data.current_stage, 'seedling');
  });

  it('selects harvest stage during harvest months', function () {
    const data = utils.buildInitialPlantData(tomatoCrop, 8);
    assert.strictEqual(data.current_stage, 'harvest');
  });

  it('maps crop categories correctly to plant types', function () {
    assert.strictEqual(utils.buildInitialPlantData({ name: 'Basil', category: 'herb' }).plant_type, 'herbs');
    assert.strictEqual(utils.buildInitialPlantData({ name: 'Strawberry', category: 'fruit' }).plant_type, 'fruits');
    assert.strictEqual(utils.buildInitialPlantData({ name: 'Marigold', category: 'flower' }).plant_type, 'flowers');
  });

  it('pre-selects matching seed from inventory when available', function () {
    stateMod.state.seeds = [
      { id: 'seed-1', name: 'Beefsteak Tomato', variety: 'Heirloom' },
      { id: 'seed-2', name: 'Sweet Basil', variety: 'Genovese' }
    ];
    stateMod.state.selectedGardenId = 'garden-main';

    const tomatoData = utils.buildInitialPlantData(tomatoCrop, 3);
    assert.strictEqual(tomatoData.seed_id, 'seed-1');
    assert.strictEqual(tomatoData.garden_id, 'garden-main');

    const basilData = utils.buildInitialPlantData({ name: 'Basil', category: 'herb' }, 4);
    assert.strictEqual(basilData.seed_id, 'seed-2');
  });

  it('detects stages for wrap-around winter ranges (e.g., Nov-Feb harvest)', function () {
    const winterCrop = {
      name: 'Kale',
      category: 'vegetable',
      sow_indoor_start: 8,
      sow_indoor_end: 9,
      harvest_start: 11,
      harvest_end: 2
    };
    // Months inside the wrapped window (previously never matched: m >= 11 && m <= 2)
    assert.strictEqual(utils.buildInitialPlantData(winterCrop, 11).current_stage, 'harvest');
    assert.strictEqual(utils.buildInitialPlantData(winterCrop, 12).current_stage, 'harvest');
    assert.strictEqual(utils.buildInitialPlantData(winterCrop, 1).current_stage, 'harvest');
    assert.strictEqual(utils.buildInitialPlantData(winterCrop, 2).current_stage, 'harvest');
    // Sow window inside a wrapped range (Aug-Feb sow: fall/sown months map to seed)
    const wrappedSow = { name: 'Garlic', category: 'vegetable', sow_indoor_start: 10, sow_indoor_end: 2 };
    assert.strictEqual(utils.buildInitialPlantData(wrappedSow, 11).current_stage, 'seed');
    assert.strictEqual(utils.buildInitialPlantData(wrappedSow, 1).current_stage, 'seed');
  });
});
