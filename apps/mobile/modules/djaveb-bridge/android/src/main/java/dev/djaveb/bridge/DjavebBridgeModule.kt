package dev.djaveb.bridge

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class DjavebBridgeModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("DjavebBridge")

    Function("ping") {
      "djaveb-native-bridge-ok"
    }
  }
}
