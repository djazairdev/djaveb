import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUuidFactory, UuidSchema } from '../src/ids.ts';

test('UUID factory validates values from an asynchronous platform source', async () => {
  let sourceCalls = 0;
  const createUuid = createUuidFactory(async () => {
    sourceCalls += 1;
    return '123e4567-e89b-12d3-a456-426614174000';
  });

  assert.equal(await createUuid(), UuidSchema.parse('123e4567-e89b-12d3-a456-426614174000'));
  assert.equal(sourceCalls, 1);
});

test('UUID factory rejects invalid values from a platform source', async () => {
  const createUuid = createUuidFactory(async () => 'not-a-uuid');

  await assert.rejects(createUuid());
});
