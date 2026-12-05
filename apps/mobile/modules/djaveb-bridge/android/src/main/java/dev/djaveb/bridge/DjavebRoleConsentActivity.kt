package dev.djaveb.bridge

import android.Manifest
import android.app.Activity
import android.app.NotificationManager
import android.app.role.RoleManager
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.net.Uri
import android.provider.Settings
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

class DjavebRoleConsentActivity : Activity() {
  private lateinit var message: TextView

  override fun attachBaseContext(newBase: android.content.Context) {
    super.attachBaseContext(NativeLocaleContext.wrap(newBase))
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    render()
  }

  override fun onResume() {
    super.onResume()
    if (::message.isInitialized && Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && !hasFullScreenCallUi()) {
      message.setText(R.string.call_control_full_screen_permission)
    }
  }

  override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    if (requestCode != CALL_PERMISSION_REQUEST) return
    if (grantResults.firstOrNull() != PackageManager.PERMISSION_GRANTED) {
      message.setText(R.string.call_control_permission_denied)
      return
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      permissions.contains(Manifest.permission.POST_NOTIFICATIONS) &&
      grantResults.getOrNull(permissions.indexOf(Manifest.permission.POST_NOTIFICATIONS)) != PackageManager.PERMISSION_GRANTED
    ) {
      message.setText(R.string.call_control_notifications_denied)
      return
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && !hasFullScreenCallUi()) {
      message.setText(R.string.call_control_full_screen_permission)
      startActivity(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.fromParts("package", packageName, null)))
      return
    }
    requestDialerRole()
  }

  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    super.onActivityResult(requestCode, resultCode, data)
    if (requestCode != DIALER_ROLE_REQUEST) return
    val roleManager = getSystemService(RoleManager::class.java)
    message.setText(
      if (roleManager?.isRoleHeld(RoleManager.ROLE_DIALER) == true) {
        R.string.call_control_role_granted
      } else {
        R.string.call_control_role_denied
      },
    )
  }

  private fun render() {
    val container = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(dp(24), dp(28), dp(24), dp(24))
    }
    container.addView(TextView(this).apply {
      text = getString(R.string.call_control_role_title)
      textSize = 24f
      setTextColor(0xfff4f4f5.toInt())
    })
    container.addView(TextView(this).apply {
      text = getString(R.string.call_control_role_body)
      textSize = 16f
      setTextColor(0xffd4d4d8.toInt())
      setPadding(0, dp(16), 0, dp(24))
    })
    message = TextView(this).apply {
      textSize = 14f
      setTextColor(0xffc4b5fd.toInt())
      setPadding(0, 0, 0, dp(16))
    }
    container.addView(message)
    container.addView(Button(this).apply {
      text = getString(R.string.call_control_role_continue)
      setOnClickListener { requestPermissionsAndRole() }
    })
    container.addView(Button(this).apply {
      text = getString(R.string.call_control_role_cancel)
      setOnClickListener { finish() }
    })
    window.decorView.setBackgroundColor(0xff0b0d10.toInt())
    setContentView(container)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) message.setText(R.string.call_control_role_unavailable)
  }

  private fun requestPermissionsAndRole() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      message.setText(R.string.call_control_role_unavailable)
      return
    }
    val roleManager = getSystemService(RoleManager::class.java)
    if (roleManager?.isRoleAvailable(RoleManager.ROLE_DIALER) != true) {
      message.setText(R.string.call_control_role_unavailable)
      return
    }
    if (checkSelfPermission(Manifest.permission.CALL_PHONE) != PackageManager.PERMISSION_GRANTED) {
      message.setText(R.string.call_control_call_permission)
      requestPermissions(requiredPermissions(), CALL_PERMISSION_REQUEST)
      return
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
      message.setText(R.string.call_control_notifications_permission)
      requestPermissions(requiredPermissions(), CALL_PERMISSION_REQUEST)
      return
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && !hasFullScreenCallUi()) {
      message.setText(R.string.call_control_full_screen_permission)
      startActivity(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.fromParts("package", packageName, null)))
      return
    }
    requestDialerRole()
  }

  private fun requestDialerRole() {
    val roleManager = getSystemService(RoleManager::class.java) ?: return
    if (roleManager.isRoleHeld(RoleManager.ROLE_DIALER)) {
      message.setText(R.string.call_control_role_granted)
      return
    }
    startActivityForResult(roleManager.createRequestRoleIntent(RoleManager.ROLE_DIALER), DIALER_ROLE_REQUEST)
  }

  private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

  private fun requiredPermissions() = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
    arrayOf(Manifest.permission.CALL_PHONE, Manifest.permission.POST_NOTIFICATIONS)
  } else {
    arrayOf(Manifest.permission.CALL_PHONE)
  }

  private fun hasFullScreenCallUi(): Boolean = getSystemService(NotificationManager::class.java)?.canUseFullScreenIntent() == true

  private companion object {
    const val CALL_PERMISSION_REQUEST = 2801
    const val DIALER_ROLE_REQUEST = 2802
  }
}
