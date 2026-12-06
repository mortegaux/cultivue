'use strict';

require('./setup');
const assert = require('assert');
const supertest = require('supertest');

let app, request;

before(function () {
  app = require('../server/index');
  request = supertest(app);
});

// Helper to get admin cookie (relies on auth.test.js running first and creating admin)
async function getAdminCookie() {
  const res = await request.post('/api/auth/login').send({ username: 'admin', password: 'TestPass1' });
  const cookies = res.headers['set-cookie'];
  if (!cookies) return '';
  return cookies.map(c => c.split(';')[0]).join('; ');
}

describe('Gardens API', function () {
  let cookie, gardenId;

  before(async function () {
    cookie = await getAdminCookie();
  });

  it('POST /api/gardens — create garden', async function () {
    const res = await request.post('/api/gardens')
      .set('Cookie', cookie)
      .send({ name: 'Test Garden', garden_type_id: 'hydro-dwc', plant_types: ['vegetables'] });
    assert.strictEqual(res.status, 201);
    assert.ok(res.body.id);
    gardenId = res.body.id;
  });

  it('GET /api/gardens — list gardens', async function () {
    const res = await request.get('/api/gardens').set('Cookie', cookie);
    assert.strictEqual(res.status, 200);
    assert.ok(Array.isArray(res.body));
    assert.ok(res.body.length >= 1);
  });

  it('PUT /api/gardens/:id — update garden', async function () {
    const res = await request.put(`/api/gardens/${gardenId}`)
      .set('Cookie', cookie)
      .send({ name: 'Updated Garden', garden_type_id: 'hydro-nft', plant_types: ['herbs'], is_active: true });
    assert.strictEqual(res.status, 200);
  });

  it('DELETE /api/gardens/:id — delete garden', async function () {
    // Create a temp garden to delete
    const create = await request.post('/api/gardens')
      .set('Cookie', cookie)
      .send({ name: 'To Delete', garden_type_id: 'hydro-dwc' });
    const res = await request.delete(`/api/gardens/${create.body.id}`).set('Cookie', cookie);
    assert.strictEqual(res.status, 200);
  });

  // Garden type validation (#24)
  describe('Garden type validation', function () {
    it('POST rejects unknown garden_type_id', async function () {
      const res = await request.post('/api/gardens')
        .set('Cookie', cookie)
        .send({ name: 'Bad Type', garden_type_id: 'not-a-real-type' });
      assert.strictEqual(res.status, 400);
      assert.match(res.body.error, /garden_type_id/i);
    });

    it('POST rejects missing system_type and garden_type_id', async function () {
      const res = await request.post('/api/gardens')
        .set('Cookie', cookie)
        .send({ name: 'No Type' });
      assert.strictEqual(res.status, 400);
      assert.match(res.body.error, /required/i);
    });

    it('PUT rejects omitting both system_type and garden_type_id', async function () {
      const create = await request.post('/api/gardens')
        .set('Cookie', cookie)
        .send({ name: 'PUT Type Test', garden_type_id: 'hydro-dwc' });
      const res = await request.put(`/api/gardens/${create.body.id}`)
        .set('Cookie', cookie)
        .send({ name: 'PUT Type Test', plant_types: ['herbs'] });
      assert.strictEqual(res.status, 400);
      assert.match(res.body.error, /required/i);
      // Cleanup
      await request.delete(`/api/gardens/${create.body.id}`).set('Cookie', cookie);
    });

    it('POST accepts a valid SYSTEM_TYPES value without garden_type_id', async function () {
      const res = await request.post('/api/gardens')
        .set('Cookie', cookie)
        .send({ name: 'Enum Only', system_type: 'nft' });
      assert.strictEqual(res.status, 201);
      assert.strictEqual(res.body.system_type, 'nft');
      await request.delete(`/api/gardens/${res.body.id}`).set('Cookie', cookie);
    });
  });

  // Log entries
  describe('Log Entries', function () {
    let logId;

    it('POST /api/gardens/:id/logs — create log', async function () {
      const res = await request.post(`/api/gardens/${gardenId}/logs`)
        .set('Cookie', cookie)
        .send({ metric_data: { ph: 6.0, ppm: 1000 }, notes: 'Test log' });
      assert.strictEqual(res.status, 201);
      logId = res.body.id;
    });

    it('GET /api/gardens/:id/logs — list logs', async function () {
      const res = await request.get(`/api/gardens/${gardenId}/logs`).set('Cookie', cookie);
      assert.strictEqual(res.status, 200);
      assert.ok(res.body.length >= 1);
    });

    it('PUT /api/logs/:id — update log', async function () {
      const res = await request.put(`/api/logs/${logId}`)
        .set('Cookie', cookie)
        .send({ ph: 6.5, metric_data: { ph: 6.5 }, notes: 'Updated' });
      assert.strictEqual(res.status, 200);
    });

    it('DELETE /api/logs/:id — delete log', async function () {
      const res = await request.delete(`/api/logs/${logId}`).set('Cookie', cookie);
      assert.strictEqual(res.status, 200);
    });
  });

  // Tasks
  describe('Tasks', function () {
    let taskId;

    it('POST /api/gardens/:id/tasks — create task', async function () {
      const res = await request.post(`/api/gardens/${gardenId}/tasks`)
        .set('Cookie', cookie)
        .send({ title: 'Test Task', due_date: new Date().toISOString(), priority: 'high' });
      assert.strictEqual(res.status, 201);
      taskId = res.body.id;
    });

    it('PATCH /api/tasks/:id/toggle — toggle task', async function () {
      const res = await request.patch(`/api/tasks/${taskId}/toggle`).set('Cookie', cookie);
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.is_completed, true);
    });

    it('GET /api/tasks — list all tasks', async function () {
      const res = await request.get('/api/tasks').set('Cookie', cookie);
      assert.strictEqual(res.status, 200);
      assert.ok(Array.isArray(res.body));
    });

    it('DELETE /api/tasks/:id', async function () {
      const res = await request.delete(`/api/tasks/${taskId}`).set('Cookie', cookie);
      assert.strictEqual(res.status, 200);
    });
  });

  // Plants
  describe('Plants', function () {
    let plantId;

    it('POST /api/gardens/:id/plants — create plant', async function () {
      const res = await request.post(`/api/gardens/${gardenId}/plants`)
        .set('Cookie', cookie)
        .send({ name: 'Basil', plant_type: 'herbs', species: 'Sweet Basil', current_stage: 'seedling' });
      assert.strictEqual(res.status, 201);
      plantId = res.body.id;
    });

    it('PUT /api/plants/:id — update plant', async function () {
      const res = await request.put(`/api/plants/${plantId}`)
        .set('Cookie', cookie)
        .send({ name: 'Basil Updated', plant_type: 'herbs', species: 'Sweet Basil', current_stage: 'vegetative', is_active: true });
      assert.strictEqual(res.status, 200);
    });

    it('POST /api/gardens/:id/plants — create houseplant with thriving stage', async function () {
      const res = await request.post(`/api/gardens/${gardenId}/plants`)
        .set('Cookie', cookie)
        .send({ name: 'Fiddle Leaf Fig', plant_type: 'houseplant', species: 'Ficus lyrata', current_stage: 'Thriving' });
      assert.strictEqual(res.status, 201);
      assert.strictEqual(res.body.current_stage, 'thriving');
      assert.strictEqual(res.body.plant_type, 'houseplant');

      const updateRes = await request.put(`/api/plants/${res.body.id}`)
        .set('Cookie', cookie)
        .send({ name: 'Fiddle Leaf Fig', plant_type: 'houseplant', species: 'Ficus lyrata', current_stage: 'thriving', is_active: true });
      assert.strictEqual(updateRes.status, 200);
      assert.strictEqual(updateRes.body.success, true);

      const listRes = await request.get(`/api/gardens/${gardenId}/plants`).set('Cookie', cookie);
      const updated = listRes.body.find(p => p.id === res.body.id);
      assert.strictEqual(updated.current_stage, 'thriving');

      await request.delete(`/api/plants/${res.body.id}`).set('Cookie', cookie);
    });

    it('DELETE /api/plants/:id', async function () {
      const res = await request.delete(`/api/plants/${plantId}`).set('Cookie', cookie);
      assert.strictEqual(res.status, 200);
    });
  });
});

describe('Settings API', function () {
  let cookie;
  before(async function () { cookie = await getAdminCookie(); });

  it('GET /api/settings', async function () {
    const res = await request.get('/api/settings').set('Cookie', cookie);
    assert.strictEqual(res.status, 200);
  });

  it('PUT /api/settings/:key', async function () {
    const res = await request.put('/api/settings/app_name')
      .set('Cookie', cookie)
      .send({ value: 'TestApp', type: 'string' });
    assert.strictEqual(res.status, 200);
  });

  it('should reject protected keys', async function () {
    const res = await request.put('/api/settings/setup_completed')
      .set('Cookie', cookie)
      .send({ value: 'false', type: 'boolean' });
    assert.strictEqual(res.status, 403);
  });
});

describe('Garden Types & Metrics API', function () {
  let cookie;
  before(async function () { cookie = await getAdminCookie(); });

  it('GET /api/garden-types', async function () {
    const res = await request.get('/api/garden-types').set('Cookie', cookie);
    assert.strictEqual(res.status, 200);
    assert.ok(res.body.length > 0);
  });

  it('PUT /api/garden-types/:id — update garden type', async function () {
    const res = await request.put('/api/garden-types/hydro-dwc')
      .set('Cookie', cookie)
      .send({ is_enabled: false });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);

    const check = await request.get('/api/garden-types').set('Cookie', cookie);
    const dwc = check.body.find(t => t.id === 'hydro-dwc');
    assert.strictEqual(dwc.is_enabled, false);

    // Re-enable
    await request.put('/api/garden-types/hydro-dwc').set('Cookie', cookie).send({ is_enabled: true });
  });

  it('PUT /api/garden-types/category/:category — disable and enable all in category', async function () {
    const res = await request.put('/api/garden-types/category/hydroponic')
      .set('Cookie', cookie)
      .send({ is_enabled: false });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);
    assert.ok(res.body.count > 0);

    const check = await request.get('/api/garden-types').set('Cookie', cookie);
    const hydros = check.body.filter(t => t.category === 'hydroponic');
    assert.ok(hydros.every(t => t.is_enabled === false));

    // Re-enable all
    const res2 = await request.put('/api/garden-types/category/hydroponic')
      .set('Cookie', cookie)
      .send({ is_enabled: true });
    assert.strictEqual(res2.status, 200);
    assert.strictEqual(res2.body.success, true);

    const check2 = await request.get('/api/garden-types').set('Cookie', cookie);
    const hydros2 = check2.body.filter(t => t.category === 'hydroponic');
    assert.ok(hydros2.every(t => t.is_enabled === true));
  });

  it('GET /api/garden-types/:id/metrics', async function () {
    const res = await request.get('/api/garden-types/hydro-dwc/metrics').set('Cookie', cookie);
    assert.strictEqual(res.status, 200);
    assert.ok(res.body.length > 0);
  });

  it('GET /api/metrics', async function () {
    const res = await request.get('/api/metrics').set('Cookie', cookie);
    assert.strictEqual(res.status, 200);
    assert.ok(res.body.length > 0);
  });
});

describe('Dashboard & Stats API', function () {
  let cookie;
  before(async function () { cookie = await getAdminCookie(); });

  it('GET /api/dashboard/stats', async function () {
    const res = await request.get('/api/dashboard/stats').set('Cookie', cookie);
    assert.strictEqual(res.status, 200);
    assert.ok('total_gardens' in res.body);
  });
});

describe('Devices API', function () {
  let cookie, deviceId;
  before(async function () { cookie = await getAdminCookie(); });

  it('POST /api/devices — create device', async function () {
    const res = await request.post('/api/devices')
      .set('Cookie', cookie)
      .send({ name: 'Test Sensor', device_type: 'sensor' });
    assert.strictEqual(res.status, 201);
    deviceId = res.body.id;
  });

  it('GET /api/devices — list devices', async function () {
    const res = await request.get('/api/devices').set('Cookie', cookie);
    assert.strictEqual(res.status, 200);
    assert.ok(res.body.length >= 1);
  });

  it('POST /api/devices/:id/keys — create API key', async function () {
    const res = await request.post(`/api/devices/${deviceId}/keys`)
      .set('Cookie', cookie)
      .send({ label: 'test-key' });
    assert.strictEqual(res.status, 201);
    assert.ok(res.body.raw_key);
  });

  it('POST /api/sensor/readings — submit readings with API key', async function () {
    // Get a key
    const keyRes = await request.post(`/api/devices/${deviceId}/keys`)
      .set('Cookie', cookie)
      .send({ label: 'sensor-key' });
    const apiKey = keyRes.body.raw_key;

    const res = await request.post('/api/sensor/readings')
      .set('X-API-Key', apiKey)
      .send({ readings: [{ metric_id: 'ph', value: 6.2 }, { metric_id: 'ppm', value: 1100 }] });
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.accepted, 2);
  });

  it('GET /api/sensor/readings/:deviceId', async function () {
    const res = await request.get(`/api/sensor/readings/${deviceId}`).set('Cookie', cookie);
    assert.strictEqual(res.status, 200);
    assert.ok(res.body.length >= 2);
  });

  // Sensor ingestion validation (#27)
  it('POST /api/sensor/readings rejects invalid batch items with 400', async function () {
    const keyRes = await request.post(`/api/devices/${deviceId}/keys`)
      .set('Cookie', cookie)
      .send({ label: 'sensor-key-2' });
    const apiKey = keyRes.body.raw_key;

    // Missing metric_id
    let res = await request.post('/api/sensor/readings')
      .set('X-API-Key', apiKey)
      .send({ readings: [{ value: 6.2 }] });
    assert.strictEqual(res.status, 400);
    assert.match(res.body.error, /metric_id/);

    // Non-numeric value
    res = await request.post('/api/sensor/readings')
      .set('X-API-Key', apiKey)
      .send({ readings: [{ metric_id: 'ph', value: 'abc' }] });
    assert.strictEqual(res.status, 400);
    assert.match(res.body.error, /value/);

    // Invalid recorded_at
    res = await request.post('/api/sensor/readings')
      .set('X-API-Key', apiKey)
      .send({ readings: [{ metric_id: 'ph', value: 6.2, recorded_at: 'not-a-date' }] });
    assert.strictEqual(res.status, 400);
    assert.match(res.body.error, /recorded_at/);

    // Empty batch
    res = await request.post('/api/sensor/readings')
      .set('X-API-Key', apiKey)
      .send({ readings: [] });
    assert.strictEqual(res.status, 400);

    // A valid batch is still accepted and preserves recorded_at
    res = await request.post('/api/sensor/readings')
      .set('X-API-Key', apiKey)
      .send({ readings: [{ metric_id: 'ph', value: 6.2, recorded_at: '2026-01-15T10:00:00Z' }] });
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.readings[0].recorded_at, '2026-01-15T10:00:00.000Z');
  });

  it('GET /api/sensor/readings/:deviceId returns 404 for unknown device', async function () {
    const res = await request.get('/api/sensor/readings/00000000-0000-4000-8000-000000000000').set('Cookie', cookie);
    assert.strictEqual(res.status, 404);
  });

  it('DELETE /api/devices/:id', async function () {
    const res = await request.delete(`/api/devices/${deviceId}`).set('Cookie', cookie);
    assert.strictEqual(res.status, 200);
  });
});

describe('Webhooks API', function () {
  let cookie, webhookId;
  before(async function () { cookie = await getAdminCookie(); });

  it('POST /api/webhooks — create webhook', async function () {
    const res = await request.post('/api/webhooks')
      .set('Cookie', cookie)
      .send({ name: 'Test Hook', url: 'https://httpbin.org/post', events: ['sensor_reading'], retry_count: 1 });
    assert.strictEqual(res.status, 201);
    webhookId = res.body.id;
  });

  it('GET /api/webhooks — list webhooks', async function () {
    const res = await request.get('/api/webhooks').set('Cookie', cookie);
    assert.strictEqual(res.status, 200);
    assert.ok(res.body.length >= 1);
  });

  it('GET /api/webhooks/:id/logs', async function () {
    const res = await request.get(`/api/webhooks/${webhookId}/logs`).set('Cookie', cookie);
    assert.strictEqual(res.status, 200);
    assert.ok(Array.isArray(res.body));
  });

  it('DELETE /api/webhooks/:id', async function () {
    const res = await request.delete(`/api/webhooks/${webhookId}`).set('Cookie', cookie);
    assert.strictEqual(res.status, 200);
  });
});

describe('CSV Export', function () {
  let cookie, gardenId;
  before(async function () {
    cookie = await getAdminCookie();
    const gardens = await request.get('/api/gardens').set('Cookie', cookie);
    gardenId = gardens.body[0]?.id;
  });

  it('GET /api/export/logs/:gardenId', async function () {
    if (!gardenId) return;
    const res = await request.get(`/api/export/logs/${gardenId}`).set('Cookie', cookie);
    assert.strictEqual(res.status, 200);
    assert.ok(res.headers['content-type'].includes('text/csv'));
  });

  it('GET /api/export/plants/:gardenId', async function () {
    if (!gardenId) return;
    const res = await request.get(`/api/export/plants/${gardenId}`).set('Cookie', cookie);
    assert.strictEqual(res.status, 200);
    assert.ok(res.headers['content-type'].includes('text/csv'));
  });
});

describe('Planting Calendar API', function () {
  let cookie, gardenId;
  before(async function () {
    cookie = await getAdminCookie();
    const gardens = await request.get('/api/gardens').set('Cookie', cookie);
    gardenId = gardens.body[0]?.id;
  });

  it('GET /api/planting-calendar — retrieve calendar crops', async function () {
    const res = await request.get('/api/planting-calendar?zone=6').set('Cookie', cookie);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.zone, 6);
    assert.strictEqual(res.body.zone_group, 'temperate');
    assert.ok(Array.isArray(res.body.crops));
    assert.ok(res.body.crops.length > 0);
    const tomato = res.body.crops.find(c => c.name === 'Tomato');
    assert.ok(tomato);
    assert.strictEqual(tomato.category, 'vegetable');
  });

  it('POST /api/gardens/:id/plants — create plant from crop pre-population data', async function () {
    if (!gardenId) return;
    const res = await request.post(`/api/gardens/${gardenId}/plants`)
      .set('Cookie', cookie)
      .send({
        name: 'Tomato',
        species: 'Tomato',
        plant_type: 'vegetables',
        seeded_date: '2026-03-01',
        current_stage: 'seed',
        notes: 'Start indoors 6-8 weeks before last frost.\nDays to maturity: 60–85 days.'
      });
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.name, 'Tomato');
    assert.strictEqual(res.body.species, 'Tomato');
    assert.strictEqual(res.body.plant_type, 'vegetables');
    assert.strictEqual(res.body.current_stage, 'seed');
    assert.ok(res.body.notes.includes('Days to maturity'));

    // Clean up created plant
    await request.delete(`/api/plants/${res.body.id}`).set('Cookie', cookie);
  });
});

describe('Security & Reliability Regression Tests', function () {
  let adminCookie, regCookie, gardenId;

  before(async function () {
    adminCookie = await getAdminCookie();
    const g = await request.post('/api/gardens')
      .set('Cookie', adminCookie)
      .send({ name: 'Regression Garden', garden_type_id: 'hydro-dwc', plant_types: ['vegetables'] });
    gardenId = g.body.id;

    await request.post('/api/admin/users')
      .set('Cookie', adminCookie)
      .send({ username: 'wave1reg', display_name: 'Wave1 User', password: 'Password123', is_admin: false });
    const login = await request.post('/api/auth/login')
      .send({ username: 'wave1reg', password: 'Password123' });
    regCookie = (login.headers['set-cookie'] || []).map(c => c.split(';')[0]).join('; ');
  });

  after(async function () {
    if (gardenId) await request.delete(`/api/gardens/${gardenId}`).set('Cookie', adminCookie);
  });

  it('GET /api/health returns 200 ok', async function () {
    const res = await request.get('/api/health');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.status, 'ok');
  });

  it('unknown /api/* route returns 404 JSON', async function () {
    const res = await request.get('/api/nonexistent-endpoint');
    assert.strictEqual(res.status, 404);
    assert.strictEqual(res.body.error, 'Not found');
  });

  it('GET /api/settings redacts perenual_api_key', async function () {
    await request.put('/api/settings/perenual_api_key').set('Cookie', adminCookie).send({ value: 'secret-key-123' });
    const res = await request.get('/api/settings').set('Cookie', regCookie);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.perenual_api_key, undefined);
    assert.strictEqual(res.body.perenual_api_key_configured, true);
  });

  it('GET /api/audit requires admin', async function () {
    const reg = await request.get('/api/audit').set('Cookie', regCookie);
    assert.strictEqual(reg.status, 403);
    const adm = await request.get('/api/audit').set('Cookie', adminCookie);
    assert.strictEqual(adm.status, 200);
  });

  it('POST /api/gardens/:gardenId/logs syncs metric_data and rejects non-object metric_data', async function () {
    const bad = await request.post(`/api/gardens/${gardenId}/logs`)
      .set('Cookie', adminCookie)
      .send({ metric_data: ['not', 'an', 'object'] });
    assert.strictEqual(bad.status, 400);

    const ok = await request.post(`/api/gardens/${gardenId}/logs`)
      .set('Cookie', adminCookie)
      .send({ metric_data: { ph: 6.1, ppm: 950, water_temp: 20.5 } });
    assert.strictEqual(ok.status, 201);
    assert.strictEqual(ok.body.ph, 6.1);
    assert.strictEqual(ok.body.ppm, 950);
    assert.strictEqual(ok.body.water_temp, 20.5);
  });

  it('returns 404/400 on nonexistent parent or optional foreign keys', async function () {
    const missingId = '00000000-0000-0000-0000-000000000000';
    const r1 = await request.post(`/api/gardens/${missingId}/logs`).set('Cookie', adminCookie).send({ ph: 6.0 });
    assert.strictEqual(r1.status, 404);
    const r2 = await request.post('/api/tasks').set('Cookie', adminCookie).send({ title: 'T', due_date: '2026-05-01', garden_id: missingId });
    assert.strictEqual(r2.status, 400);
  });

  it('POST /api/webhooks rejects SSRF URLs and empty/invalid events', async function () {
    const badUrl = await request.post('/api/webhooks')
      .set('Cookie', adminCookie)
      .send({ name: 'Bad', url: 'http://169.254.169.254/latest/meta-data/', events: ['harvest'] });
    assert.strictEqual(badUrl.status, 400);

    const badEvents = await request.post('/api/webhooks')
      .set('Cookie', adminCookie)
      .send({ name: 'BadEv', url: 'https://example.com/hook', events: [] });
    assert.strictEqual(badEvents.status, 400);
  });

  it('PUT /api/settings/:key rejects unknown setting keys', async function () {
    const res = await request.put('/api/settings/arbitrary_injected_key')
      .set('Cookie', adminCookie)
      .send({ value: 'nope' });
    assert.strictEqual(res.status, 400);
  });

  it('GET /api/admin/backup requires admin and streams SQLite backup', async function () {
    const reg = await request.get('/api/admin/backup').set('Cookie', regCookie);
    assert.strictEqual(reg.status, 403);
    const adm = await request.get('/api/admin/backup').set('Cookie', adminCookie);
    assert.strictEqual(adm.status, 200);
    assert.ok(adm.headers['content-disposition'].includes('cultivue-backup-'));
  });

  it('PUT /api/logs/:id syncs metric_data and CSV export includes dynamic metrics', async function () {
    const g = await request.post('/api/gardens')
      .set('Cookie', adminCookie)
      .send({ name: 'Soil Export Test', garden_type_id: 'soil-raised-bed', plant_types: ['vegetables'] });
    const gid = g.body.id;

    const logRes = await request.post(`/api/gardens/${gid}/logs`)
      .set('Cookie', adminCookie)
      .send({ metric_data: { soil_moisture: 42, ph: 6.4 }, notes: '=CMD()' });
    assert.strictEqual(logRes.status, 201);

    const upd = await request.put(`/api/logs/${logRes.body.id}`)
      .set('Cookie', adminCookie)
      .send({ metric_data: { soil_moisture: 48, ph: 6.6 }, notes: 'Updated' });
    assert.strictEqual(upd.status, 200);

    const csvRes = await request.get(`/api/export/logs/${gid}`).set('Cookie', adminCookie);
    assert.strictEqual(csvRes.status, 200);
    assert.ok(csvRes.text.includes('48'));
    assert.ok(csvRes.text.includes('6.6'));

    await request.delete(`/api/gardens/${gid}`).set('Cookie', adminCookie);
  });

  it('GET /api/dashboard/stats includes standalone tasks and strips ip_address', async function () {
    const today = new Date().toISOString().slice(0, 10);
    const t = await request.post('/api/tasks')
      .set('Cookie', adminCookie)
      .send({ title: 'Standalone Dash Task', due_date: today });
    assert.strictEqual(t.status, 201);

    const stats = await request.get('/api/dashboard/stats').set('Cookie', regCookie);
    assert.strictEqual(stats.status, 200);
    assert.ok(stats.body.upcoming_tasks.some(x => x.id === t.body.id));
    for (const a of stats.body.recent_activity) {
      assert.strictEqual(a.ip_address, undefined);
    }

    await request.delete(`/api/tasks/${t.body.id}`).set('Cookie', adminCookie);
  });
});

// Planting calendar validation (#26)
describe('Planting Calendar API', function () {
  let cookie;

  before(async function () {
    cookie = await getAdminCookie();
  });

  it('GET /api/planting-calendar rejects out-of-range zone', async function () {
    for (const z of ['0', '14', 'abc', '7.5']) {
      const res = await request.get(`/api/planting-calendar?zone=${encodeURIComponent(z)}`).set('Cookie', cookie);
      assert.strictEqual(res.status, 400, `zone=${z} should be rejected`);
    }
  });

  it('GET /api/planting-calendar accepts valid zones', async function () {
    const res = await request.get('/api/planting-calendar?zone=7').set('Cookie', cookie);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.zone, 7);
    assert.strictEqual(res.body.zone_group, 'temperate');
  });

  it('POST /api/planting-calendar preserves days_to_maturity_min = 0', async function () {
    const res = await request.post('/api/planting-calendar')
      .set('Cookie', cookie)
      .send({ name: 'Zero Maturity Test Crop', category: 'herb', zone_group: 'cold', days_to_maturity_min: 0, days_to_maturity_max: 30 });
    assert.strictEqual(res.status, 201);
    const crop = await request.get(`/api/planting-calendar/crop/${encodeURIComponent('Zero Maturity Test Crop')}`).set('Cookie', cookie);
    assert.strictEqual(crop.status, 200);
    assert.strictEqual(crop.body.zones.cold.days_to_maturity_min, 0);
    await request.delete(`/api/planting-calendar/crop/${encodeURIComponent('Zero Maturity Test Crop')}?all=true`).set('Cookie', cookie);
  });

  it('POST /api/planting-calendar rejects duplicate (name, zone_group)', async function () {
    const first = await request.post('/api/planting-calendar')
      .set('Cookie', cookie)
      .send({ name: 'Dup Zone Crop', category: 'vegetable', zone_group: 'warm' });
    assert.strictEqual(first.status, 201);
    const dup = await request.post('/api/planting-calendar')
      .set('Cookie', cookie)
      .send({ name: 'Dup Zone Crop', category: 'vegetable', zone_group: 'warm' });
    assert.strictEqual(dup.status, 409);
    // Same name in a different zone group is fine
    const other = await request.post('/api/planting-calendar')
      .set('Cookie', cookie)
      .send({ name: 'Dup Zone Crop', category: 'vegetable', zone_group: 'cold' });
    assert.strictEqual(other.status, 201);
    await request.delete('/api/planting-calendar/crop/Dup Zone Crop?all=true').set('Cookie', cookie);
  });

  it('PUT /api/planting-calendar/:id rejects rename onto existing crop in same zone', async function () {
    const a = await request.post('/api/planting-calendar')
      .set('Cookie', cookie)
      .send({ name: 'Rename Target A', category: 'flower', zone_group: 'temperate' });
    const b = await request.post('/api/planting-calendar')
      .set('Cookie', cookie)
      .send({ name: 'Rename Target B', category: 'flower', zone_group: 'temperate' });
    assert.strictEqual(a.status, 201);
    assert.strictEqual(b.status, 201);
    const res = await request.put(`/api/planting-calendar/${b.body.crops[0].id}`)
      .set('Cookie', cookie)
      .send({ name: 'Rename Target A', category: 'flower' });
    assert.strictEqual(res.status, 409);
    await request.delete('/api/planting-calendar/crop/Rename Target A?all=true').set('Cookie', cookie);
    await request.delete('/api/planting-calendar/crop/Rename Target B?all=true').set('Cookie', cookie);
  });
});

// Perenual proxy hardening (#25)
describe('Perenual lookup proxy', function () {
  let cookie;
  const origFetch = global.fetch;

  before(async function () {
    cookie = await getAdminCookie();
    await request.put('/api/settings/perenual_api_key').set('Cookie', cookie).send({ value: 'test-perenual-key' });
  });

  after(function () {
    global.fetch = origFetch;
  });

  it('lookup returns 502 without leaking the upstream error body', async function () {
    global.fetch = async () => ({
      ok: false,
      status: 500,
      text: async () => 'UPSTREAM-SECRET-BODY leaked internals here',
    });
    const res = await request.get('/api/planting-calendar/lookup?q=zz-proxy-test-1').set('Cookie', cookie);
    assert.strictEqual(res.status, 502);
    assert.ok(!JSON.stringify(res.body).includes('UPSTREAM-SECRET-BODY'));
    assert.ok(!JSON.stringify(res.body).includes('leaked internals'));
  });

  it('lookup returns 504 on timeout', async function () {
    global.fetch = async () => { const e = new Error('aborted'); e.name = 'AbortError'; throw e; };
    const res = await request.get('/api/planting-calendar/lookup?q=zz-proxy-test-2').set('Cookie', cookie);
    assert.strictEqual(res.status, 504);
  });

  it('lookup returns generic 502 on network failure', async function () {
    global.fetch = async () => { throw new Error('ECONNREFUSED connect fail'); };
    const res = await request.get('/api/planting-calendar/lookup?q=zz-proxy-test-3').set('Cookie', cookie);
    assert.strictEqual(res.status, 502);
    assert.ok(!JSON.stringify(res.body).includes('ECONNREFUSED'));
  });

  it('lookup/:id returns 502 without leaking the upstream error body', async function () {
    global.fetch = async () => ({ ok: false, status: 403, text: async () => 'UPSTREAM-SECRET-DETAIL' });
    const res = await request.get('/api/planting-calendar/lookup/12345').set('Cookie', cookie);
    assert.strictEqual(res.status, 502);
    assert.ok(!JSON.stringify(res.body).includes('UPSTREAM-SECRET-DETAIL'));
  });

  it('lookup returns 400 when the API key is not configured', async function () {
    await request.put('/api/settings/perenual_api_key').set('Cookie', cookie).send({ value: '' });
    const res = await request.get('/api/planting-calendar/lookup?q=zz-proxy-test-4').set('Cookie', cookie);
    assert.strictEqual(res.status, 400);
    assert.match(res.body.error, /not configured/i);
  });
});
