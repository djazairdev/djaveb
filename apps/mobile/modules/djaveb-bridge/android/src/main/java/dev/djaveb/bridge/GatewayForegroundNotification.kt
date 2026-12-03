package dev.djaveb.bridge

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.os.Build
import android.content.pm.ServiceInfo

internal object GatewayForegroundNotification {
  fun promote(service: Service, notificationId: Int, configuration: GatewayConfiguration?) {
    val notification = create(service, configuration, false)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      service.startForeground(notificationId, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING)
    } else {
      service.startForeground(notificationId, notification)
    }
  }

  fun update(
    service: Service,
    notificationId: Int,
    configuration: GatewayConfiguration?,
    connected: Boolean,
  ) {
    service.getSystemService(NotificationManager::class.java)
      ?.notify(notificationId, create(service, configuration, connected))
  }

  private fun create(
    service: Service,
    configuration: GatewayConfiguration?,
    connected: Boolean,
  ): Notification {
    val manager = service.getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager?.createNotificationChannel(
        NotificationChannel(NOTIFICATION_CHANNEL, configuration?.notificationTitle ?: service.applicationInfo.loadLabel(service.packageManager), NotificationManager.IMPORTANCE_LOW),
      )
    }
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(service, NOTIFICATION_CHANNEL)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(service)
    }
    val stopIntent = PendingIntent.getService(
      service,
      STOP_REQUEST_CODE,
      Intent(service, ManagedGatewayService::class.java).setAction(ManagedGatewayService.ACTION_STOP),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    val text = when {
      configuration == null -> service.applicationInfo.loadLabel(service.packageManager).toString()
      connected -> configuration.connectedNotificationText
      else -> configuration.reconnectingNotificationText
    }
    return builder
      .setSmallIcon(service.applicationInfo.icon.takeIf { it != 0 } ?: android.R.drawable.stat_notify_sync_noanim)
      .setContentTitle(configuration?.notificationTitle ?: service.applicationInfo.loadLabel(service.packageManager))
      .setContentText(text)
      .setOngoing(true)
      .addAction(Notification.Action.Builder(
        android.R.drawable.ic_menu_close_clear_cancel,
        configuration?.stopActionLabel ?: "",
        stopIntent,
      ).build())
      .build()
  }

  private const val NOTIFICATION_CHANNEL = "managed_sms_gateway"
  private const val STOP_REQUEST_CODE = 5202
}
