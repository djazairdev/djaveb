import assert from 'node:assert/strict';
import { test } from 'node:test';
import { workspaceName } from './dist/workspace.mjs';

test('loads the compiled workspace fixture', () => {
  assert.equal(workspaceName, 'djaveb');
});
