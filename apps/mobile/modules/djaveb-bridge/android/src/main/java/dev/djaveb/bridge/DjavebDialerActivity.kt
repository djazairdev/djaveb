package dev.djaveb.bridge

import android.Manifest
import android.app.Activity
import android.app.role.RoleManager
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager
import android.text.InputType
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.Spinner
import android.widget.TextView

class DjavebDialerActivity : Activity() {
  private lateinit var number: EditText
  private lateinit var accountPicker: Spinner
  private var accounts: List<PhoneAccountHandle> = emptyList()

  override fun attachBaseContext(newBase: android.content.Context) {
    super.attachBaseContext(NativeLocaleContext.wrap(newBase))
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    render()
    fillFromIntent(intent)
    loadAccounts()
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    fillFromIntent(intent)
  }

  private fun render() {
    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(20), dp(20), dp(20), dp(20))
      setBackgroundColor(0xff0b0d10.toInt())
    }
    root.addView(TextView(this).apply {
      text = getString(R.string.call_control_dialer_title)
      textSize = 24f
      setTextColor(0xfff4f4f5.toInt())
    })
    number = EditText(this).apply {
      hint = getString(R.string.call_control_number_hint)
      inputType = InputType.TYPE_CLASS_PHONE
      textSize = 26f
      isSaveEnabled = false
      setSingleLine(true)
      setTextColor(0xfff4f4f5.toInt())
      setHintTextColor(0xffa1a1aa.toInt())
    }
    root.addView(number, LinearLayout.LayoutParams(-1, dp(64)))
    val keypad = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    listOf("123", "456", "789", "*0#").forEach { row ->
      keypad.addView(LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        row.forEach { digit ->
          addView(Button(this@DjavebDialerActivity).apply {
            text = digit.toString()
            contentDescription = getString(R.string.call_control_key, digit)
            setOnClickListener { number.append(digit.toString()) }
          }, weightedWidth())
        }
      })
    }
    root.addView(keypad)
    accountPicker = Spinner(this).apply {
      contentDescription = getString(R.string.call_control_phone_account)
    }
    root.addView(accountPicker)
    root.addView(Button(this).apply {
      text = getString(R.string.call_control_call)
      setOnClickListener { placeUserCall() }
    })
    root.addView(Button(this).apply {
      text = getString(R.string.call_control_role_continue)
      setOnClickListener { startActivity(Intent(this@DjavebDialerActivity, DjavebRoleConsentActivity::class.java)) }
    })
    if (BuildConfig.DEBUG) {
      root.addView(Button(this).apply {
        text = getString(R.string.call_control_test_title)
        setOnClickListener {
          startActivity(Intent().setClassName(packageName, DEBUG_CALL_TEST_ACTIVITY))
        }
      })
    }
    setContentView(root)
  }

  private fun fillFromIntent(intent: Intent?) {
    if (intent?.action != Intent.ACTION_DIAL) return
    val incoming = intent.data?.schemeSpecificPart.orEmpty()
    if (incoming.isNotBlank()) number.setText(incoming)
  }

  private fun loadAccounts() {
    val telecomManager = getSystemService(TelecomManager::class.java) ?: return
    accounts = try {
      telecomManager.callCapablePhoneAccounts
    } catch (_: SecurityException) {
      emptyList()
    } catch (_: RuntimeException) {
      emptyList()
    }
    val labels = accounts.mapIndexed { index, handle ->
      telecomManager.getPhoneAccount(handle)?.label?.toString()?.takeIf(String::isNotBlank)
        ?: getString(R.string.call_control_account_number, index + 1)
    }
    accountPicker.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_item, labels).also { adapter ->
      adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item)
    }
    val setup = NativeSetupReadiness.inspect(this, false, "unknown")
    val selected = SelectedCallAccountResolver.resolve(this, setup.selectedSimSlot).handle
    val selectedIndex = accounts.indexOf(selected)
    if (selectedIndex >= 0) accountPicker.setSelection(selectedIndex)
  }

  private fun placeUserCall() {
    if (checkSelfPermission(Manifest.permission.CALL_PHONE) != PackageManager.PERMISSION_GRANTED ||
      getSystemService(RoleManager::class.java)?.isRoleHeld(RoleManager.ROLE_DIALER) != true
    ) {
      startActivity(Intent(this, DjavebRoleConsentActivity::class.java))
      return
    }
    val destination = number.text.toString().trim()
    if (destination.isBlank()) {
      number.error = getString(R.string.call_control_number_hint)
      return
    }
    val telecomManager = getSystemService(TelecomManager::class.java) ?: return showFailure()
    val extras = Bundle().apply { accounts.getOrNull(accountPicker.selectedItemPosition)?.let { handle -> putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, handle) } }
    try {
      telecomManager.placeCall(Uri.fromParts("tel", destination, null), extras)
      startActivity(Intent(this, DjavebCallActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: SecurityException) {
      showFailure()
    } catch (_: RuntimeException) {
      showFailure()
    }
  }

  private fun showFailure() {
    android.widget.Toast.makeText(this, R.string.call_control_place_failed, android.widget.Toast.LENGTH_LONG).show()
  }

  private fun weightedWidth() = LinearLayout.LayoutParams(0, dp(64), 1f)

  private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

  private companion object {
    const val DEBUG_CALL_TEST_ACTIVITY = "dev.djaveb.bridge.DebugCallTestActivity"
  }
}
