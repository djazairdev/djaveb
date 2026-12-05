package dev.djaveb.bridge

import android.app.Activity
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.telecom.Call
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

class DjavebCallActivity : Activity() {
  private lateinit var content: LinearLayout
  private val timer = Handler(Looper.getMainLooper())
  private val refresh = { runOnUiThread(::renderCalls) }
  private val clockTick = object : Runnable {
    override fun run() {
      renderCalls()
      timer.postDelayed(this, 1_000)
    }
  }

  override fun attachBaseContext(newBase: android.content.Context) {
    super.attachBaseContext(NativeLocaleContext.wrap(newBase))
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    }
    val scroll = ScrollView(this)
    content = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(20), dp(24), dp(20), dp(24))
      setBackgroundColor(0xff0b0d10.toInt())
    }
    scroll.addView(content)
    setContentView(scroll)
    renderCalls()
  }

  override fun onResume() {
    super.onResume()
    CallControlState.addListener(refresh)
    timer.removeCallbacks(clockTick)
    timer.post(clockTick)
  }

  override fun onPause() {
    CallControlState.removeListener(refresh)
    timer.removeCallbacks(clockTick)
    super.onPause()
  }

  private fun renderCalls() {
    content.removeAllViews()
    content.addView(TextView(this).apply {
      text = getString(R.string.call_control_active_title)
      textSize = 24f
      setTextColor(0xfff4f4f5.toInt())
    })
    val snapshots = CallControlState.snapshots()
    if (snapshots.isEmpty()) {
      content.addView(label(R.string.call_control_no_calls))
      return
    }
    snapshots.forEach { snapshot -> renderCall(snapshot) }
  }

  private fun renderCall(snapshot: CallUiSnapshot) {
    val section = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(16), dp(16), dp(16), dp(16))
      setBackgroundColor(0xff17191e.toInt())
    }
    section.addView(TextView(this).apply {
      text = snapshot.address ?: getString(R.string.call_control_unknown_number)
      textSize = 22f
      setTextColor(0xfff4f4f5.toInt())
    })
    section.addView(label(stateLabel(snapshot.state)))
    if (snapshot.isOwnedAttempt) section.addView(label(R.string.call_control_owned_poc))
    if (snapshot.correlationUnverified) section.addView(label(R.string.call_control_correlation_unverified))
    if (snapshot.callControlQuarantined) section.addView(label(R.string.call_control_test_stop_unconfirmed))
    val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
    if (snapshot.canAnswer) {
      row.addView(button(R.string.call_control_answer) { CallControlState.answer(snapshot.id) }, weighted())
      row.addView(button(R.string.call_control_decline) { CallControlState.reject(snapshot.id) }, weighted())
    } else {
      row.addView(button(R.string.call_control_end) { CallControlState.disconnect(snapshot.id) }, weighted())
      if (snapshot.canHold) {
        row.addView(button(if (snapshot.isHeld) R.string.call_control_resume else R.string.call_control_hold) {
          CallControlState.setHeld(snapshot.id, !snapshot.isHeld)
        }, weighted())
      }
    }
    section.addView(row)
    val actions = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
    actions.addView(button(if (snapshot.isMuted) R.string.call_control_unmute else R.string.call_control_mute) {
      CallControlState.setMuted(!snapshot.isMuted)
    }, weighted())
    routeButton(snapshot, CallAudioRoute.ROUTE_EARPIECE, R.string.call_control_earpiece, actions)
    routeButton(snapshot, CallAudioRoute.ROUTE_SPEAKER, R.string.call_control_speaker, actions)
    routeButton(snapshot, CallAudioRoute.ROUTE_BLUETOOTH, R.string.call_control_bluetooth, actions)
    routeButton(snapshot, CallAudioRoute.ROUTE_WIRED_HEADSET, R.string.call_control_headset, actions)
    section.addView(actions)
    val conference = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
    if (snapshot.canMerge) conference.addView(button(R.string.call_control_merge) { CallControlState.merge(snapshot.id) }, weighted())
    if (snapshot.canSwap) conference.addView(button(R.string.call_control_swap) { CallControlState.swap(snapshot.id) }, weighted())
    if (snapshot.canSeparate) conference.addView(button(R.string.call_control_separate) { CallControlState.separate(snapshot.id) }, weighted())
    if (conference.childCount > 0) section.addView(conference)
    if (snapshot.state == Call.STATE_ACTIVE) section.addView(dtmfKeypad(snapshot.id))
    content.addView(section, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(18) })
  }

  private fun dtmfKeypad(callId: String): View = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL
    listOf("123", "456", "789", "*0#").forEach { keys ->
      addView(LinearLayout(this@DjavebCallActivity).apply {
        orientation = LinearLayout.HORIZONTAL
        keys.forEach { key ->
          addView(button(getString(R.string.call_control_key, key)) {
            CallControlState.playDtmf(callId, key)
            timer.postDelayed({ CallControlState.stopDtmf(callId) }, DTMF_TONE_MS)
          }, weighted())
        }
      })
    }
  }

  private fun routeButton(snapshot: CallUiSnapshot, route: Int, label: Int, row: LinearLayout) {
    if (snapshot.supportedAudioRoutes and route == 0) return
    row.addView(button(label) { CallControlState.setAudioRoute(route) }, weighted())
  }

  private fun stateLabel(state: Int): Int = when (state) {
    Call.STATE_NEW -> R.string.call_control_state_new
    Call.STATE_CONNECTING -> R.string.call_control_state_connecting
    Call.STATE_DIALING -> R.string.call_control_state_dialing
    Call.STATE_RINGING -> R.string.call_control_state_ringing
    Call.STATE_ACTIVE -> R.string.call_control_state_active
    Call.STATE_HOLDING -> R.string.call_control_state_holding
    Call.STATE_DISCONNECTING -> R.string.call_control_state_disconnecting
    Call.STATE_DISCONNECTED -> R.string.call_control_state_disconnected
    else -> R.string.call_control_state_connecting
  }

  private fun label(resourceId: Int) = TextView(this).apply {
    text = getString(resourceId)
    textSize = 16f
    setTextColor(0xffd4d4d8.toInt())
    setPadding(0, dp(8), 0, dp(12))
  }

  private fun button(label: Int, action: () -> Unit) = Button(this).apply {
    text = getString(label)
    setOnClickListener { action() }
  }

  private fun button(label: String, action: () -> Unit) = Button(this).apply {
    text = label
    setOnClickListener { action() }
  }

  private fun weighted() = LinearLayout.LayoutParams(0, dp(56), 1f)

  private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

  private object CallAudioRoute {
    const val ROUTE_EARPIECE = 1
    const val ROUTE_BLUETOOTH = 2
    const val ROUTE_WIRED_HEADSET = 4
    const val ROUTE_SPEAKER = 8
  }

  private companion object {
    const val DTMF_TONE_MS = 150L
  }
}
