package dev.djaveb.bridge

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Person
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.telecom.Call

internal object CallUiNotification {
  fun show(context: Context, managedCall: ManagedCall): Boolean {
    return try {
      val manager = context.getSystemService(NotificationManager::class.java) ?: return false
      val localizedContext = NativeLocaleContext.wrap(context)
      ensureChannel(localizedContext, manager)
      val notification = build(localizedContext, managedCall)
      manager.notify(NOTIFICATION_TAG, managedCall.id.hashCode(), notification)
      true
    } catch (_: SecurityException) {
      false
    } catch (_: RuntimeException) {
      false
    }
  }

  fun cancel(context: Context, managedCall: ManagedCall) {
    context.getSystemService(NotificationManager::class.java)?.cancel(NOTIFICATION_TAG, managedCall.id.hashCode())
  }

  private fun build(context: Context, managedCall: ManagedCall): Notification {
    val call = managedCall.call
    val isIncoming = call.state == Call.STATE_RINGING
    val person = Person.Builder().setName(context.getString(R.string.call_control_person)).build()
    val contentIntent = activityIntent(context, managedCall.id)
    val answerIntent = actionIntent(context, managedCall.id, ACTION_ANSWER)
    val rejectIntent = actionIntent(context, managedCall.id, ACTION_REJECT)
    val endIntent = actionIntent(context, managedCall.id, ACTION_END)
    val builder = (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(context, CHANNEL_ID)
    } else {
      Notification.Builder(context)
    })
      .setSmallIcon(if (isIncoming) android.R.drawable.sym_call_incoming else android.R.drawable.sym_call_outgoing)
      .setContentIntent(contentIntent)
      .setCategory(Notification.CATEGORY_CALL)
      .setOngoing(call.state != Call.STATE_DISCONNECTED)
      .setVisibility(Notification.VISIBILITY_PRIVATE)
      .setAutoCancel(false)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val style = if (isIncoming) {
        Notification.CallStyle.forIncomingCall(person, rejectIntent, answerIntent)
      } else {
        Notification.CallStyle.forOngoingCall(person, endIntent)
      }
      builder.setStyle(style)
    } else {
      builder.setContentTitle(context.getString(if (isIncoming) R.string.call_control_incoming else R.string.call_control_ongoing))
      builder.setContentText(context.getString(R.string.call_control_open))
      builder.setPriority(Notification.PRIORITY_MAX)
      if (isIncoming) {
        builder.addAction(Notification.Action.Builder(0, context.getString(R.string.call_control_decline), rejectIntent).build())
        builder.addAction(Notification.Action.Builder(0, context.getString(R.string.call_control_answer), answerIntent).build())
      } else {
        builder.addAction(Notification.Action.Builder(0, context.getString(R.string.call_control_end), endIntent).build())
      }
    }
    if (isIncoming) {
      builder.setFullScreenIntent(contentIntent, true)
    }
    return builder.build()
  }

  private fun activityIntent(context: Context, id: String) = PendingIntent.getActivity(
    context,
    id.hashCode(),
    Intent(context, DjavebCallActivity::class.java)
      .setAction(Intent.ACTION_MAIN)
      .setData(Uri.parse("djaveb://call/$id"))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
  )

  private fun actionIntent(context: Context, id: String, action: String) = PendingIntent.getBroadcast(
    context,
    "$id:$action".hashCode(),
    Intent(context, CallActionReceiver::class.java)
      .setAction(action)
      .setData(Uri.parse("djaveb://call/$id/$action"))
      .putExtra(EXTRA_CALL_ID, id),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
  )

  private fun ensureChannel(context: Context, manager: NotificationManager) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || manager.getNotificationChannel(CHANNEL_ID) != null) return
    manager.createNotificationChannel(
      NotificationChannel(CHANNEL_ID, context.getString(R.string.call_control_channel), NotificationManager.IMPORTANCE_HIGH)
        .apply { lockscreenVisibility = Notification.VISIBILITY_PRIVATE },
    )
  }

  private const val CHANNEL_ID = "djaveb_calls"
  private const val NOTIFICATION_TAG = "djaveb-call"
  const val ACTION_ANSWER = "dev.djaveb.bridge.action.ANSWER_CALL"
  const val ACTION_REJECT = "dev.djaveb.bridge.action.REJECT_CALL"
  const val ACTION_END = "dev.djaveb.bridge.action.END_CALL"
  const val EXTRA_CALL_ID = "dev.djaveb.bridge.extra.CALL_ID"
}
