import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const migration = await readFile(new URL('../migrations/0001_auth_and_synthetic_orders.sql', import.meta.url), 'utf8');
const apiSource = await readFile(new URL('../src/index.ts', import.meta.url), 'utf8');

function database() {
  const db = new DatabaseSync(':memory:');
  db.exec(migration);
  return db;
}

function seedIdentity(db, suffix) {
  const now = Date.now();
  db.prepare('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
    .run(`user-${suffix}`, 'Synthetic User', `${suffix}@example.test`, now, now);
  db.prepare('INSERT INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
    .run(`org-${suffix}`, 'Synthetic Workspace', `workspace-${suffix}`, now);
  db.prepare('INSERT INTO member (id,organization_id,user_id,role,created_at) VALUES (?,?,?,?,?)')
    .run(`member-${suffix}`, `org-${suffix}`, `user-${suffix}`, 'owner', now);
}

test('migration creates auth membership and tenant-scoped synthetic order storage', () => {
  const db = database();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name);
  for (const table of ['user', 'session', 'account', 'verification', 'organization', 'member', 'invitation', 'auth_rate_limit', 'synthetic_order']) {
    assert.ok(tables.includes(table), `missing ${table} table`);
  }
  const columns = db.prepare('PRAGMA table_info(synthetic_order)').all().map((column) => column.name);
  assert.deepEqual(columns, ['id', 'organization_id', 'created_by', 'reference', 'product_name', 'quantity', 'total_minor', 'currency', 'state', 'created_at']);
});

test('database keeps references unique per tenant and enforces synthetic order bounds', () => {
  const db = database();
  seedIdentity(db, 'one');
  seedIdentity(db, 'two');
  const insert = db.prepare(`INSERT INTO synthetic_order
    (id,organization_id,created_by,reference,product_name,quantity,total_minor,currency,state,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`);
  const create = (id, org, user, ref = 'TEST-1', quantity = 1) => insert.run(id, org, user, ref, 'Synthetic product', quantity, 1250, 'DZD', 'NEW', Date.now());

  create('order-one', 'org-one', 'user-one');
  assert.throws(() => create('order-duplicate', 'org-one', 'user-one'), /UNIQUE constraint failed/);
  assert.doesNotThrow(() => create('order-other-tenant', 'org-two', 'user-two'));
  assert.throws(() => create('order-bad-quantity', 'org-one', 'user-one', 'TEST-2', 0), /CHECK constraint failed/);
  assert.doesNotThrow(() => create('order-cross-tenant-user', 'org-one', 'user-two', 'TEST-3'));
  assert.equal(db.prepare('SELECT count(*) AS count FROM synthetic_order WHERE organization_id = ?').get('org-one').count, 2);
  assert.match(apiSource, /createdBy: access\.session\.user\.id/);
});

test('API derives tenant from active session membership and does not accept a tenant ID from order input', () => {
  assert.match(apiSource, /session\.session\.activeOrganizationId/);
  assert.match(apiSource, /eq\(member\.organizationId, organizationId\).*eq\(member\.userId, session\.session\.user\.id\)/s);
  assert.match(apiSource, /where\(eq\(syntheticOrder\.organizationId, access\.membership\.organizationId\)\)/);
  assert.match(apiSource, /\}\)\.strict\(\)/);
  assert.match(apiSource, /c\.req\.header\('origin'\) !== appOrigin/);
  assert.match(apiSource, /EMAIL_DELIVERY_UNAVAILABLE/);
});
