const { withAndroidManifest, withMainApplication } = require('expo/config-plugins');

const withDisableAutomaticSuiInitialization = (config) => withMainApplication(config, (modConfig) => {
  const { language } = modConfig.modResults;
  let { contents } = modConfig.modResults;
  if (language !== 'kt') throw new Error('Shizuku Sui initialization guard requires a Kotlin MainApplication.');
  if (contents.includes('ShizukuProvider.disableAutomaticSuiInitialization()')) return modConfig;
  const imports = 'import android.app.Application';
  const application = 'class MainApplication : Application(), ReactApplication {';
  if (!contents.includes(imports) || !contents.includes(application)) throw new Error('MainApplication source could not be patched for Shizuku initialization.');
  contents = contents.replace(imports, `${imports}\nimport android.content.Context\nimport rikka.shizuku.ShizukuProvider`);
  contents = contents.replace(application, `${application}\n\n  override fun attachBaseContext(base: Context) {\n    ShizukuProvider.disableAutomaticSuiInitialization()\n    super.attachBaseContext(base)\n  }`);
  modConfig.modResults.contents = contents;
  return modConfig;
});

const withSetupReadiness = (config) => withDisableAutomaticSuiInitialization(withAndroidManifest(config, (modConfig) => {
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
}));

module.exports = withSetupReadiness;
