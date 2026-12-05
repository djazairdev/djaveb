package dev.djaveb.bridge

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager

internal data class ShizukuAppTelecomPreflight(
  val accountsState: String,
  val accountsQueryException: String,
  val accountCount: Int?,
  val selectedVoiceAccountMatch: String,
  val accountListMatch: String,
) {
  companion object {
    private const val NOT_CHECKABLE = "not_checkable"
    private const val NOT_READABLE = "not_readable"
    private const val AVAILABLE = "available"
    private const val EMPTY = "empty"
    private const val NO_EXCEPTION = "none"
    private const val READ_PHONE_STATE = "android.permission.READ_PHONE_STATE"

    fun inspect(
      context: Context,
      selectedSimSlot: Int,
      binderHandles: List<PhoneAccountHandle>?,
      binderAccountsException: String,
    ): ShizukuAppTelecomPreflight {
      if (binderHandles == null) return unavailable(binderAccountsException)
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return unavailable("api_unsupported")
      val hasPhoneStatePermission = try {
        context.checkSelfPermission(READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED
      } catch (exception: Exception) {
        return unavailable("permission_check_${exception.javaClass.simpleName}")
      }
      if (!hasPhoneStatePermission) {
        return unavailable("permission_denied")
      }
      val appHandles = try {
        context.getSystemService(TelecomManager::class.java)?.callCapablePhoneAccounts
          ?: return unavailable("telecom_manager_unavailable")
      } catch (exception: Exception) {
        return unavailable("app_account_query_${exception.javaClass.simpleName}")
      }
      if (!accountListsMatch(appHandles, binderHandles)) {
        return ShizukuAppTelecomPreflight(
          NOT_READABLE,
          "account_list_mismatch",
          null,
          NOT_CHECKABLE,
          "mismatch",
        )
      }
      val activeSubscriptions = try {
        context.getSystemService(SubscriptionManager::class.java)
          ?.activeSubscriptionInfoList
          .orEmpty()
          .map { subscription -> ShizukuTelephonySubscription(subscription.simSlotIndex, subscription.subscriptionId) }
      } catch (exception: Exception) {
        return mappedButUnavailable(appHandles.size, "subscription_read_${exception.javaClass.simpleName}")
      }
      val telephonyManager = context.getSystemService(TelephonyManager::class.java)
        ?: return mappedButUnavailable(appHandles.size, "telephony_lookup_unavailable")
      val subscriptionIds = try {
        appHandles.map { handle -> telephonyManager.getSubscriptionId(handle) }
      } catch (exception: Exception) {
        return mappedButUnavailable(appHandles.size, "account_subscription_map_${exception.javaClass.simpleName}")
      }
      return ShizukuAppTelecomPreflight(
        if (appHandles.isEmpty()) EMPTY else AVAILABLE,
        NO_EXCEPTION,
        appHandles.size,
        ShizukuTelecomPreflight.selectedAccountMatch(selectedSimSlot, activeSubscriptions, subscriptionIds),
        "matched",
      )
    }

    internal fun accountListsMatch(
      appHandles: List<PhoneAccountHandle>,
      binderHandles: List<PhoneAccountHandle>,
    ) = appHandles.size == binderHandles.size && appHandles.toSet() == binderHandles.toSet()

    private fun unavailable(exception: String) = ShizukuAppTelecomPreflight(
      NOT_READABLE,
      exception,
      null,
      NOT_CHECKABLE,
      NOT_CHECKABLE,
    )

    private fun mappedButUnavailable(count: Int, exception: String) = ShizukuAppTelecomPreflight(
      AVAILABLE,
      exception,
      count,
      NOT_CHECKABLE,
      "matched",
    )
  }
}
