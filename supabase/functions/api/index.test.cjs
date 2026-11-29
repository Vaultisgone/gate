// Local, in-memory tests: no network, Supabase credentials, or database writes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const vm = require('node:vm');

function fixture() {
  const state = {
    user: { id: 'owner', email: 'Member@example.com', email_confirmed_at: 'confirmed' },
    rows: {
      api_keys: [{ id: 'key-id', owner: 'owner', app_id: 'app', name: 'key', prefix: 'gt', rate_limit_per_min: 120 }],
      allowed_emails: [{ email: 'member@example.com' }],
      apps: [{ id: 'app', owner: 'owner', name: 'Example' }],
      licenses: [{ id: 'lic', owner: 'owner', app_id: 'app', key: 'license', email: 'x@example.com', plan: 'standard', status: 'active', max_activations: 1, expires_at: null }],
      license_activations: [], blocks: [], events: [],
    },
    rate: { data: [{ allowed: true, used: 1, reset_at: '2026-01-01T00:01:00Z' }], error: null },
    failures: {}, calls: [],
  };
  function client() {
    return {
      auth: { admin: { getUserById: async () => state.failures.user ? { data: {}, error: {} } : { data: { user: state.user }, error: null } },
        getUser: async () => ({ data: { user: { id: 'session-user', email: 's@example.com' } }, error: null }) },
      rpc: async (name, args) => {
        state.calls.push({ rpc: name, args });
        if (name === 'bump_rate') return state.rate;
        if (name !== 'activate_license_atomic') throw new Error(`unexpected RPC: ${name}`);
        const override = state.onRpc?.(args);
        if (override) return override;
        // Behavioral mock only: real row locking must be tested in Postgres.
        const lic = state.rows.licenses.find(row => row.id === args.p_license_id && row.owner === args.p_owner);
        if (!lic) return { data: { result: 'license_not_found' }, error: null };
        if (lic.status !== 'active') return { data: { result: 'license_revoked' }, error: null };
        if (lic.expires_at && new Date(lic.expires_at) < new Date()) return { data: { result: 'license_expired' }, error: null };
        if (!Number.isInteger(lic.max_activations) || lic.max_activations < 0) return { data: null, error: {} };
        const rows = state.rows.license_activations.filter(row => row.license_id === lic.id);
        const existing = rows.filter(row => row.hwid === args.p_hwid);
        if (existing.length > 1) return { data: null, error: {} };
        const common = { max_activations: lic.max_activations, expires_at: lic.expires_at };
        if (existing.length) return { data: { result: 'refreshed', created_at: existing[0].created_at, ...common }, error: null };
        if (rows.length >= lic.max_activations) return { data: { result: 'activation_limit_reached', activations: rows.length, max_activations: lic.max_activations }, error: null };
        state.rows.license_activations.push({ id: `activation-${rows.length}`, license_id: lic.id, hwid: args.p_hwid, created_at: 'created' });
        return { data: { result: 'created', created_at: 'created', ...common }, error: null };
      },
      from(table) {
        const query = { table, op: 'select', filters: [], single: false, head: false };
        const builder = {
          select(_columns, options) { if (options?.head) query.head = true; return this; },
          eq(field, value) { query.filters.push([field, value]); return this; },
          ilike(field, value) { query.filters.push([field, value.replace(/\\([\\%_])/g, '$1'), true]); return this; },
          limit() { return this; },
          maybeSingle() { query.single = true; return this; },
          single() { query.single = true; return this; },
          update() { query.op = 'update'; return this; },
          insert() { query.op = 'insert'; return this; },
          delete() { query.op = 'delete'; return this; },
          then(resolve, reject) {
            state.calls.push({ ...query, filters: [...query.filters] });
            const override = state.onQuery?.(query);
            if (override) return Promise.resolve(override).then(resolve, reject);
            if (state.failures[`${table}:${query.op}`] || state.failures[table]) return Promise.resolve({ data: null, error: { message: 'failure' }, count: null }).then(resolve, reject);
            const rows = (state.rows[table] || []).filter(row => query.filters.every(([field, value, ci]) => field === 'hash' || (ci ? row[field].toLowerCase() === value.toLowerCase() : row[field] === value)));
            const data = query.op === 'insert' ? { created_at: 'created' } : query.single ? rows[0] || null : rows;
            return Promise.resolve({ data, count: rows.length, error: null }).then(resolve, reject);
          },
        };
        return builder;
      },
    };
  }
  let handler;
  const source = readFileSync(`${__dirname}/index.ts`, 'utf8').replace(/^import .*;\s*$/m, '');
  const js = stripTypeScriptTypes(source, { mode: 'strip' });
  vm.runInNewContext(js, { createClient: client, Deno: { env: { get: () => 'local' }, serve: fn => { handler = fn; } }, Response, Request, URL, crypto, TextEncoder, console });
  async function request(path, body = { key: 'license', hwid: 'device' }, headers = {}) {
    const response = await handler(new Request(`http://localhost/api${path}`, { method: 'POST', headers: { 'x-api-key': 'gt_live_test', 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }));
    return { status: response.status, body: await response.json() };
  }
  return { state, request };
}

test('owner must remain confirmed, invited, and linked to their own app', async () => {
  for (const change of [
    s => { s.user.email_confirmed_at = null; },
    s => { s.rows.allowed_emails = []; },
    s => { s.rows.apps[0].owner = 'other'; },
    s => { s.rows.apps = []; },
  ]) {
    const { state, request } = fixture(); change(state);
    assert.equal((await request('/license/validate')).status, 401);
    assert.equal(state.calls.some(c => c.table === 'licenses'), false);
  }
});

test('owner lookup and allowlist errors fail closed', async () => {
  for (const failure of ['user', 'allowed_emails', 'apps']) {
    const { state, request } = fixture(); state.failures[failure] = true;
    assert.equal((await request('/license/validate')).status, 503);
  }
});

test('rate failures and malformed results do not permit a request', async () => {
  for (const rate of [{ data: null, error: {} }, { data: [], error: null }, { data: [{ allowed: null }], error: null }]) {
    const { state, request } = fixture(); state.rate = rate;
    assert.equal((await request('/license/validate')).status, 503);
    assert.equal(state.calls.some(c => c.table === 'licenses'), false);
  }
  const { state, request } = fixture(); state.rate.data[0].allowed = false;
  assert.equal((await request('/license/validate')).status, 429);
});

test('every license route rejects another owner’s license', async () => {
  for (const path of ['/license/activate', '/license/validate', '/license/deactivate']) {
    const { state, request } = fixture(); state.rows.licenses[0].owner = 'other';
    assert.equal((await request(path)).body.error, 'license_not_found');
    const lookup = state.calls.find(c => c.table === 'licenses');
    assert.ok(lookup.filters.some(([k, v]) => k === 'owner' && v === 'owner'));
    assert.equal(state.calls.some(c => c.table === 'license_activations'), false);
  }
});

test('license routes are scoped to the API key application', async () => {
  for (const path of ['/license/activate', '/license/validate', '/license/deactivate', '/license/reset']) {
    const { state, request } = fixture();
    state.rows.licenses[0].app_id = 'another-app';
    assert.equal((await request(path)).status, 404);
    assert.equal(state.rows.license_activations.length, 0);
    assert.equal(state.calls.some(c => c.table === 'license_activations' && c.op !== 'select'), false);
  }
});

test('block lookups fail closed and blocks remain effective', async () => {
  for (const path of ['/session/validate', '/license/activate', '/license/validate']) {
    const body = path.startsWith('/session') ? { access_token: 'token', hwid: 'device' } : undefined;
    const { state, request } = fixture(); state.failures.blocks = true;
    assert.equal((await request(path, body)).status, 503);
    delete state.failures.blocks;
    state.rows.blocks.push({ app_id: 'app', hwid: 'device', reason: 'blocked' });
    assert.equal((await request(path, body)).status, 403);
  }
});

test('ip blocks apply to session, activation and validation', async () => {
  for (const [path, body] of [
    ['/session/validate', { access_token: 'token', hwid: 'device' }],
    ['/license/activate', undefined],
    ['/license/validate', undefined],
  ]) {
    const { state, request } = fixture();
    state.rows.blocks.push({ app_id: 'app', ip: '203.0.113.9', reason: 'ip ban' });
    const response = await request(path, body, { 'x-forwarded-for': '203.0.113.9' });
    assert.equal(response.status, 403);
    assert.equal(response.body.error, 'ip_blocked');
  }
});

test('activation RPC errors fail closed; valid license requests preserve responses', async () => {
  const first = fixture();
  first.state.onRpc = () => ({ data: null, error: {} });
  assert.equal((await first.request('/license/activate')).status, 503);
  assert.equal(first.state.calls.some(c => c.table === 'license_activations' && c.op === 'insert'), false);
  const { state, request } = fixture();
  const created = await request('/license/activate');
  assert.equal(created.status, 200);
  assert.deepEqual(created.body.activation, { hwid: 'device', created_at: 'created' });
  assert.equal((await request('/license/activate')).body.activation.refreshed, true);
  assert.equal((await request('/license/validate')).status, 200);
  assert.equal((await request('/license/deactivate')).body.removed, 1);
  assert.ok(state.calls.filter(c => c.table === 'licenses').every(c => c.filters.some(([k, v]) => k === 'owner' && v === 'owner')));
});

test('activation RPC receives owner and license and handles competing devices', async () => {
  const { state, request } = fixture();
  const results = await Promise.all(['device-a', 'device-b'].map(hwid => request('/license/activate', { key: 'license', hwid })));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal(results.find(r => r.status === 409).body.activations, 1);
  assert.equal(state.rows.license_activations.length, 1);
  const calls = state.calls.filter(c => c.rpc === 'activate_license_atomic');
  assert.equal(calls.length, 2);
  assert.ok(calls.every(c => c.args.p_license_id === 'lic' && c.args.p_owner === 'owner'));
  assert.equal(state.calls.some(c => c.table === 'license_activations'), false);
});

test('same-device requests refresh even at the activation limit', async () => {
  const { state, request } = fixture();
  const results = await Promise.all([request('/license/activate'), request('/license/activate')]);
  assert.deepEqual(results.map(r => r.status), [200, 200]);
  assert.equal(results.filter(r => r.body.activation.refreshed).length, 1);
  assert.equal(state.rows.license_activations.length, 1);
});

test('duplicate existing device rows fail closed in the RPC contract', async () => {
  const { state, request } = fixture();
  state.rows.license_activations.push(
    { id: 'one', license_id: 'lic', hwid: 'device', created_at: 'created' },
    { id: 'two', license_id: 'lic', hwid: 'device', created_at: 'created' },
  );
  assert.equal((await request('/license/activate')).status, 503);
  assert.equal(state.rows.license_activations.length, 2);
});

test('RPC rechecks changed license state after the initial lookup', async () => {
  for (const [change, result, status] of [
    [lic => { lic.owner = 'other'; }, 'license_not_found', 404],
    [lic => { lic.status = 'revoked'; }, 'license_revoked', 403],
    [lic => { lic.expires_at = '2000-01-01T00:00:00Z'; }, 'license_expired', 410],
  ]) {
    const { state, request } = fixture();
    state.onRpc = () => { change(state.rows.licenses[0]); };
    const response = await request('/license/activate');
    assert.equal(response.status, status);
    assert.equal(response.body.error, result);
    assert.equal(state.rows.license_activations.length, 0);
  }
  const { state, request } = fixture();
  state.onRpc = () => { state.rows.licenses[0].max_activations = 0; };
  const result = await request('/license/activate');
  assert.equal(result.status, 409);
  assert.equal(result.body.max_activations, 0);
  assert.equal(state.rows.license_activations.length, 0);
});

test('malformed or unexpected RPC results fail closed', async () => {
  for (const data of [null, [], {}, { result: 'unknown' },
    { result: 'created', created_at: 'created', max_activations: 1 },
    { result: 'refreshed', created_at: null, max_activations: 1, expires_at: null },
    { result: 'activation_limit_reached', activations: 0, max_activations: 1 }]) {
    const { state, request } = fixture();
    state.onRpc = () => ({ data, error: null });
    assert.equal((await request('/license/activate')).status, 503);
  }
});

test('license reset clears one device or all devices and stays owner-scoped', async () => {
  const { state, request } = fixture();
  state.rows.license_activations.push(
    { id: 'one', license_id: 'lic', hwid: 'device', created_at: 'created' },
    { id: 'two', license_id: 'lic', hwid: 'other', created_at: 'created' },
  );

  const one = await request('/license/reset', { key: 'license', hwid: 'device' });
  assert.equal(one.status, 200);
  assert.equal(one.body.removed, 1);
  assert.equal(one.body.scope, 'device');
  assert.equal(one.body.hwid, 'device');

  const all = await request('/license/reset', { key: 'license' });
  assert.equal(all.status, 200);
  assert.equal(all.body.removed, 2);
  assert.equal(all.body.scope, 'all');

  assert.equal((await request('/license/reset', { key: 'license', hwid: '' })).status, 400);
  assert.equal((await request('/license/reset', {})).status, 400);

  const other = fixture();
  other.state.rows.licenses[0].owner = 'other';
  assert.equal((await other.request('/license/reset', { key: 'license' })).status, 404);
  assert.equal(other.state.calls.some(c => c.table === 'license_activations' && c.op === 'delete'), false);
});
