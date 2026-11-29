package dev.djaveb.bridge

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.UUID

class DjavebBridgeModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("DjavebBridge")

    Function("ping") {
      "djaveb-native-bridge-ok"
    }

    AsyncFunction("getAnalyticsInstallationId") {
      analyticsStore().getInstallationId()
    }

    AsyncFunction("createAnalyticsUuid") {
      UUID.randomUUID().toString()
    }

    AsyncFunction("readAnalyticsQueueState") {
      analyticsStore().readQueueState()
    }

    AsyncFunction("appendAnalyticsEvent") { serializedRequest: String ->
      analyticsStore().appendEvent(serializedRequest)
    }

    AsyncFunction("getNativeTelephonyCapabilities") {
      val context = requireNotNull(appContext.reactContext)
      val capabilities = NativeTelephonyCapabilities.inspect(
        PackageManagerTelephonyFeatureSource(context.packageManager),
      )
      capabilities.toBridgeMap()
    }
  }

  private fun analyticsStore() = AnalyticsPreferenceStore(requireNotNull(appContext.reactContext))
}
