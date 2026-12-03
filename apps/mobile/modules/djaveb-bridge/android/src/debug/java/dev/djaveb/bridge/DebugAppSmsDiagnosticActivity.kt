package dev.djaveb.bridge

import android.app.Activity
import android.content.Context
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import java.util.concurrent.Executors

internal class DebugAppSmsDiagnosticActivity : Activity() {
  private val handler = Handler(Looper.getMainLooper())
  private val executor = Executors.newSingleThreadExecutor()
  private val preferences by lazy {
    getSharedPreferences(DebugSmsSentResultReceiver.APP_PREFERENCES_NAME, Context.MODE_PRIVATE)
  }
  private lateinit var status: TextView
  private lateinit var recipient: EditText
  private lateinit var permissionButton: Button
  private lateinit var sendButton: Button
  private var isReady = false
  private var isCheckingSend = false

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    title = getString(R.string.debug_app_sms_title)
    setContentView(createContent())
  }

  override fun onResume() {
    super.onResume()
    refreshReadiness()
    handler.post(statusPoll)
    if (hasAttempted()) handler.postDelayed(callbackTimeout, CALLBACK_TIMEOUT_MS)
  }

  override fun onPause() {
    handler.removeCallbacks(statusPoll)
    super.onPause()
  }

  override fun onDestroy() {
    recipient.text.clear()
    handler.removeCallbacksAndMessages(null)
    executor.shutdown()
    super.onDestroy()
  }

  override fun onRequestPermissionsResult(
    requestCode: Int,
    permissions: Array<out String>,
    grantResults: IntArray,
  ) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    if (requestCode == PERMISSION_REQUEST_CODE) refreshReadiness()
  }

  private fun createContent(): View = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL
    setPadding(32, 32, 32, 32)
    addView(TextView(context).apply { setText(R.string.debug_app_sms_title) })
    status = TextView(context).apply { setText(R.string.debug_sms_diagnostic_status_checking) }
    permissionButton = Button(context).apply {
      setText(R.string.debug_app_sms_grant_permissions)
      setOnClickListener {
        val permissions = DebugAppSmsTransport.missingPermissions(this@DebugAppSmsDiagnosticActivity)
        if (permissions.isNotEmpty()) requestPermissions(permissions.toTypedArray(), PERMISSION_REQUEST_CODE)
      }
    }
    recipient = EditText(context).apply {
      setHint(R.string.debug_sms_diagnostic_recipient)
      inputType = InputType.TYPE_CLASS_PHONE
      setSingleLine(true)
      isSaveEnabled = false
      importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
    }
    sendButton = Button(context).apply {
      setText(R.string.debug_sms_diagnostic_send)
      isEnabled = false
      setOnClickListener { sendOnce() }
    }
    addView(status)
    addView(permissionButton)
    addView(recipient)
    addView(sendButton)
  }

  private fun refreshReadiness() {
    if (isCheckingSend) return
    isReady = false
    sendButton.isEnabled = false
    permissionButton.visibility = if (DebugAppSmsTransport.missingPermissions(this).isEmpty() || hasAttempted()) {
      View.GONE
    } else {
      View.VISIBLE
    }
    if (hasAttempted()) {
      showAttemptStatus()
      return
    }
    executor.execute {
      val readiness = DebugAppSmsTransport.prepare(applicationContext)
      runOnUiThread {
        if (isDestroyed || isCheckingSend || hasAttempted()) return@runOnUiThread
        val message = when (readiness) {
          is DebugAppSmsReadiness.Ready -> R.string.debug_app_sms_ready
          is DebugAppSmsReadiness.Blocked -> readiness.reason
        }
        isReady = readiness is DebugAppSmsReadiness.Ready
        sendButton.isEnabled = isReady
        status.setText(message)
      }
    }
  }

  private fun sendOnce() {
    val destination = ShizukuSmsDiagnosticPolicy.normalizeRecipient(recipient.text.toString())
    if (!ShizukuSmsDiagnosticPolicy.shouldAllowSend(isReady && !isCheckingSend, destination, hasAttempted())) {
      status.setText(R.string.debug_sms_diagnostic_status_invalid)
      return
    }
    val verifiedDestination = requireNotNull(destination)
    isCheckingSend = true
    sendButton.isEnabled = false
    recipient.text.clear()
    status.setText(R.string.debug_app_sms_preparing)
    val sentIntent = DebugSmsDiagnosticPresentation.sentIntent(
      this,
      SMS_SENT_REQUEST_CODE,
      DebugSmsSentResultReceiver.ACTION_APP_SMS_SENT,
    )
    executor.execute {
      val result = DebugAppSmsTransport.sendOnce(applicationContext, preferences, verifiedDestination, sentIntent)
      runOnUiThread {
        if (isDestroyed) return@runOnUiThread
        isCheckingSend = false
        if (result == DebugSmsSubmissionState.BLOCKED) {
          isReady = false
          status.setText(R.string.debug_app_sms_preflight_changed)
          return@runOnUiThread
        }
        showAttemptStatus()
        if (result == DebugSmsSubmissionState.SUBMITTED) {
          handler.removeCallbacks(callbackTimeout)
          handler.postDelayed(callbackTimeout, CALLBACK_TIMEOUT_MS)
        }
      }
    }
  }

  private fun showAttemptStatus() {
    status.text = when (preferences.getString(DebugSmsSentResultReceiver.STATUS_KEY, null)) {
      "sent" -> getString(R.string.debug_sms_diagnostic_status_sent)
      "failed" -> DebugSmsDiagnosticPresentation.failedStatus(this, preferences)
      "sending" -> getString(R.string.debug_sms_diagnostic_status_sending)
      else -> getString(R.string.debug_sms_diagnostic_status_ambiguous)
    }
    sendButton.isEnabled = false
    recipient.isEnabled = false
  }

  private fun hasAttempted(): Boolean = preferences.getBoolean(DebugSmsSentResultReceiver.ATTEMPTED_KEY, false)

  private val callbackTimeout = Runnable {
    DebugSmsOneShotSender.markMissingCallback(preferences)
    showAttemptStatus()
  }

  private val statusPoll = object : Runnable {
    override fun run() {
      if (hasAttempted()) showAttemptStatus()
      handler.postDelayed(this, RESULT_POLL_INTERVAL_MS)
    }
  }

  private companion object {
    const val PERMISSION_REQUEST_CODE = 9633
    const val SMS_SENT_REQUEST_CODE = 9634
    const val CALLBACK_TIMEOUT_MS = 60_000L
    const val RESULT_POLL_INTERVAL_MS = 500L
  }
}
