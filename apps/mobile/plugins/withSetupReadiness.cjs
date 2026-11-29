const { withAndroidManifest } = require('expo/config-plugins');

const withSetupReadiness = (config) => withAndroidManifest(config, (modConfig) => {
  const manifest = modConfig.modResults.manifest;
  const queries = manifest.queries ?? [];
  const shizukuQuery = queries.find((query) => query.package?.some((entry) => entry.$?.['android:name'] === 'moe.shizuku.privileged.api'));
  if (!shizukuQuery) queries.push({ package: [{ $: { 'android:name': 'moe.shizuku.privileged.api' } }] });
  manifest.queries = queries;

  const permissions = manifest['uses-permission'] ?? [];
  if (!permissions.some((entry) => entry.$?.['android:name'] === 'android.permission.READ_PHONE_STATE')) {
    permissions.push({ $: { 'android:name': 'android.permission.READ_PHONE_STATE' } });
  }
  manifest['uses-permission'] = permissions;

  const application = manifest.application?.[0];
  if (!application) throw new Error('Android application manifest element is missing.');
  const providers = application.provider ?? [];
  const provider = providers.find((entry) => entry.$?.['android:name'] === 'rikka.shizuku.ShizukuProvider');
  const attributes = {
    'android:name': 'rikka.shizuku.ShizukuProvider',
    'android:authorities': '${applicationId}.shizuku',
    'android:enabled': 'true',
    'android:exported': 'true',
    'android:multiprocess': 'false',
    'android:permission': 'android.permission.INTERACT_ACROSS_USERS_FULL',
  };
  if (provider) Object.assign(provider.$, attributes);
  else providers.push({ $: attributes });
  application.provider = providers;

  return modConfig;
});

module.exports = withSetupReadiness;
