const fs = require('node:fs/promises');
const path = require('node:path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const addPermission = (manifest, name) => {
  const permissions = manifest['uses-permission'] ?? [];
  if (!permissions.some((permission) => permission.$?.['android:name'] === name)) {
    permissions.push({ $: { 'android:name': name } });
  }
  manifest['uses-permission'] = permissions;
};

const getDialerIntentFilters = () => [
  {
    action: [{ $: { 'android:name': 'android.intent.action.DIAL' } }],
    category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
  },
  {
    action: [{ $: { 'android:name': 'android.intent.action.DIAL' } }],
    category: [
      { $: { 'android:name': 'android.intent.category.DEFAULT' } },
      { $: { 'android:name': 'android.intent.category.BROWSABLE' } },
    ],
    data: [{ $: { 'android:scheme': 'tel' } }],
  },
];

const escapeXml = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const writeNativeCallCatalog = async (modConfig) => {
  const projectRoot = modConfig.modRequest.projectRoot;
  const catalogPath = path.join(projectRoot, '..', '..', 'libs/i18n/src/call-control-native-catalog.json');
  const catalog = JSON.parse(await fs.readFile(catalogPath, 'utf8'));
  const resourceRoot = path.join(projectRoot, 'modules/djaveb-bridge/android/src/main/res');
  for (const [locale, values] of Object.entries(catalog)) {
    const folder = locale === 'en' ? 'values' : `values-${locale}`;
    const resourcePath = path.join(resourceRoot, folder, 'call_control.xml');
    const entries = Object.entries(values)
      .map(([name, value]) => `  <string name="${name}">${escapeXml(value)}</string>`)
      .join('\n');
    await fs.mkdir(path.dirname(resourcePath), { recursive: true });
    await fs.writeFile(resourcePath, `<resources>\n${entries}\n</resources>\n`);
  }
  return modConfig;
};

const withCallControl = (config) => withDangerousMod(withAndroidManifest(config, (modConfig) => {
  const manifest = modConfig.modResults.manifest;
  ['android.permission.CALL_PHONE', 'android.permission.WAKE_LOCK', 'android.permission.USE_FULL_SCREEN_INTENT'].forEach((name) => addPermission(manifest, name));
  const application = manifest.application?.[0];
  if (!application) throw new Error('Android application manifest element is missing.');
  const activities = application.activity ?? [];
  const roleConsent = activities.find((entry) => entry.$?.['android:name'] === 'dev.djaveb.bridge.DjavebRoleConsentActivity');
  const roleConsentEntry = {
    $: {
      'android:name': 'dev.djaveb.bridge.DjavebRoleConsentActivity',
      'android:exported': 'false',
      'android:excludeFromRecents': 'true',
      'android:theme': '@android:style/Theme.Material.NoActionBar',
    },
  };
  if (roleConsent) Object.assign(roleConsent.$, roleConsentEntry.$);
  else activities.push(roleConsentEntry);
  const dialer = activities.find((entry) => entry.$?.['android:name'] === 'dev.djaveb.bridge.DjavebDialerActivity');
  const dialerEntry = {
    $: {
      'android:name': 'dev.djaveb.bridge.DjavebDialerActivity',
      'android:exported': 'true',
      'android:launchMode': 'singleTop',
      'android:label': '@string/app_name',
      'android:theme': '@android:style/Theme.Material.NoActionBar',
    },
    'intent-filter': getDialerIntentFilters(),
  };
  if (dialer) Object.assign(dialer, dialerEntry);
  else activities.push(dialerEntry);
  const callActivity = activities.find((entry) => entry.$?.['android:name'] === 'dev.djaveb.bridge.DjavebCallActivity');
  const callActivityEntry = {
    $: {
      'android:name': 'dev.djaveb.bridge.DjavebCallActivity',
      'android:exported': 'false',
      'android:excludeFromRecents': 'true',
      'android:showWhenLocked': 'true',
      'android:turnScreenOn': 'true',
      'android:theme': '@android:style/Theme.Material.NoActionBar',
    },
  };
  if (callActivity) Object.assign(callActivity.$, callActivityEntry.$);
  else activities.push(callActivityEntry);
  application.activity = activities;
  const services = application.service ?? [];
  const inCallService = services.find((entry) => entry.$?.['android:name'] === 'dev.djaveb.bridge.DjavebInCallService');
  const inCallServiceEntry = {
    $: {
      'android:name': 'dev.djaveb.bridge.DjavebInCallService',
      'android:enabled': 'true',
      'android:exported': 'true',
      'android:permission': 'android.permission.BIND_INCALL_SERVICE',
    },
    'intent-filter': [{ action: [{ $: { 'android:name': 'android.telecom.InCallService' } }] }],
    'meta-data': [
      { $: { 'android:name': 'android.telecom.IN_CALL_SERVICE_UI', 'android:value': 'true' } },
      { $: { 'android:name': 'android.telecom.IN_CALL_SERVICE_RINGING', 'android:value': 'false' } },
    ],
  };
  if (inCallService) Object.assign(inCallService, inCallServiceEntry);
  else services.push(inCallServiceEntry);
  application.service = services;
  const receivers = application.receiver ?? [];
  const actionReceiver = receivers.find((entry) => entry.$?.['android:name'] === 'dev.djaveb.bridge.CallActionReceiver');
  const actionReceiverEntry = {
    $: {
      'android:name': 'dev.djaveb.bridge.CallActionReceiver',
      'android:enabled': 'true',
      'android:exported': 'false',
    },
  };
  if (actionReceiver) Object.assign(actionReceiver.$, actionReceiverEntry.$);
  else receivers.push(actionReceiverEntry);
  application.receiver = receivers;
  return modConfig;
}), ['android', writeNativeCallCatalog]);

module.exports = withCallControl;
module.exports.getDialerIntentFilters = getDialerIntentFilters;
