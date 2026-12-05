package dev.djaveb.bridge

import android.content.Context
import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import expo.modules.interfaces.permissions.Permissions
import expo.modules.interfaces.permissions.PermissionsResponseListener
import expo.modules.kotlin.Promise

internal object ManagedGatewayBridge {
  fun status(context: Context): Map<String, Any> {
    val store = GatewayCredentialStore(context)
    return GatewayReadiness.inspect(context).toBridgeMap(
      hasCredential = store.read() != null,
      isRunning = ManagedGatewayService.isRunning,
      isConnected = ManagedGatewayService.isConnected,
      canEncrypt = store.canEncrypt(),
    )
  }

  fun configure(
    context: Context,
    deviceId: String,
    deviceToken: String,
    apiBaseUrl: String,
    displayName: String,
    notificationTitle: String,
    notificationText: String,
    connectedNotificationText: String,
    reconnectingNotificationText: String,
    stopActionLabel: String,
  ): Boolean = GatewayCredentialStore(context).save(
    GatewayConfiguration(
      deviceId = deviceId,
      deviceToken = deviceToken,
      apiBaseUrl = apiBaseUrl,
      displayName = displayName,
      notificationTitle = notificationTitle,
      notificationText = notificationText,
      connectedNotificationText = connectedNotificationText,
      reconnectingNotificationText = reconnectingNotificationText,
      stopActionLabel = stopActionLabel,
    ),
  )

  fun start(context: Context): Boolean {
    if (!GatewayCredentialStore(context).hasConfiguration() || !GatewayReadiness.inspect(context).canRunForegroundService) return false
    ManagedGatewayService.start(context)
    return true
  }

  fun stop(context: Context) {
    ManagedGatewayService.stop(context)
  }

  fun forget(context: Context, onComplete: (Boolean) -> Unit) {
    ManagedGatewayService.stopAndForget(context) {
      onComplete(GatewayCredentialStore(context).clear())
    }
  }

  fun reconcileCallQuarantine(onComplete: (Boolean) -> Unit) {
    ManagedGatewayService.reconcileCallQuarantine(onComplete)
  }

  fun deviceInfo(context: Context): Map<String, String> {
    val readiness = GatewayReadiness.inspect(context)
    return mapOf("model" to readiness.model, "osBuild" to readiness.osBuild)
  }

  fun requestPermissions(context: Context, permissionService: Permissions?, promise: Promise, onResolved: () -> Unit) {
    val permissions = buildList {
      if (context.checkSelfPermission(Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) {
        add(Manifest.permission.READ_PHONE_STATE)
      }
      if (context.checkSelfPermission(Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED) {
        add(Manifest.permission.SEND_SMS)
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
        context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
        add(Manifest.permission.POST_NOTIFICATIONS)
      }
    }
    try {
      if (permissions.isEmpty()) {
        promise.resolve(GatewayReadiness.inspect(context).canRunForegroundService)
      } else if (permissionService == null) {
        promise.reject("PERMISSION_SERVICE_UNAVAILABLE", "Android permission requests are unavailable.", null)
      } else {
        permissionService.askForPermissions(PermissionsResponseListener {
          promise.resolve(GatewayReadiness.inspect(context).canRunForegroundService)
          onResolved()
        }, *permissions.toTypedArray())
      }
    } catch (exception: Exception) {
      promise.reject("GATEWAY_PERMISSION_REQUEST_FAILED", exception.localizedMessage, exception)
    }
  }
}
