package dev.djaveb.bridge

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
  }

  private fun analyticsStore() = AnalyticsPreferenceStore(requireNotNull(appContext.reactContext))
}
