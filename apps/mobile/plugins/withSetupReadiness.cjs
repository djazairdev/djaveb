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
  const gatewayPermissions = [
    'android.permission.SEND_SMS',
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING',
  ];
  for (const permission of gatewayPermissions) {
    if (!permissions.some((entry) => entry.$?.['android:name'] === permission)) {
      permissions.push({ $: { 'android:name': permission } });
    }
  }
  manifest['uses-permission'] = permissions;

  const features = manifest['uses-feature'] ?? [];
  const telephonyFeature = features.find((entry) => entry.$?.['android:name'] === 'android.hardware.telephony');
  const telephonyAttributes = {
    'android:name': 'android.hardware.telephony',
    'android:required': 'false',
  };
  if (telephonyFeature) Object.assign(telephonyFeature.$, telephonyAttributes);
  else features.push({ $: telephonyAttributes });
  manifest['uses-feature'] = features;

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

  const services = application.service ?? [];
  const gatewayService = services.find((entry) => entry.$?.['android:name'] === 'dev.djaveb.bridge.ManagedGatewayService');
  const serviceAttributes = {
    'android:name': 'dev.djaveb.bridge.ManagedGatewayService',
    'android:enabled': 'true',
    'android:exported': 'false',
    'android:stopWithTask': 'false',
    'android:foregroundServiceType': 'remoteMessaging',
  };
  if (gatewayService) Object.assign(gatewayService.$, serviceAttributes);
  else services.push({ $: serviceAttributes });
  application.service = services;

  const receivers = application.receiver ?? [];
  const smsReceiver = receivers.find((entry) => entry.$?.['android:name'] === 'dev.djaveb.bridge.GatewaySmsSentReceiver');
  const receiverAttributes = {
    'android:name': 'dev.djaveb.bridge.GatewaySmsSentReceiver',
    'android:enabled': 'true',
    'android:exported': 'false',
  };
  if (smsReceiver) Object.assign(smsReceiver.$, receiverAttributes);
  else receivers.push({ $: receiverAttributes });
  application.receiver = receivers;

  return modConfig;
}));

module.exports = withSetupReadiness;
