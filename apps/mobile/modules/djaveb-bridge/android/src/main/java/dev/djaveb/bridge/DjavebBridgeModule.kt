package dev.djaveb.bridge

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import org.json.JSONObject
import expo.modules.interfaces.permissions.PermissionsStatus
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import rikka.shizuku.Shizuku
import java.util.UUID

class DjavebBridgeModule : Module() {
  private var pendingShizukuPermission: Promise? = null
  private var pendingIdentityProbe: Promise? = null
  private var identityProbe: ShizukuUserServiceProbe? = null

  private val shizukuBinderReceivedListener = Shizuku.OnBinderReceivedListener {
    sendEvent("onSetupEvidenceInvalidated")
  }

  private val shizukuBinderDeadListener = Shizuku.OnBinderDeadListener {
    identityProbe?.onShizukuBinderDied()
    pendingShizukuPermission?.reject("SHIZUKU_SERVICE_DIED", "Shizuku stopped before permission was resolved.", null)
    pendingShizukuPermission = null
    sendEvent("onSetupEvidenceInvalidated")
  }

  private val shizukuPermissionResultListener = Shizuku.OnRequestPermissionResultListener { requestCode, result ->
    if (requestCode == SHIZUKU_PERMISSION_REQUEST_CODE) {
      val pending = pendingShizukuPermission
      pendingShizukuPermission = null
      pending?.resolve(result == PackageManager.PERMISSION_GRANTED)
      sendEvent("onSetupEvidenceInvalidated")
    }
  }

  override fun definition() = ModuleDefinition {
    Name("DjavebBridge")
    Events("onSetupEvidenceInvalidated")

    OnCreate {
      Shizuku.addBinderReceivedListener(shizukuBinderReceivedListener)
      Shizuku.addBinderDeadListener(shizukuBinderDeadListener)
      Shizuku.addRequestPermissionResultListener(shizukuPermissionResultListener)
    }

    OnDestroy {
      Shizuku.removeBinderReceivedListener(shizukuBinderReceivedListener)
      Shizuku.removeBinderDeadListener(shizukuBinderDeadListener)
      Shizuku.removeRequestPermissionResultListener(shizukuPermissionResultListener)
      pendingShizukuPermission?.reject("BRIDGE_DESTROYED", "The native bridge was closed before permission was resolved.", null)
      pendingShizukuPermission = null
      identityProbe?.dispose()
      identityProbe = null
      pendingIdentityProbe?.reject("BRIDGE_DESTROYED", "The bridge was closed while checking Shizuku identity.", null)
      pendingIdentityProbe = null
    }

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

    AsyncFunction("getSetupReadiness") {
      val context = requireNotNull(appContext.reactContext)
      readinessSnapshot(context).toBridgeMap()
    }

    AsyncFunction("getCallControlReadiness") {
      CallControlReadiness.inspect(requireNotNull(appContext.reactContext)).toBridgeMap()
    }

    AsyncFunction("openCallControlConsent") {
      val context = requireNotNull(appContext.reactContext)
      context.startActivity(
        android.content.Intent(context, DjavebRoleConsentActivity::class.java)
          .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK),
      )
    }

    AsyncFunction("openCallControlDebugTest") {
      if (!BuildConfig.DEBUG) throw IllegalStateException("The one-shot call test is available only in debug builds.")
      val context = requireNotNull(appContext.reactContext)
      context.startActivity(
        android.content.Intent()
          .setClassName(context.packageName, DEBUG_CALL_TEST_ACTIVITY)
          .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK),
      )
    }

    AsyncFunction("getManagedGatewayStatus") {
      ManagedGatewayBridge.status(requireNotNull(appContext.reactContext))
    }

    AsyncFunction("getManagedGatewayDeviceInfo") {
      ManagedGatewayBridge.deviceInfo(requireNotNull(appContext.reactContext))
    }

    AsyncFunction("configureManagedGateway") { serializedConfiguration: String ->
      val values = JSONObject(serializedConfiguration)
      val context = requireNotNull(appContext.reactContext)
      val saved = ManagedGatewayBridge.configure(
        context,
        values.getString("deviceId"),
        values.getString("deviceToken"),
        values.getString("apiBaseUrl"),
        values.getString("displayName"),
        values.getString("notificationTitle"),
        values.getString("notificationText"),
        values.getString("connectedNotificationText"),
        values.getString("reconnectingNotificationText"),
        values.getString("stopActionLabel"),
      )
      if (!saved) throw IllegalArgumentException("The gateway configuration could not be stored securely.")
      true
    }

    AsyncFunction("postManagedGatewayEnrollment") { serializedRequest: String ->
      ManagedGatewayEnrollmentTransport.post(serializedRequest)
    }

    AsyncFunction("requestManagedGatewayPermissions") { promise: Promise ->
      ManagedGatewayBridge.requestPermissions(
        requireNotNull(appContext.reactContext),
        appContext.permissions,
        promise,
      ) { sendEvent("onSetupEvidenceInvalidated") }
    }

    AsyncFunction("startManagedGateway") {
      val context = requireNotNull(appContext.reactContext)
      if (!ManagedGatewayBridge.start(context)) {
        throw IllegalStateException("Gateway credentials, SIM, permissions, or notification readiness are incomplete.")
      }
      ManagedGatewayBridge.status(context)
    }

    AsyncFunction("stopManagedGateway") {
      ManagedGatewayBridge.stop(requireNotNull(appContext.reactContext))
    }

    AsyncFunction("forgetManagedGateway") { promise: Promise ->
      ManagedGatewayBridge.forget(requireNotNull(appContext.reactContext)) { cleared ->
        if (cleared) promise.resolve(true) else promise.reject("GATEWAY_CREDENTIAL_CLEAR_FAILED", "The gateway credential could not be cleared.", null)
      }
    }

    AsyncFunction("requestShizukuPermission") { promise: Promise ->
      val context = requireNotNull(appContext.reactContext)
      val snapshot = readinessSnapshot(context)
      if (snapshot.shizukuInstalled != "installed") {
        promise.reject("SHIZUKU_NOT_INSTALLED", "Install the official Shizuku app before requesting access.", null)
      } else if (snapshot.shizukuService != "running") {
        promise.reject("SHIZUKU_NOT_RUNNING", "Start Shizuku before requesting its permission.", null)
      } else if (snapshot.shizukuPermission == "granted") {
        promise.resolve(true)
      } else if (pendingShizukuPermission != null) {
        promise.reject("SHIZUKU_PERMISSION_PENDING", "A Shizuku permission request is already open.", null)
      } else {
        pendingShizukuPermission = promise
        try {
          Shizuku.requestPermission(SHIZUKU_PERMISSION_REQUEST_CODE)
        } catch (exception: RuntimeException) {
          pendingShizukuPermission = null
          promise.reject("SHIZUKU_PERMISSION_REQUEST_FAILED", exception.localizedMessage, exception)
        }
      }
    }

    AsyncFunction("verifyShizukuUserServiceIdentity") { promise: Promise ->
      if (pendingIdentityProbe != null) {
        promise.resolve(mapOf("status" to "busy", "cleanup" to "not_started"))
      } else {
        val context = requireNotNull(appContext.reactContext)
        pendingIdentityProbe = promise
        val probe = identityProbe ?: ShizukuUserServiceProbe(context) {
          sendEvent("onSetupEvidenceInvalidated")
        }.also { identityProbe = it }
        probe.verify { result ->
          if (pendingIdentityProbe === promise) {
            pendingIdentityProbe = null
            promise.resolve(result.toBridgeMap())
          }
        }
      }
    }

    Function("cancelShizukuUserServiceIdentityProbe") {
      identityProbe?.cancel()
    }

    AsyncFunction("requestPhoneStatePermission") { promise: Promise ->
      val context = requireNotNull(appContext.reactContext)
      val permissions = appContext.permissions
      try {
        PhonePermissionRequestDispatcher.dispatch(
          isServiceAvailable = permissions != null,
          requestPermission = {
            val service = permissions ?: throw PhonePermissionServiceUnavailableException()
            service.askForPermissions({ result ->
              val granted = result[Manifest.permission.READ_PHONE_STATE]?.status == PermissionsStatus.GRANTED
              promise.resolve(granted)
              sendEvent("onSetupEvidenceInvalidated")
            }, Manifest.permission.READ_PHONE_STATE)
          },
          recordRequestHistory = { NativeSetupReadiness.markPhonePermissionRequested(context) },
        )
      } catch (_: PhonePermissionServiceUnavailableException) {
        promise.reject("PERMISSION_SERVICE_UNAVAILABLE", "Android permission requests are unavailable.", null)
      } catch (exception: Exception) {
        promise.reject("PHONE_PERMISSION_DISPATCH_FAILED", exception.localizedMessage, exception)
      }
    }

    AsyncFunction("selectSetupSim") { slotIndex: Int ->
      val context = requireNotNull(appContext.reactContext)
      if (!NativeSetupReadiness.selectSim(context, slotIndex)) {
        throw IllegalStateException("The selected SIM slot is no longer active or permission was revoked.")
      }
      readinessSnapshot(context).toBridgeMap()
    }

    AsyncFunction("getLocaleSettings") {
      NativeSetupReadiness.localeSettings(requireNotNull(appContext.reactContext))
    }

    AsyncFunction("savePreferredLocale") { locale: String ->
      if (!NativeSetupReadiness.saveLocale(requireNotNull(appContext.reactContext), locale)) {
        throw IllegalArgumentException("Unsupported locale.")
      }
      locale
    }

    AsyncFunction("getSystemBottomInsetDp") { promise: Promise ->
      SystemBottomInsetBridge.read(appContext.currentActivity, promise)
    }

    AsyncFunction("openAppPermissionSettings") {
      val context = requireNotNull(appContext.reactContext)
      val intent = android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
        .setData(android.net.Uri.parse("package:${context.packageName}"))
        .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }
  }

  private fun analyticsStore() = AnalyticsPreferenceStore(requireNotNull(appContext.reactContext))

  private fun readinessSnapshot(context: Context): NativeSetupReadiness {
    val serviceAlive = try {
      Shizuku.pingBinder()
    } catch (_: RuntimeException) {
      false
    }
    val grant = if (serviceAlive) {
      try {
        if (Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED) "granted" else "not_granted"
      } catch (_: RuntimeException) {
        "unknown"
      }
    } else {
      "unknown"
    }
    val state = NativeSetupReadiness.inspect(
      context,
      serviceAlive,
      grant,
    )
    val phoneStateSettingsRequired = state.phoneStatePermission == "denied" &&
      appContext.currentActivity?.shouldShowRequestPermissionRationale(Manifest.permission.READ_PHONE_STATE) == false
    return state.copy(phoneStateSettingsRequired = phoneStateSettingsRequired)
  }

  private companion object {
    const val SHIZUKU_PERMISSION_REQUEST_CODE = 4182
    const val DEBUG_CALL_TEST_ACTIVITY = "dev.djaveb.bridge.DebugCallTestActivity"
  }
}
