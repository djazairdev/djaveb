package dev.djaveb.bridge

import android.app.Activity
import android.app.AlertDialog
import android.os.Bundle
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.Gravity
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView

class DebugCallTestActivity : Activity() {
  private lateinit var number: EditText
  private lateinit var readiness: TextView
  private lateinit var startButton: Button
  private lateinit var ownerAcknowledgment: CheckBox

  override fun attachBaseContext(newBase: android.content.Context) {
    super.attachBaseContext(NativeLocaleContext.wrap(newBase))
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    render()
    refreshReadiness()
  }

  override fun onResume() {
    super.onResume()
    if (::readiness.isInitialized) refreshReadiness()
  }

  private fun render() {
    val content = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(dp(24), dp(24), dp(24), dp(24))
      setBackgroundColor(0xff0b0d10.toInt())
    }
    content.addView(TextView(this).apply {
      text = getString(R.string.call_control_test_title)
      textSize = 24f
      setTextColor(0xfff4f4f5.toInt())
    })
    content.addView(TextView(this).apply {
      text = getString(R.string.call_control_test_body)
      textSize = 16f
      setTextColor(0xffd4d4d8.toInt())
      setPadding(0, dp(16), 0, dp(20))
    })
    number = EditText(this).apply {
      hint = getString(R.string.call_control_number_hint)
      contentDescription = getString(R.string.call_control_number_hint)
      inputType = InputType.TYPE_CLASS_PHONE
      isSaveEnabled = false
      setSingleLine(true)
      textSize = 22f
      setTextColor(0xfff4f4f5.toInt())
      setHintTextColor(0xffa1a1aa.toInt())
    }
    content.addView(number, LinearLayout.LayoutParams(-1, dp(64)))
    number.addTextChangedListener(object : TextWatcher {
      override fun beforeTextChanged(text: CharSequence?, start: Int, count: Int, after: Int) = Unit
      override fun onTextChanged(text: CharSequence?, start: Int, before: Int, count: Int) = Unit
      override fun afterTextChanged(text: Editable?) {
        if (::ownerAcknowledgment.isInitialized) ownerAcknowledgment.isChecked = false
      }
    })
    ownerAcknowledgment = CheckBox(this).apply {
      text = getString(R.string.call_control_test_owner_acknowledgment)
      setTextColor(0xffd4d4d8.toInt())
      isSaveEnabled = false
      setOnCheckedChangeListener { _, _ -> refreshReadiness() }
    }
    content.addView(ownerAcknowledgment)
    readiness = TextView(this).apply {
      textSize = 14f
      setTextColor(0xffc4b5fd.toInt())
      setPadding(0, dp(12), 0, dp(12))
    }
    content.addView(readiness)
    startButton = Button(this).apply {
      text = getString(R.string.call_control_test_action)
      setOnClickListener { confirmAndPlace() }
    }
    content.addView(startButton)
    content.addView(Button(this).apply {
      text = getString(R.string.call_control_role_continue)
      setOnClickListener { startActivity(android.content.Intent(this@DebugCallTestActivity, DjavebRoleConsentActivity::class.java)) }
    })
    setContentView(content)
  }

  private fun refreshReadiness() {
    val state = CallControlReadiness.inspect(this)
    startButton.isEnabled = state.canStartApprovedAttempt && ownerAcknowledgment.isChecked
    readiness.setText(if (state.canStartApprovedAttempt) R.string.call_control_test_ready else R.string.call_control_test_not_ready)
  }

  private fun confirmAndPlace() {
    if (!ownerAcknowledgment.isChecked) {
      ownerAcknowledgment.error = getString(R.string.call_control_test_owner_acknowledgment_required)
      return
    }
    val destination = android.telephony.PhoneNumberUtils.stripSeparators(number.text.toString().trim())
    if (!android.telephony.PhoneNumberUtils.isGlobalPhoneNumber(destination)) {
      number.error = getString(R.string.call_control_reason_invalid_number)
      return
    }
    val readinessState = CallControlReadiness.inspect(this)
    if (!readinessState.canStartApprovedAttempt) {
      refreshReadiness()
      return
    }
    if (!ownerAcknowledgment.isChecked) return
    AlertDialog.Builder(this)
      .setTitle(R.string.call_control_test_confirm_title)
      .setMessage(getString(R.string.call_control_test_confirm_body, destination))
      .setNegativeButton(R.string.call_control_role_cancel, null)
      .setPositiveButton(R.string.call_control_test_action) { _, _ ->
        val ownerConfirmed = ownerAcknowledgment.isChecked
        dispatch(destination, java.util.UUID.randomUUID().toString(), ownerConfirmed, true)
      }
      .show()
  }

  private fun dispatch(destination: String, authorizationId: String, ownerAcknowledged: Boolean, finalConfirmationAccepted: Boolean) {
    startButton.isEnabled = false
    when (val result = CallAttemptDispatcher.placeCall(this, destination, authorizationId, ownerAcknowledged, finalConfirmationAccepted)) {
      CallDispatchResult.Accepted -> {
        readiness.setText(R.string.call_control_test_dispatching)
        startActivity(android.content.Intent(this, DjavebCallActivity::class.java))
      }
      is CallDispatchResult.Rejected -> {
        readiness.text = getString(R.string.call_control_test_rejected, getString(reasonResource(result.reason)))
        refreshReadiness()
      }
    }
  }

  private fun reasonResource(reason: String) = when (reason) {
    "invalid_number" -> R.string.call_control_reason_invalid_number
    "debug_test_only" -> R.string.call_control_reason_debug_test_only
    "dialer_role_unavailable" -> R.string.call_control_reason_dialer_role_unavailable
    "dialer_role_required" -> R.string.call_control_reason_dialer_role_required
    "call_permission_required" -> R.string.call_control_reason_call_permission_required
    "approved_sim_required" -> R.string.call_control_reason_approved_sim_required
    "approved_carrier_required" -> R.string.call_control_reason_approved_carrier_required
    "selected_sim_unavailable", "selected_sim_selected_sim_unavailable" -> R.string.call_control_reason_selected_sim_unavailable
    "selected_sim_permission_denied" -> R.string.call_control_reason_selected_sim_permission_denied
    "selected_sim_not_checkable" -> R.string.call_control_reason_selected_sim_not_checkable
    "selected_sim_no_match" -> R.string.call_control_reason_selected_sim_no_match
    "selected_sim_ambiguous" -> R.string.call_control_reason_selected_sim_ambiguous
    "call_already_active" -> R.string.call_control_reason_call_already_active
    "call_state_not_checkable" -> R.string.call_control_reason_call_state_not_checkable
    "full_screen_call_ui_unavailable" -> R.string.call_control_reason_full_screen_call_ui_unavailable
    "in_call_service_declaration_invalid" -> R.string.call_control_reason_in_call_service_declaration_invalid
    "notifications_permission_required" -> R.string.call_control_reason_notifications_permission_required
    "one_shot_attempt_already_used" -> R.string.call_control_reason_one_shot_attempt_already_used
    "attempt_ledger_unavailable" -> R.string.call_control_reason_attempt_ledger_unavailable
    "emergency_number_blocked" -> R.string.call_control_reason_emergency_number_blocked
    "attempt_ledger_conflict" -> R.string.call_control_reason_attempt_ledger_conflict
    "call_dispatch_denied" -> R.string.call_control_reason_call_dispatch_denied
    "call_dispatch_uncertain" -> R.string.call_control_reason_call_dispatch_uncertain
    "local_watchdog_unavailable" -> R.string.call_control_reason_local_watchdog_unavailable
    "call_state_permission_denied" -> R.string.call_control_reason_call_state_permission_denied
    "telecom_unavailable" -> R.string.call_control_reason_telecom_unavailable
    else -> R.string.call_control_reason_call_preflight_failed
  }

  private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()
}
