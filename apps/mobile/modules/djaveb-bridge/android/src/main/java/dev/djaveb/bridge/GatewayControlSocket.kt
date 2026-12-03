package dev.djaveb.bridge

import android.net.Uri
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.util.concurrent.TimeUnit

internal class GatewayControlSocket(
  private val configuration: GatewayConfiguration,
  private val onOpen: () -> Unit,
  private val onClosed: () -> Unit,
  private val onMessage: (String) -> Unit,
) {
  private val client = OkHttpClient.Builder()
    .pingInterval(30, TimeUnit.SECONDS)
    .build()
  private var socket: WebSocket? = null

  fun connect() {
    val request = Request.Builder()
      .url(controlUrl(configuration.apiBaseUrl))
      .header("Authorization", "Bearer ${configuration.deviceToken}")
      .build()
    socket = client.newWebSocket(request, listener)
  }

  fun send(message: String): Boolean = socket?.send(message) == true

  fun close() {
    socket?.close(1000, "Gateway stopped by owner.")
    socket = null
    client.dispatcher.cancelAll()
    client.connectionPool.evictAll()
  }

  private val listener = object : WebSocketListener() {
    override fun onOpen(webSocket: WebSocket, response: Response) {
      onOpen()
    }

    override fun onMessage(webSocket: WebSocket, text: String) {
      if (text.length <= MAX_MESSAGE_LENGTH) onMessage(text)
    }

    override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
      onClosed()
    }

    override fun onFailure(webSocket: WebSocket, throwable: Throwable, response: Response?) {
      onClosed()
    }
  }

  private fun controlUrl(apiBaseUrl: String): String {
    val base = Uri.parse(apiBaseUrl.trimEnd('/'))
    val scheme = if (base.scheme == "https") "wss" else "ws"
    return base.buildUpon()
      .scheme(scheme)
      .appendPath("api")
      .appendPath("v1")
      .appendPath("devices")
      .appendPath("control")
      .build()
      .toString()
  }

  private companion object {
    const val MAX_MESSAGE_LENGTH = 512
  }
}
