package dev.djaveb.bridge

import android.content.Context
import android.os.PowerManager

internal object CallAttemptWakeLock {
  private var applicationContext: Context? = null
  private var wakeLock: PowerManager.WakeLock? = null

  fun attach(context: Context) {
    applicationContext = context.applicationContext
  }

  fun acquire(): Boolean {
    if (wakeLock?.isHeld == true) return true
    return try {
      val manager = applicationContext?.getSystemService(PowerManager::class.java) ?: return false
      wakeLock = manager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, WAKE_LOCK_TAG).also { it.acquire() }
      wakeLock?.isHeld == true
    } catch (_: RuntimeException) {
      false
    }
  }

  fun isHeld(): Boolean = wakeLock?.isHeld == true

  fun release() {
    if (wakeLock?.isHeld == true) wakeLock?.release()
    wakeLock = null
  }

  private const val WAKE_LOCK_TAG = "dev.djaveb:call-watchdog"
}
