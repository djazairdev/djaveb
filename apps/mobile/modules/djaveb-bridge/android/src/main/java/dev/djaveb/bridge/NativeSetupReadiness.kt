package dev.djaveb.bridge

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.telephony.SubscriptionManager

internal const val SHIZUKU_MANAGER_PACKAGE = "moe.shizuku.privileged.api"

internal data class NativeSetupReadiness(
  val shizukuInstalled: String,
  val shizukuService: String,
  val shizukuPermission: String,
  val telephonyFeatureAvailable: Boolean,
  val phoneStatePermission: String,
  val simListState: String,
  val sims: List<Map<String, Any>>,
  val selectedSimSlot: Int,
  val phoneStateSettingsRequired: Boolean = false,
) {
  fun toBridgeMap(): Map<String, Any> = mapOf(
    "shizukuInstalled" to shizukuInstalled,
    "shizukuService" to shizukuService,
    "shizukuPermission" to shizukuPermission,
    "telephonyFeatureAvailable" to telephonyFeatureAvailable,
    "phoneStatePermission" to phoneStatePermission,
    "simListState" to simListState,
    "sims" to sims,
    "selectedSimSlot" to selectedSimSlot,
    "phoneStateSettingsRequired" to phoneStateSettingsRequired,
  )

  companion object {
    private const val SELECTED_SIM_SLOT = "selected_sim_slot"
    private const val PHONE_PERMISSION_REQUESTED = "phone_permission_requested"
    private const val PREFERRED_LOCALE = "preferred_locale"

    fun inspect(
      context: Context,
      shizukuServiceAlive: Boolean,
      shizukuGrantState: String,
    ): NativeSetupReadiness {
      val packageManager = context.packageManager
      val installed = installedState(packageManager)
      val phonePermissionGranted = context.checkSelfPermission(Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED
      val preferences = context.getSharedPreferences("device_setup", Context.MODE_PRIVATE)
      val permissionRequested = preferences.getBoolean(PHONE_PERMISSION_REQUESTED, false)
      val phonePermissionState = when {
        phonePermissionGranted -> "granted"
        permissionRequested -> "denied"
        else -> "not_requested"
      }
      val telephonyAvailable = packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY)

      if (!telephonyAvailable) {
        return NativeSetupReadiness(
          shizukuInstalled = installed,
          shizukuService = serviceState(installed, shizukuServiceAlive),
          shizukuPermission = if (shizukuServiceAlive) shizukuGrantState else "unknown",
          telephonyFeatureAvailable = false,
          phoneStatePermission = phonePermissionState,
          simListState = "unsupported",
          sims = emptyList(),
          selectedSimSlot = -1,
        )
      }

      if (!phonePermissionGranted) {
        return NativeSetupReadiness(
          shizukuInstalled = installed,
          shizukuService = serviceState(installed, shizukuServiceAlive),
          shizukuPermission = if (shizukuServiceAlive) shizukuGrantState else "unknown",
          telephonyFeatureAvailable = telephonyAvailable,
          phoneStatePermission = phonePermissionState,
          simListState = "needs_permission",
          sims = emptyList(),
          selectedSimSlot = -1,
        )
      }

      val subscriptionManager = context.getSystemService(SubscriptionManager::class.java)
        ?: return NativeSetupReadiness(
          shizukuInstalled = installed,
          shizukuService = serviceState(installed, shizukuServiceAlive),
          shizukuPermission = if (shizukuServiceAlive) shizukuGrantState else "unknown",
          telephonyFeatureAvailable = telephonyAvailable,
          phoneStatePermission = phonePermissionState,
          simListState = if (telephonyAvailable) "error" else "unsupported",
          sims = emptyList(),
          selectedSimSlot = -1,
        )

      val activeSubscriptions = try {
        subscriptionManager.activeSubscriptionInfoList.orEmpty()
      } catch (_: SecurityException) {
        return NativeSetupReadiness(
          shizukuInstalled = installed,
          shizukuService = serviceState(installed, shizukuServiceAlive),
          shizukuPermission = if (shizukuServiceAlive) shizukuGrantState else "unknown",
          telephonyFeatureAvailable = telephonyAvailable,
          phoneStatePermission = "denied",
          simListState = "error",
          sims = emptyList(),
          selectedSimSlot = -1,
        )
      } catch (_: UnsupportedOperationException) {
        return NativeSetupReadiness(
          shizukuInstalled = installed,
          shizukuService = serviceState(installed, shizukuServiceAlive),
          shizukuPermission = if (shizukuServiceAlive) shizukuGrantState else "unknown",
          telephonyFeatureAvailable = telephonyAvailable,
          phoneStatePermission = phonePermissionState,
          simListState = "unsupported",
          sims = emptyList(),
          selectedSimSlot = -1,
        )
      } catch (_: Exception) {
        return NativeSetupReadiness(
          shizukuInstalled = installed,
          shizukuService = serviceState(installed, shizukuServiceAlive),
          shizukuPermission = if (shizukuServiceAlive) shizukuGrantState else "unknown",
          telephonyFeatureAvailable = telephonyAvailable,
          phoneStatePermission = phonePermissionState,
          simListState = "error",
          sims = emptyList(),
          selectedSimSlot = -1,
        )
      }
      val visibleSims = activeSubscriptions.mapNotNull { info ->
        val slot = info.simSlotIndex
        if (slot < 0) null else mapOf(
          "slotIndex" to slot,
          "carrierLabel" to info.carrierName?.toString().orEmpty(),
        )
      }
      val selectedSlot = preferences.getInt(SELECTED_SIM_SLOT, -1)
        .takeIf { slot -> visibleSims.any { it["slotIndex"] == slot } }
        ?: -1
      if (selectedSlot < 0) preferences.edit().remove(SELECTED_SIM_SLOT).apply()

      return NativeSetupReadiness(
        shizukuInstalled = installed,
        shizukuService = serviceState(installed, shizukuServiceAlive),
        shizukuPermission = if (shizukuServiceAlive) shizukuGrantState else "unknown",
        telephonyFeatureAvailable = telephonyAvailable,
        phoneStatePermission = phonePermissionState,
        simListState = if (!telephonyAvailable) "unsupported" else if (visibleSims.isEmpty()) "empty" else "available",
        sims = visibleSims,
        selectedSimSlot = selectedSlot,
      )
    }

    fun markPhonePermissionRequested(context: Context) {
      context.getSharedPreferences("device_setup", Context.MODE_PRIVATE)
        .edit()
        .putBoolean(PHONE_PERMISSION_REQUESTED, true)
        .apply()
    }

    fun localeSettings(context: Context): Map<String, String> {
      val configuration = context.resources.configuration
      val systemLocale = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        configuration.locales[0].language
      } else {
        @Suppress("DEPRECATION")
        configuration.locale.language
      }
      val preferredLocale = context.getSharedPreferences("device_setup", Context.MODE_PRIVATE)
        .getString(PREFERRED_LOCALE, "")
        .orEmpty()
      return mapOf("preferredLocale" to preferredLocale, "systemLocale" to systemLocale)
    }

    fun saveLocale(context: Context, locale: String): Boolean {
      if (locale !in setOf("ar", "fr", "en")) return false
      context.getSharedPreferences("device_setup", Context.MODE_PRIVATE)
        .edit()
        .putString(PREFERRED_LOCALE, locale)
        .apply()
      return true
    }

    fun selectSim(context: Context, slotIndex: Int): Boolean {
      if (context.checkSelfPermission(Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) {
        return false
      }
      val activeSlots = context.getSystemService(SubscriptionManager::class.java)
        ?.activeSubscriptionInfoList
        .orEmpty()
        .map { it.simSlotIndex }
        .filter { it >= 0 }
      if (slotIndex !in activeSlots) return false
      context.getSharedPreferences("device_setup", Context.MODE_PRIVATE)
        .edit()
        .putInt(SELECTED_SIM_SLOT, slotIndex)
        .apply()
      return true
    }

    private fun installedState(packageManager: PackageManager): String = try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        packageManager.getPackageInfo(SHIZUKU_MANAGER_PACKAGE, PackageManager.PackageInfoFlags.of(0))
      } else {
        @Suppress("DEPRECATION")
        packageManager.getPackageInfo(SHIZUKU_MANAGER_PACKAGE, 0)
      }
      "installed"
    } catch (_: PackageManager.NameNotFoundException) {
      "not_installed"
    } catch (_: SecurityException) {
      "unknown"
    }

    private fun serviceState(installed: String, serviceAlive: Boolean): String = when {
      serviceAlive -> "running"
      installed == "unknown" -> "unknown"
      else -> "not_running"
    }
  }
}
