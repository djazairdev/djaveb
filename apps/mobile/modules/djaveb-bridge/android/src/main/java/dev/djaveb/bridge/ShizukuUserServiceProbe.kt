package dev.djaveb.bridge

import android.content.ComponentName
import android.content.Context
import android.content.ServiceConnection
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import rikka.shizuku.Shizuku
import java.util.concurrent.Executors

internal data class ShizukuUserServiceProbeResult(
  val status: String,
  val observedUid: Int?,
  val cleanup: String,
) {
  fun toBridgeMap(): Map<String, Any> = buildMap {
    put("status", status)
    observedUid?.let { uid -> put("observedUid", uid) }
    put("cleanup", cleanup)
  }
}

internal class ShizukuUserServiceProbe(
  private val context: Context,
  private val onInvalidated: () -> Unit,
) {
  private val handler = Handler(Looper.getMainLooper())
  private val executor = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "djaveb-shizuku-identity").apply { isDaemon = true }
  }
  private var activeProbe: ActiveProbe? = null

  fun verify(onResult: (ShizukuUserServiceProbeResult) -> Unit) {
    handler.post { startProbe(onResult) }
  }

  fun dispose() {
    handler.post {
      val request = activeProbe ?: return@post
      request.finalStatus = "cancelled"
      beginCleanup(request)
    }
    executor.shutdownNow()
  }

  fun cancel() {
    handler.post {
      val request = activeProbe ?: return@post
      request.finalStatus = "cancelled"
      beginCleanup(request)
    }
  }

  fun onShizukuBinderDied() {
    handler.post {
      val request = activeProbe ?: return@post
      request.finalStatus = "service_died"
      beginCleanup(request)
    }
  }

  private fun startProbe(onResult: (ShizukuUserServiceProbeResult) -> Unit) {
    if (activeProbe != null) {
      onResult(ShizukuUserServiceProbeResult("busy", null, "not_started"))
      return
    }
    if (!isShizukuBinderAlive()) {
      onResult(ShizukuUserServiceProbeResult("service_not_running", null, "not_started"))
      return
    }
    if (!isShizukuPermissionGranted()) {
      onResult(ShizukuUserServiceProbeResult("access_required", null, "not_started"))
      return
    }

    val arguments = ShizukuIdentityUserServiceArguments.create(
      ComponentName(context, ShizukuIdentityUserService::class.java),
    )
    val request = ActiveProbe(arguments, onResult)
    request.connection = object : ServiceConnection {
      override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
        if (service == null) {
          request.finalStatus = "service_error"
          beginCleanup(request)
        } else {
          readUserServiceIdentity(request, service)
        }
      }

      override fun onServiceDisconnected(name: ComponentName?) {
        onServiceDisconnected(request)
      }

      override fun onBindingDied(name: ComponentName?) {
        onServiceDisconnected(request)
      }

      override fun onNullBinding(name: ComponentName?) {
        request.finalStatus = "service_error"
        beginCleanup(request)
      }
    }
    activeProbe = request
    request.operationTimeout = Runnable {
      if (activeProbe === request && !request.cleanupStarted) {
        request.finalStatus = "timeout"
        beginCleanup(request)
      }
    }
    handler.postDelayed(requireNotNull(request.operationTimeout), OPERATION_TIMEOUT_MS)
    request.bindRequested = true
    try {
      Shizuku.bindUserService(arguments, request.connection)
    } catch (_: RuntimeException) {
      request.bindRequested = false
      request.finalStatus = "service_error"
      complete(request, "not_started")
    }
  }

  private fun readUserServiceIdentity(request: ActiveProbe, binder: IBinder) {
    if (activeProbe !== request) {
      removeUserService(request)
      return
    }
    if (request.cleanupStarted) return
    try {
      executor.execute {
        val identity = runCatching {
          val remote = IShizukuIdentityUserService.Stub.asInterface(binder)
            ?: throw IllegalStateException("The Shizuku user service returned no interface.")
          remote.getUserServiceUid()
        }
        val binderAlive = isShizukuBinderAlive()
        val permissionGranted = binderAlive && isShizukuPermissionGranted()
        handler.post {
          if (activeProbe !== request || request.cleanupStarted) return@post
          val uid = identity.getOrNull()
          request.observedUid = uid
          request.finalStatus = ShizukuProbeOutcome.identityStatus(
            binderAlive,
            permissionGranted,
            if (identity.isSuccess) uid else null,
          )
          beginCleanup(request)
        }
      }
    } catch (_: RuntimeException) {
      request.finalStatus = "cancelled"
      beginCleanup(request)
    }
  }

  private fun onServiceDisconnected(request: ActiveProbe) {
    if (activeProbe !== request) return
    if (request.cleanupStarted) {
      complete(request, "confirmed")
    } else {
      onInvalidated()
      request.finalStatus = "service_died"
      complete(request, "confirmed")
    }
  }

  private fun beginCleanup(request: ActiveProbe) {
    if (request.cleanupStarted) return
    request.cleanupStarted = true
    request.operationTimeout?.let(handler::removeCallbacks)
    request.cleanupTimeout = Runnable {
      if (activeProbe === request) {
        complete(request, "failed")
      }
    }
    handler.postDelayed(requireNotNull(request.cleanupTimeout), CLEANUP_TIMEOUT_MS)
    if (!request.bindRequested) {
      complete(request, "not_started")
      return
    }
    removeUserService(request)
  }

  private fun removeUserService(request: ActiveProbe) {
    try {
      Shizuku.unbindUserService(request.arguments, request.connection, true)
    } catch (_: RuntimeException) {
      complete(request, "failed")
    }
  }

  private fun complete(request: ActiveProbe, cleanup: String) {
    if (activeProbe !== request) return
    request.cleanupTimeout?.let(handler::removeCallbacks)
    request.operationTimeout?.let(handler::removeCallbacks)
    activeProbe = null
    val status = ShizukuProbeOutcome.finalStatus(request.finalStatus, cleanup)
    request.onResult(ShizukuUserServiceProbeResult(status, request.observedUid, cleanup))
  }

  private fun isShizukuBinderAlive() = runCatching { Shizuku.pingBinder() }.getOrDefault(false)

  private fun isShizukuPermissionGranted() = runCatching {
    Shizuku.checkSelfPermission() == android.content.pm.PackageManager.PERMISSION_GRANTED
  }.getOrDefault(false)

  private inner class ActiveProbe(
    val arguments: Shizuku.UserServiceArgs,
    val onResult: (ShizukuUserServiceProbeResult) -> Unit,
  ) {
    lateinit var connection: ServiceConnection
    var finalStatus = "service_error"
    var observedUid: Int? = null
    var bindRequested = false
    var cleanupStarted = false
    var operationTimeout: Runnable? = null
    var cleanupTimeout: Runnable? = null
  }

  private companion object {
    const val OPERATION_TIMEOUT_MS = 8000L
    const val CLEANUP_TIMEOUT_MS = 2000L
  }
}
