package dev.djaveb.bridge

import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import org.json.JSONObject
import kotlin.math.min

internal class ManagedGatewayService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private lateinit var credentialStore: GatewayCredentialStore
  private lateinit var ledger: GatewayJobLedger
  private lateinit var callLedger: GatewayCallLedger
  private lateinit var callDispatcher: GatewayCallDispatcher
  private var configuration: GatewayConfiguration? = null
  private var gatewaySocket: GatewayControlSocket? = null
  private var connectionGeneration = 0
  private var heartbeatSequence = 0L
  private var reconnectAttempts = 0
  private var reconnectScheduled = false
  private var active = false
  private val debugLoggingEnabled by lazy { GatewayDebugLog.isEnabled(this) }

  override fun onCreate() {
    super.onCreate()
    GatewayDebugLog.debug(debugLoggingEnabled, "gateway_service_created")
    isRunning = true
    currentInstance = this
    credentialStore = GatewayCredentialStore(this)
    ledger = GatewayJobLedger(this)
    callLedger = GatewayCallLedger(this)
    callDispatcher = GatewayCallDispatcher(
      store = callLedger,
      controllerProvider = { M21CallControllerBinding.controller },
      clockMs = System::currentTimeMillis,
      debugLoggingEnabled = debugLoggingEnabled,
      onReportReady = { handler.post { flushCallReports() } },
    )
    M21CallControllerBinding.lifecycleSink = callDispatcher
    configuration = credentialStore.read()
    GatewayForegroundNotification.promote(this, NOTIFICATION_ID, configuration)
    active = true
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_STOP -> stopGateway()
      ACTION_SYNC_RECEIPTS -> flushReceipts()
      else -> startGateway()
    }
    return if (active) START_STICKY else START_NOT_STICKY
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onDestroy() {
    active = false
    isRunning = false
    isConnected = false
    currentInstance = null
    connectionGeneration += 1
    handler.removeCallbacksAndMessages(null)
    gatewaySocket?.close()
    gatewaySocket = null
    if (M21CallControllerBinding.lifecycleSink === callDispatcher) M21CallControllerBinding.lifecycleSink = null
    ledger.close()
    callLedger.close()
    super.onDestroy()
  }

  private fun startGateway() {
    GatewayDebugLog.debug(debugLoggingEnabled, "gateway_start_requested")
    if (stopRequested) {
      stopGateway()
      return
    }
    if (!GatewayReadiness.inspect(this).canRunForegroundService) {
      GatewayDebugLog.debug(debugLoggingEnabled, "gateway_start_blocked readiness_not_ready")
      stopGateway()
      return
    }
    configuration = credentialStore.read()
    if (configuration == null) {
      GatewayDebugLog.debug(debugLoggingEnabled, "gateway_start_blocked configuration_unavailable")
      stopGateway()
      return
    }
    ledger.recoverUnfinished(System.currentTimeMillis())
    callLedger.recoverUnfinished()
    scheduleRecovery()
    connect()
  }

  private fun stopGateway() {
    active = false
    isRunning = false
    isConnected = false
    connectionGeneration += 1
    handler.removeCallbacksAndMessages(null)
    gatewaySocket?.close()
    gatewaySocket = null
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  private fun connect() {
    if (!active || stopRequested) {
      stopGateway()
      return
    }
    if (!GatewayReadiness.inspect(this).canRunForegroundService) {
      val event = if (reconnectAttempts > 0) {
        "gateway_reconnect_stopped readiness_not_ready"
      } else {
        "gateway_connect_blocked readiness_not_ready"
      }
      GatewayDebugLog.debug(debugLoggingEnabled, event)
      stopGateway()
      return
    }
    val stored = configuration ?: credentialStore.read() ?: run {
      val event = if (reconnectAttempts > 0) {
        "gateway_reconnect_stopped configuration_unavailable"
      } else {
        "gateway_connect_blocked configuration_unavailable"
      }
      GatewayDebugLog.debug(debugLoggingEnabled, event)
      stopGateway()
      return
    }
    configuration = stored
    reconnectScheduled = false
    val generation = ++connectionGeneration
    val socket = GatewayControlSocket(
      configuration = stored,
      debugLoggingEnabled = debugLoggingEnabled,
      onOpen = { handler.post { onSocketOpened(generation) } },
      onClosed = { handler.post { onSocketClosed(generation) } },
      onMessage = { message -> handler.post { onSocketMessage(generation, message) } },
    )
    gatewaySocket = socket
    try {
      socket.connect()
    } catch (exception: RuntimeException) {
      GatewayDebugLog.socketFailure(debugLoggingEnabled, exception, null)
      onSocketClosed(generation)
    }
  }

  private fun onSocketOpened(generation: Int) {
    if (!active || stopRequested || generation != connectionGeneration) return
    reconnectAttempts = 0
    heartbeatSequence = 0
    isConnected = true
    GatewayDebugLog.debug(debugLoggingEnabled, "gateway_connected")
    updateNotification(true)
    callDispatcher.onConnectionOpened()
    sendHeartbeat()
  }

  private fun onSocketClosed(generation: Int) {
    if (!active || stopRequested || generation != connectionGeneration || reconnectScheduled) return
    callDispatcher.onConnectionClosed()
    isConnected = false
    GatewayDebugLog.debug(debugLoggingEnabled, "gateway_disconnected")
    updateNotification(false)
    handler.removeCallbacks(heartbeatTask)
    gatewaySocket?.close()
    gatewaySocket = null
    reconnectScheduled = true
    val delay = min(MAX_RECONNECT_DELAY_MS, INITIAL_RECONNECT_DELAY_MS shl min(reconnectAttempts, 5))
    reconnectAttempts += 1
    GatewayDebugLog.reconnectScheduled(debugLoggingEnabled, reconnectAttempts, delay)
    handler.postDelayed({
      reconnectScheduled = false
      connect()
    }, delay)
  }

  private fun onSocketMessage(generation: Int, message: String) {
    if (!active || stopRequested || generation != connectionGeneration) return
    val envelope = runCatching { JSONObject(message) }.getOrNull() ?: return
    when (envelope.optString("type")) {
      "sms_send" -> GatewaySmsDispatcher(this, ledger) { flushReceipts() }.receive(message)
      "heartbeat_ack" -> flushReceipts()
      "call_command" -> receiveCallCommand(message)
      "call_ack_ack", "call_lifecycle_ack" -> {
        if (callDispatcher.receiveReceipt(message)) flushCallReports()
      }
      "call_readiness_ack" -> GatewayDebugLog.debug(debugLoggingEnabled, "call_readiness_acknowledged")
      "sms_receipt_ack" -> {
        val jobId = envelope.optString("jobId").takeIf(GatewaySmsPolicy::isValidJobId)
        if (jobId != null && envelope.opt("accepted") is Boolean) {
          ledger.acknowledge(jobId)
          flushReceipts()
        }
      }
    }
  }

  private fun sendHeartbeat() {
    if (configuration == null) return
    val readiness = GatewayReadiness.inspect(this)
    val sequence = heartbeatSequence++
    val socket = gatewaySocket ?: return
    val report = JSONObject()
      .put("type", "sms_readiness")
      .put("sequence", sequence)
      .put("simSlotIndex", readiness.slotIndex)
      .put("carrierLabel", readiness.carrierLabel)
      .put("sendSmsPermission", readiness.sendSmsPermission)
      .put("selectedSubscriptionActive", readiness.selectedSubscriptionActive)
      .toString()
    val heartbeat = JSONObject().put("type", "heartbeat").put("sequence", sequence).toString()
    if (!socket.send(report) || !socket.send(heartbeat)) {
      GatewayDebugLog.debug(debugLoggingEnabled, "gateway_heartbeat_send_failed")
      onSocketClosed(connectionGeneration)
      return
    }
    val callInputs = currentCallReadinessInputs()
    callDispatcher.onReadinessTick(callInputs)
    val callReadiness = JSONObject(GatewayCallPolicy.callReadinessFields(sequence, callInputsWithFreshQuarantine(callInputs))).toString()
    if (!socket.send(callReadiness)) {
      GatewayDebugLog.debug(debugLoggingEnabled, "gateway_heartbeat_send_failed")
      onSocketClosed(connectionGeneration)
      return
    }
    if (!readiness.canRunForegroundService) {
      stopGateway()
      return
    }
    flushReceipts()
    flushCallReports()
    handler.removeCallbacks(heartbeatTask)
    handler.postDelayed(heartbeatTask, HEARTBEAT_INTERVAL_MS)
  }

  private fun receiveCallCommand(message: String) {
    when (val result = callDispatcher.receive(message, currentCallReadinessInputs())) {
      is GatewayCallHandleResult.ImmediateReject -> sendCallFieldsBestEffort(result.fields)
      is GatewayCallHandleResult.Stored, is GatewayCallHandleResult.Duplicate -> flushCallReports()
      GatewayCallHandleResult.Dropped -> {}
    }
  }

  private fun flushCallReports() {
    val socket = gatewaySocket ?: return
    for (fields in callDispatcher.pendingReportFields()) {
      val message = JSONObject(fields).toString()
      if (message.length > GatewayCallPolicy.MAX_MESSAGE_LENGTH) {
        GatewayDebugLog.debug(debugLoggingEnabled, "call_report_oversize_dropped")
        continue
      }
      if (!socket.send(message)) {
        onSocketClosed(connectionGeneration)
        return
      }
    }
  }

  private fun sendCallFieldsBestEffort(fields: Map<String, Any?>) {
    val socket = gatewaySocket ?: return
    val message = JSONObject(fields).toString()
    if (message.length > GatewayCallPolicy.MAX_MESSAGE_LENGTH) {
      GatewayDebugLog.debug(debugLoggingEnabled, "call_report_oversize_dropped")
      return
    }
    socket.send(message)
  }

  private fun currentCallReadinessInputs(): GatewayCallReadinessInputs =
    GatewayCallReadiness.inspect(this, M21CallControllerBinding.controller, callLedger.isQuarantined())

  private fun callInputsWithFreshQuarantine(inputs: GatewayCallReadinessInputs): GatewayCallReadinessInputs =
    inputs.copy(quarantined = callLedger.isQuarantined())

  private val heartbeatTask = Runnable { sendHeartbeat() }

  private fun flushReceipts() {
    val socket = gatewaySocket ?: return
    for (receipt in ledger.pendingReceipts()) {
      val message = JSONObject()
        .put("type", "sms_receipt")
        .put("jobId", receipt.jobId)
        .put("result", receipt.result)
        .toString()
      if (!socket.send(message)) {
        onSocketClosed(connectionGeneration)
        return
      }
    }
  }

  private fun scheduleRecovery() {
    handler.postDelayed({
      if (!active) return@postDelayed
      ledger.recoverUnfinished(System.currentTimeMillis())
      flushReceipts()
      scheduleRecovery()
    }, RECOVERY_INTERVAL_MS)
  }

  private fun updateNotification(connected: Boolean) {
    GatewayForegroundNotification.update(this, NOTIFICATION_ID, configuration, connected)
  }

  companion object {
    const val ACTION_STOP = "dev.djaveb.bridge.gateway.STOP"
    const val ACTION_SYNC_RECEIPTS = "dev.djaveb.bridge.gateway.SYNC_RECEIPTS"
    private const val NOTIFICATION_ID = 5201
    private const val INITIAL_RECONNECT_DELAY_MS = 2_000L
    private const val MAX_RECONNECT_DELAY_MS = 60_000L
    private const val HEARTBEAT_INTERVAL_MS = 20_000L
    private const val RECOVERY_INTERVAL_MS = 15_000L
    @Volatile var isRunning = false
      private set
    @Volatile var isConnected = false
      private set
    @Volatile private var stopRequested = false
    @Volatile private var currentInstance: ManagedGatewayService? = null

    fun start(context: Context) {
      stopRequested = false
      val intent = Intent(context, ManagedGatewayService::class.java)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
    }

    fun stop(context: Context) {
      stopRequested = true
      isRunning = false
      isConnected = false
      val instance = currentInstance
      if (instance == null) {
        context.startService(Intent(context, ManagedGatewayService::class.java).setAction(ACTION_STOP))
      } else {
        instance.handler.post { instance.stopGateway() }
      }
    }

    fun stopAndForget(context: Context, onStopped: () -> Unit) {
      stopRequested = true
      isRunning = false
      isConnected = false
      val instance = currentInstance
      if (instance == null) {
        onStopped()
      } else {
        instance.handler.post {
          instance.stopGateway()
          onStopped()
        }
      }
    }

    fun requestReceiptSync() {
      if (isRunning) currentInstance?.let { instance ->
        instance.handler.post { instance.flushReceipts() }
      }
    }

    fun reconcileCallQuarantine(onResult: (Boolean) -> Unit) {
      val instance = currentInstance
      if (instance == null) {
        onResult(false)
      } else {
        instance.handler.post { onResult(instance.callDispatcher.reconcile()) }
      }
    }
  }
}
