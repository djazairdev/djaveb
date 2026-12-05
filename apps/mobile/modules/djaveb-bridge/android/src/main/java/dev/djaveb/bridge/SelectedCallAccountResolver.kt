package dev.djaveb.bridge

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager

internal data class SelectedCallAccount(
  val status: String,
  val handle: PhoneAccountHandle?,
)

internal object SelectedCallAccountResolver {
  fun resolve(context: Context, selectedSimSlot: Int): SelectedCallAccount {
    if (selectedSimSlot < 0) return SelectedCallAccount(UNAVAILABLE, null)
    if (context.checkSelfPermission(Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) {
      return SelectedCallAccount(PERMISSION_DENIED, null)
    }
    val telecomManager = context.getSystemService(TelecomManager::class.java)
      ?: return SelectedCallAccount(NOT_CHECKABLE, null)
    val telephonyManager = context.getSystemService(TelephonyManager::class.java)
      ?: return SelectedCallAccount(NOT_CHECKABLE, null)
    val subscriptions = try {
      context.getSystemService(SubscriptionManager::class.java)
        ?.activeSubscriptionInfoList
        .orEmpty()
        .map { subscription -> ShizukuTelephonySubscription(subscription.simSlotIndex, subscription.subscriptionId) }
    } catch (_: SecurityException) {
      return SelectedCallAccount(PERMISSION_DENIED, null)
    } catch (_: RuntimeException) {
      return SelectedCallAccount(NOT_CHECKABLE, null)
    }
    val handles = try {
      telecomManager.callCapablePhoneAccounts
    } catch (_: SecurityException) {
      return SelectedCallAccount(PERMISSION_DENIED, null)
    } catch (_: RuntimeException) {
      return SelectedCallAccount(NOT_CHECKABLE, null)
    }
    if (handles.isEmpty()) return SelectedCallAccount(UNAVAILABLE, null)
    val subscriptionIds = try {
      handles.map(telephonyManager::getSubscriptionId)
    } catch (_: SecurityException) {
      return SelectedCallAccount(PERMISSION_DENIED, null)
    } catch (_: RuntimeException) {
      return SelectedCallAccount(NOT_CHECKABLE, null)
    }
    val match = ShizukuTelecomPreflight.selectedAccountMatch(selectedSimSlot, subscriptions, subscriptionIds)
    if (match != ShizukuTelecomPreflight.MATCHED) return SelectedCallAccount(match, null)
    val selectedSubscription = subscriptions.single { subscription -> subscription.slotIndex == selectedSimSlot }
    val selectedIndex = subscriptionIds.indexOf(selectedSubscription.subscriptionId)
    if (selectedIndex < 0 || subscriptionIds.lastIndexOf(selectedSubscription.subscriptionId) != selectedIndex) {
      return SelectedCallAccount(ShizukuTelecomPreflight.AMBIGUOUS, null)
    }
    return SelectedCallAccount(ShizukuTelecomPreflight.MATCHED, handles[selectedIndex])
  }

  private const val UNAVAILABLE = "unavailable"
  private const val PERMISSION_DENIED = "permission_denied"
  private const val NOT_CHECKABLE = "not_checkable"
}
