package dev.djaveb.bridge

import android.Manifest
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.telephony.SmsManager
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager
import org.json.JSONObject

internal data class GatewaySubscription(
  val slotIndex: Int,
  val subscriptionId: Int,
  val isDjezzyCarrier: Boolean,
)

internal object GatewaySubscriptionResolver {
  fun resolve(context: Context): GatewaySubscription? {
    if (context.checkSelfPermission(Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) return null
    return try {
      val subscriptions = context.getSystemService(SubscriptionManager::class.java)
        ?.activeSubscriptionInfoList
        .orEmpty()
        .filter { it.simSlotIndex == 0 }
      if (subscriptions.size != 1) return null
      val subscription = subscriptions.single()
      GatewaySubscription(
        slotIndex = subscription.simSlotIndex,
        subscriptionId = subscription.subscriptionId,
        isDjezzyCarrier = subscription.carrierName?.toString()?.contains("djezzy", ignoreCase = true) == true,
      )
    } catch (_: SecurityException) {
      null
    } catch (_: UnsupportedOperationException) {
      null
    }
  }
}

internal class GatewaySmsDispatcher(
  private val context: Context,
  private val ledger: GatewayJobLedger,
  private val onReceiptReady: () -> Unit,
) {
  fun receive(message: String) {
    val envelope = try {
      JSONObject(message)
    } catch (_: Exception) {
      return
    }
    if (envelope.optString("type") != "sms_send") return
    val jobId = envelope.optString("jobId").takeIf(GatewaySmsPolicy::isValidJobId) ?: return
    when (val claim = ledger.claim(jobId, System.currentTimeMillis())) {
      GatewayClaimResult.Claimed -> submitNewCommand(envelope, jobId)
      is GatewayClaimResult.Duplicate -> {
        if (GatewaySmsPolicy.shouldRetryReceipt(claim.result)) {
          ledger.requeueReceipt(jobId)
          onReceiptReady()
        }
      }
    }
  }

  private fun submitNewCommand(envelope: JSONObject, jobId: String) {
    val command = parseCommand(envelope, jobId)
    val now = System.currentTimeMillis()
    val subscription = GatewaySubscriptionResolver.resolve(context)
    val selectedSlot = context.getSharedPreferences(DEVICE_SETUP_PREFERENCES, Context.MODE_PRIVATE)
      .getInt(SELECTED_SIM_SLOT, -1)
    val smsManager = subscription?.let(::smsManagerFor)
    val preflight = GatewaySmsPolicy.preflight(
      command = command ?: GatewaySmsCommand(jobId, now, "", ""),
      now = now,
      hasSmsPermission = context.checkSelfPermission(Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED,
      hasPhoneStatePermission = context.checkSelfPermission(Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED,
      isSmsCapable = isSmsCapable(),
      selectedSlotIndex = selectedSlot,
      resolvedSlotIndex = subscription?.slotIndex,
      isDjezzyCarrier = subscription?.isDjezzyCarrier == true,
      resolvedSubscriptionId = subscription?.subscriptionId,
      managerSubscriptionId = smsManager?.subscriptionId,
    )
    if (!preflight.isValid) {
      finish(jobId, "failed")
      return
    }
    val validCommand = command ?: run {
      finish(jobId, "failed")
      return
    }
    if (!ledger.markSubmitted(jobId)) {
      finish(jobId, "ambiguous")
      return
    }
    try {
      smsManager?.sendTextMessage(
        validCommand.destination,
        null,
        validCommand.code,
        sentResultIntent(validCommand.jobId),
        null,
      ) ?: finish(jobId, "ambiguous")
    } catch (_: RuntimeException) {
      finish(jobId, "ambiguous")
    }
  }

  private fun parseCommand(envelope: JSONObject, jobId: String): GatewaySmsCommand? {
    return try {
      val keys = envelope.keys().asSequence().toSet()
      if (keys != SMS_COMMAND_KEYS) return null
      val expiry = envelope.get("expiresAt") as? Number ?: return null
      if (expiry.toDouble() != expiry.toLong().toDouble()) return null
      GatewaySmsCommand(
        jobId = jobId,
        expiresAt = expiry.toLong(),
        destination = envelope.getString("destination"),
        code = envelope.getString("code"),
      )
    } catch (_: Exception) {
      null
    }
  }

  private fun smsManagerFor(subscription: GatewaySubscription): SmsManager? = try {
    @Suppress("DEPRECATION")
    val manager = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      context.getSystemService(SmsManager::class.java)?.createForSubscriptionId(subscription.subscriptionId)
    } else {
      SmsManager.getSmsManagerForSubscriptionId(subscription.subscriptionId)
    }
    manager?.takeIf { it.subscriptionId == subscription.subscriptionId }
  } catch (_: RuntimeException) {
    null
  }

  private fun isSmsCapable(): Boolean = try {
    context.getSystemService(TelephonyManager::class.java)?.isSmsCapable == true
  } catch (_: RuntimeException) {
    false
  }

  private fun sentResultIntent(jobId: String): PendingIntent {
    val intent = Intent(context, GatewaySmsSentReceiver::class.java)
      .setAction(GatewaySmsSentReceiver.ACTION_SMS_SENT)
      .setData(Uri.parse("djaveb-sms://${Uri.encode(jobId)}"))
      .putExtra(GatewaySmsSentReceiver.EXTRA_JOB_ID, jobId)
    val requestCode = jobId.hashCode()
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    return PendingIntent.getBroadcast(context, requestCode, intent, flags)
  }

  private fun finish(jobId: String, result: String) {
    if (ledger.finish(jobId, result)) onReceiptReady()
  }

  private companion object {
    const val DEVICE_SETUP_PREFERENCES = "device_setup"
    const val SELECTED_SIM_SLOT = "selected_sim_slot"
    val SMS_COMMAND_KEYS = setOf("type", "jobId", "expiresAt", "destination", "code")
  }
}
