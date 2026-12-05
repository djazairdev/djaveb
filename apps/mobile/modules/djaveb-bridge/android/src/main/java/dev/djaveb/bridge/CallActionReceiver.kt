package dev.djaveb.bridge

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class CallActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val id = intent.getStringExtra(CallUiNotification.EXTRA_CALL_ID) ?: return
    when (intent.action) {
      CallUiNotification.ACTION_ANSWER -> CallControlState.answer(id)
      CallUiNotification.ACTION_REJECT -> CallControlState.reject(id)
      CallUiNotification.ACTION_END -> CallControlState.disconnect(id)
    }
  }
}
