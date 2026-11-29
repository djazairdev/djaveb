import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createLatestRequestGuard, withDeadline } from '../src/features/setup/request-guards.ts';

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
};

test('only the latest request can publish evidence when an older request completes last', async () => {
  const guard = createLatestRequestGuard();
  const older = deferred();
  const newer = deferred();
  const observed = [];
  const run = (request) => guard.run(() => request.promise, (value) => observed.push(value), (error) => observed.push(error));

  const olderRun = run(older);
  const newerRun = run(newer);
  newer.resolve('new evidence');
  await newerRun;
  older.resolve('stale evidence');
  await olderRun;

  assert.deepEqual(observed, ['new evidence']);
});

test('request guards are independent for separate evidence sources', async () => {
  const apiGuard = createLatestRequestGuard();
  const nativeGuard = createLatestRequestGuard();
  const apiRequest = deferred();
  const nativeRequest = deferred();
  const observed = [];
  const apiRun = apiGuard.run(() => apiRequest.promise, (value) => observed.push(value), () => undefined);
  const nativeRun = nativeGuard.run(() => nativeRequest.promise, (value) => observed.push(value), () => undefined);

  nativeRequest.resolve('native');
  apiRequest.resolve('api');
  await Promise.all([apiRun, nativeRun]);

  assert.deepEqual(observed, ['native', 'api']);
});

test('a late SIM selection response cannot replace readiness from a newer refresh', async () => {
  const nativeGuard = createLatestRequestGuard();
  const selectionRequest = deferred();
  const refreshRequest = deferred();
  const observed = [];
  const selectionRun = nativeGuard.run(() => selectionRequest.promise, (value) => observed.push(value), () => observed.push('selection-error'));
  const refreshRun = nativeGuard.run(() => refreshRequest.promise, (value) => observed.push(value), () => observed.push('refresh-error'));

  refreshRequest.resolve({ selectedSimSlot: 1 });
  assert.equal(await refreshRun, true);
  selectionRequest.resolve({ selectedSimSlot: 0 });
  assert.equal(await selectionRun, false);

  assert.deepEqual(observed, [{ selectedSimSlot: 1 }]);
});

test('deadline helper rejects timed-out checks and clears completed timers', async () => {
  await assert.rejects(withDeadline(new Promise(() => undefined), 1), /setup_check_timeout/);
  assert.equal(await withDeadline(Promise.resolve('current'), 100), 'current');
});
