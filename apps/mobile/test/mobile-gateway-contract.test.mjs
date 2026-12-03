import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const appRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(resolve(appRoot, path), 'utf8');

test('gateway stores credentials with Android Keystore and atomically claims each job before SMS submission', () => {
  const credentialStore = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/GatewayCredentialStore.kt');
  const ledger = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/GatewayJobLedger.kt');
  const dispatcher = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/GatewaySmsDispatcher.kt');

  assert.match(credentialStore, /AndroidKeyStore/);
  assert.match(credentialStore, /AES\/GCM\/NoPadding/);
  assert.match(credentialStore, /setRandomizedEncryptionRequired\(true\)/);
  assert.match(ledger, /job_id TEXT PRIMARY KEY NOT NULL/);
  assert.match(ledger, /insertWithOnConflict[\s\S]*?SQLiteDatabase\.CONFLICT_IGNORE/);
  assert.ok(dispatcher.indexOf('ledger.claim(jobId') < dispatcher.indexOf('ledger.markSubmitted(jobId)'));
  assert.ok(dispatcher.indexOf('ledger.markSubmitted(jobId)') < dispatcher.indexOf('sendTextMessage('));
  assert.match(dispatcher, /getSmsManagerForSubscriptionId|createForSubscriptionId/);
  assert.doesNotMatch(dispatcher, /Shizuku|UserService/);
});

test('gateway protocol reports valid readiness and preserves receipts when SMS readiness is lost', () => {
  const readiness = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/GatewayReadiness.kt');
  const service = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/ManagedGatewayService.kt');
  const policy = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/GatewaySmsPolicy.kt');

  assert.match(readiness, /CANONICAL_CARRIER_LABEL = "Djezzy"/);
  assert.match(readiness, /slotIndex = activeSlotZero\?\.simSlotIndex \?: 0/);
  assert.match(readiness, /UNKNOWN_CARRIER_LABEL = "unknown"/);
  assert.match(service, /"sms_readiness"/);
  assert.match(service, /"heartbeat"/);
  assert.match(service, /"sms_receipt"/);
  assert.doesNotMatch(service, /if \(!readiness\.canStart\)\s*\{\s*stopGateway/);
  assert.match(policy, /callbackReceipt\(resultCode: Int, resultOk: Int\).*resultCode == resultOk\) "sent" else "failed"/);
  assert.match(policy, /recoveredReceipt[\s\S]*?"ambiguous"/);
});

test('gateway declares a visible Android 14 remote messaging service and discloses SMS history', () => {
  const plugin = read('plugins/withSetupReadiness.cjs');
  const foregroundService = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/GatewayForegroundNotification.kt');
  const locale = read('../../libs/i18n/src/mobile-gateway-catalog.ts');
  const appConfig = JSON.parse(read('app.json')).expo;
  const permissionAllowlist = JSON.parse(read('android-permissions-allowlist.json')).permissions;

  assert.match(plugin, /FOREGROUND_SERVICE_REMOTE_MESSAGING/);
  assert.match(plugin, /android:foregroundServiceType': 'remoteMessaging'/);
  assert.match(foregroundService, /Build\.VERSION\.SDK_INT >= Build\.VERSION_CODES\.UPSIDE_DOWN_CAKE/);
  assert.match(foregroundService, /addAction/);
  assert.deepEqual(appConfig.android.permissions, [
    'android.permission.READ_PHONE_STATE',
    'android.permission.SEND_SMS',
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING',
  ]);
  for (const permission of ['SEND_SMS', 'POST_NOTIFICATIONS', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_REMOTE_MESSAGING']) {
    assert.ok(permissionAllowlist.includes("uses-permission: name='android.permission." + permission + "'"));
  }
  assert.match(locale, /Android saves sent messages in SMS history/);
  assert.match(locale, /يحفظ Android الرسائل المرسلة في سجل الرسائل/);
  assert.match(locale, /Android conserve les SMS envoyés dans l’historique/);
});
