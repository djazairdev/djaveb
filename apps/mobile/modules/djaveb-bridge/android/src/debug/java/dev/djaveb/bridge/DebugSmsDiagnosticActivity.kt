package dev.djaveb.bridge

import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.ServiceConnection
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.text.InputType
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import rikka.shizuku.Shizuku
import java.util.concurrent.Executors

internal class DebugSmsDiagnosticActivity : Activity() {
  private val handler = Handler(Looper.getMainLooper())
  private val executor = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "djaveb-debug-sms").apply { isDaemon = true }
  }
  private val preferences by lazy {
    getSharedPreferences(DebugSmsSentResultReceiver.PREFERENCES_NAME, Context.MODE_PRIVATE)
  }
  private lateinit var appProbeText: TextView
  private lateinit var shellProbeText: TextView
  private lateinit var recipientInput: EditText
  private lateinit var statusText: TextView
  private lateinit var sendButton: Button
  private var userService: IDebugSmsUserService? = null
  private var serviceArguments: Shizuku.UserServiceArgs? = null
  private var serviceConnection: ServiceConnection? = null
  private var isBound = false
  private var isReady = false

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    title = getString(R.string.debug_sms_diagnostic_title)
    setContentView(createContent())
    DebugSmsComparisonRunner.inspectAppProcess(this, executor) { appProbeText.text = it }
    recipientInput.setTextIsSelectable(false)
    recipientInput.isSaveEnabled = false
    recipientInput.importantForAutofill = android.view.View.IMPORTANT_FOR_AUTOFILL_NO
    sendButton.isEnabled = false
    val attempted = preferences.getBoolean(DebugSmsSentResultReceiver.ATTEMPTED_KEY, false)
    if (attempted) {
      val storedStatus = preferences.getString(DebugSmsSentResultReceiver.STATUS_KEY, "ambiguous") ?: "ambiguous"
      if (storedStatus == "sending") saveStatus("ambiguous")
      showAttemptedStatus()
    }
    checkReadiness(!attempted)
    sendButton.setOnClickListener { sendOnce() }
  }

  override fun onResume() {
    super.onResume()
    handler.post(statusPoll)
  }

  override fun onPause() {
    handler.removeCallbacks(statusPoll)
    super.onPause()
  }

  override fun onDestroy() {
    unbindUserService()
    executor.shutdownNow()
    recipientInput.setText("")
    super.onDestroy()
  }

  private fun createContent(): LinearLayout {
    val content = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(32, 32, 32, 32)
    }
    val comparisonTitle = TextView(this).apply { text = getString(R.string.debug_sms_comparison_title) }
    appProbeText = TextView(this).apply {
      text = getString(R.string.debug_sms_comparison_app) + "\n" +
        getString(R.string.debug_sms_comparison_checking)
    }
    shellProbeText = TextView(this).apply { text = getString(R.string.debug_sms_comparison_checking) }
    statusText = TextView(this).apply { text = getString(R.string.debug_sms_diagnostic_status_checking) }
    recipientInput = EditText(this).apply {
      hint = getString(R.string.debug_sms_diagnostic_recipient)
      inputType = InputType.TYPE_CLASS_PHONE
      setSingleLine(true)
    }
    sendButton = Button(this).apply { text = getString(R.string.debug_sms_diagnostic_send) }
    content.addView(comparisonTitle)
    content.addView(appProbeText)
    content.addView(shellProbeText)
    content.addView(statusText)
    content.addView(recipientInput)
    content.addView(sendButton)
    return content
  }

  private fun checkReadiness(canSend: Boolean) {
    if (!Shizuku.pingBinder()) {
      showNotReady("Shizuku is not running", canSend)
      return
    }
    if (Shizuku.checkSelfPermission() != android.content.pm.PackageManager.PERMISSION_GRANTED) {
      showNotReady("Djaveb does not have Shizuku permission", canSend)
      return
    }
    val arguments = Shizuku.UserServiceArgs(ComponentName(this, DebugSmsUserService::class.java))
      .tag("djaveb_debug_sms_diagnostic")
      .version(4)
      .processNameSuffix("debug_sms_diagnostic")
      .daemon(false)
    val connection = object : ServiceConnection {
      override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
        if (service == null) {
          showNotReady("Shizuku service returned no interface")
          return
        }
        userService = IDebugSmsUserService.Stub.asInterface(service)
        executor.execute {
          val readiness = runCatching {
            DebugSmsReadinessCoordinator.check(
              this@DebugSmsDiagnosticActivity,
              requireNotNull(userService),
              DebugSmsDiagnosticPresentation.sentIntent(this@DebugSmsDiagnosticActivity, PREPARE_REQUEST_CODE),
            )
          }.getOrNull()
          runOnUiThread {
            if (readiness == null) {
              showNotReady("Shizuku SMS preflight failed", canSend)
            } else {
              readiness.appProbe?.let { appProbe ->
                appProbeText.text = getString(R.string.debug_sms_comparison_app) + "\n" +
                  DebugSmsComparisonFormatter.format(this@DebugSmsDiagnosticActivity, appProbe)
              }
              shellProbeText.text = readiness.shellProbe?.let {
                getString(R.string.debug_sms_comparison_shizuku) + "\n" +
                  DebugSmsComparisonFormatter.format(this@DebugSmsDiagnosticActivity, it)
              } ?: getString(R.string.debug_sms_comparison_shizuku) + "\n" +
                getString(R.string.debug_sms_comparison_unavailable)
              if (!canSend) return@runOnUiThread
              val telecomCallState = readiness.shellProbe?.getString("probe.telecomCallState") ?: "unknown"
              val telephonyCallState = readiness.shellProbe?.getString("probe.telephonyCallState") ?: "unknown"
              isReady = readiness.isReady
              val readinessText = if (isReady) {
                getString(
                  R.string.debug_sms_diagnostic_status_ready,
                  telecomCallState,
                  telephonyCallState,
                )
              } else {
                getString(
                  R.string.debug_sms_diagnostic_status_not_ready,
                  readiness.status,
                  telecomCallState,
                  telephonyCallState,
                )
              }
              statusText.text = readinessText
              sendButton.isEnabled = isReady && canSend && !preferences.getBoolean(DebugSmsSentResultReceiver.ATTEMPTED_KEY, false)
            }
          }
        }
      }

      override fun onServiceDisconnected(name: ComponentName?) {
        userService = null
        isReady = false
        showNotReady("Shizuku service disconnected")
      }

      override fun onBindingDied(name: ComponentName?) {
        userService = null
        isReady = false
        showNotReady("Shizuku service died")
      }

      override fun onNullBinding(name: ComponentName?) {
        userService = null
        isReady = false
        showNotReady("Shizuku could not start the SMS service")
      }
    }
    serviceArguments = arguments
    serviceConnection = connection
    try {
      Shizuku.bindUserService(arguments, connection)
      isBound = true
    } catch (_: RuntimeException) {
      showNotReady("Shizuku could not start the SMS service")
    }
  }

  private fun sendOnce() {
    val service = userService ?: return showNotReady("Shizuku SMS service is unavailable")
    val recipient = ShizukuSmsDiagnosticPolicy.normalizeRecipient(recipientInput.text.toString())
      ?: run {
        statusText.text = getString(R.string.debug_sms_diagnostic_status_invalid)
        return
      }
    if (!ShizukuSmsDiagnosticPolicy.shouldAllowSend(isReady, recipient, preferences.getBoolean(DebugSmsSentResultReceiver.ATTEMPTED_KEY, false))) {
      statusText.text = getString(R.string.debug_sms_diagnostic_status_invalid)
      return
    }
    recipientInput.setText("")
    sendButton.isEnabled = false
    statusText.text = getString(R.string.debug_sms_diagnostic_status_preparing)
    DebugSmsOneShotSender.submit(
      this,
      executor,
      service,
      recipient,
      DebugSmsDiagnosticPresentation.sentIntent(this, SMS_SENT_REQUEST_CODE),
    ) { result ->
      when (result) {
        DebugSmsSubmissionState.SUBMITTED -> {
          statusText.text = getString(R.string.debug_sms_diagnostic_status_sending)
          handler.postDelayed(ambiguousTimeout, SEND_RESULT_TIMEOUT_MS)
        }
        DebugSmsSubmissionState.BLOCKED -> showNotReady("fresh_preflight_rejected")
        DebugSmsSubmissionState.ATTEMPT_USED -> showAttemptedStatus()
        DebugSmsSubmissionState.FAILED -> statusText.text = DebugSmsDiagnosticPresentation.failedStatus(this, preferences)
        DebugSmsSubmissionState.AMBIGUOUS -> statusText.text = getString(R.string.debug_sms_diagnostic_status_ambiguous)
      }
    }
  }

  private fun showAttemptedStatus() {
    sendButton.isEnabled = false
    statusText.text = getString(
      R.string.debug_sms_diagnostic_status_used,
      preferences.getString(DebugSmsSentResultReceiver.STATUS_KEY, "ambiguous") ?: "ambiguous",
    )
  }

  private fun showNotReady(status: String, updateStatus: Boolean = true) {
    isReady = false
    sendButton.isEnabled = false
    shellProbeText.text = getString(R.string.debug_sms_comparison_shizuku) + "\n" +
      getString(R.string.debug_sms_comparison_unavailable)
    if (updateStatus) {
      statusText.text = getString(
        R.string.debug_sms_diagnostic_status_not_ready,
        status,
        DebugCallState.UNKNOWN.name.lowercase(),
        DebugCallState.UNKNOWN.name.lowercase(),
      )
    }
  }

  private fun unbindUserService() {
    val arguments = serviceArguments ?: return
    val connection = serviceConnection ?: return
    if (!isBound) return
    runCatching { Shizuku.unbindUserService(arguments, connection, true) }
    isBound = false
    userService = null
  }

  private fun saveStatus(status: String) {
    preferences.edit().putString(DebugSmsSentResultReceiver.STATUS_KEY, status).commit()
  }

  private val statusPoll = object : Runnable {
    override fun run() {
      val status = preferences.getString(DebugSmsSentResultReceiver.STATUS_KEY, null)
      when (status) {
        "sent" -> statusText.text = getString(R.string.debug_sms_diagnostic_status_sent)
        "failed" -> statusText.text = DebugSmsDiagnosticPresentation.failedStatus(this@DebugSmsDiagnosticActivity, preferences)
        "ambiguous" -> statusText.text = getString(R.string.debug_sms_diagnostic_status_ambiguous)
      }
      if (!preferences.getBoolean(DebugSmsSentResultReceiver.ATTEMPTED_KEY, false) || status == "sending") {
        handler.postDelayed(this, RESULT_POLL_INTERVAL_MS)
      }
    }
  }

  private val ambiguousTimeout = Runnable {
    if (preferences.getString(DebugSmsSentResultReceiver.STATUS_KEY, null) == "sending") {
      saveStatus("ambiguous")
      statusText.text = getString(R.string.debug_sms_diagnostic_status_ambiguous)
    }
  }

  private companion object {
    const val PREPARE_REQUEST_CODE = 9632
    const val SMS_SENT_REQUEST_CODE = 9631
    const val SEND_RESULT_TIMEOUT_MS = 60_000L
    const val RESULT_POLL_INTERVAL_MS = 500L
  }
}
