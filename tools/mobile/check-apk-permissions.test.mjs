import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { findUnexpectedPermissions } from './check-apk-permissions.mjs';

const allowlist = JSON.parse(readFileSync(new URL('../../apps/mobile/android-permissions-allowlist.json', import.meta.url), 'utf8'));

test('APK permission policy allows the development-client baseline only', () => {
  const allowedOutput = `${allowlist.permissions.join('\n')}\npackage: ${allowlist.appId}\n`;
  assert.deepEqual(findUnexpectedPermissions(allowedOutput, allowlist.permissions), []);
  assert.deepEqual(
    findUnexpectedPermissions("uses-permission: name='android.permission.CALL_PHONE'\n", allowlist.permissions),
    ["uses-permission: name='android.permission.CALL_PHONE'"],
  );
  assert.deepEqual(
    findUnexpectedPermissions("uses-permission: name='android.permission.RECORD_AUDIO'\n", allowlist.permissions),
    ["uses-permission: name='android.permission.RECORD_AUDIO'"],
  );
});
