package dev.djaveb.bridge

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.net.URI
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal data class GatewayConfiguration(
  val deviceId: String,
  val deviceToken: String,
  val apiBaseUrl: String,
  val displayName: String,
  val notificationTitle: String,
  val notificationText: String,
  val connectedNotificationText: String,
  val reconnectingNotificationText: String,
  val stopActionLabel: String,
)

internal class GatewayCredentialStore(context: Context) {
  private val preferences = context.getSharedPreferences(PREFERENCES_NAME, Context.MODE_PRIVATE)

  fun save(configuration: GatewayConfiguration): Boolean {
    if (!isValid(configuration)) return false
    val cipher = Cipher.getInstance(TRANSFORMATION)
    cipher.init(Cipher.ENCRYPT_MODE, encryptionKey())
    val plaintext = JSONObject()
      .put("deviceId", configuration.deviceId)
      .put("deviceToken", configuration.deviceToken)
      .put("apiBaseUrl", configuration.apiBaseUrl)
      .put("displayName", configuration.displayName)
      .put("notificationTitle", configuration.notificationTitle)
      .put("notificationText", configuration.notificationText)
      .put("connectedNotificationText", configuration.connectedNotificationText)
      .put("reconnectingNotificationText", configuration.reconnectingNotificationText)
      .put("stopActionLabel", configuration.stopActionLabel)
      .toString()
      .toByteArray(Charsets.UTF_8)
    return preferences.edit()
      .putString(CIPHERTEXT_KEY, Base64.encodeToString(cipher.doFinal(plaintext), Base64.NO_WRAP))
      .putString(IV_KEY, Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
      .commit()
  }

  fun read(): GatewayConfiguration? {
    val ciphertext = preferences.getString(CIPHERTEXT_KEY, null) ?: return null
    val iv = preferences.getString(IV_KEY, null) ?: return null
    return try {
      val cipher = Cipher.getInstance(TRANSFORMATION)
      cipher.init(
        Cipher.DECRYPT_MODE,
        encryptionKey(),
        GCMParameterSpec(GCM_TAG_LENGTH_BITS, Base64.decode(iv, Base64.NO_WRAP)),
      )
      val json = JSONObject(String(cipher.doFinal(Base64.decode(ciphertext, Base64.NO_WRAP)), Charsets.UTF_8))
      val configuration = GatewayConfiguration(
        deviceId = json.getString("deviceId"),
        deviceToken = json.getString("deviceToken"),
        apiBaseUrl = json.getString("apiBaseUrl"),
        displayName = json.getString("displayName"),
        notificationTitle = json.getString("notificationTitle"),
        notificationText = json.getString("notificationText"),
        connectedNotificationText = json.getString("connectedNotificationText"),
        reconnectingNotificationText = json.getString("reconnectingNotificationText"),
        stopActionLabel = json.getString("stopActionLabel"),
      )
      if (!isValid(configuration)) return null
      if (json.has("accessClientId") || json.has("accessClientSecret")) runCatching { save(configuration) }
      configuration
    } catch (_: Exception) {
      clear()
      null
    }
  }

  fun clear(): Boolean {
    val cleared = preferences.edit().clear().commit()
    val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
    if (keyStore.containsAlias(KEY_ALIAS)) keyStore.deleteEntry(KEY_ALIAS)
    return cleared
  }

  fun hasConfiguration(): Boolean = preferences.contains(CIPHERTEXT_KEY)

  fun canEncrypt(): Boolean = runCatching { encryptionKey() }.isSuccess

  private fun encryptionKey(): SecretKey {
    val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
    (keyStore.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE).apply {
      init(
        KeyGenParameterSpec.Builder(
          KEY_ALIAS,
          KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        ).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
          .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
          .setRandomizedEncryptionRequired(true)
          .build(),
      )
    }.generateKey()
  }

  private fun isValid(configuration: GatewayConfiguration): Boolean =
    configuration.deviceId.matches(Regex("^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$")) &&
      configuration.deviceToken.matches(Regex("^device_[A-Za-z0-9_-]{48,96}$")) &&
      isAllowedBaseUrl(configuration.apiBaseUrl) &&
      configuration.displayName.isNotBlank() &&
      configuration.displayName.length <= 64 &&
      configuration.notificationTitle.isNotBlank() &&
      configuration.notificationText.isNotBlank() &&
      configuration.connectedNotificationText.isNotBlank() &&
      configuration.reconnectingNotificationText.isNotBlank() &&
      configuration.stopActionLabel.isNotBlank()

  private fun isAllowedBaseUrl(value: String): Boolean = runCatching {
    val uri = URI(value)
    uri.host != null && (uri.scheme == "https" || uri.scheme == "http" && uri.host in LOCAL_HOSTS)
  }.getOrDefault(false)

  private companion object {
    const val PREFERENCES_NAME = "managed_gateway_credentials"
    const val CIPHERTEXT_KEY = "configuration_ciphertext"
    const val IV_KEY = "configuration_iv"
    const val ANDROID_KEYSTORE = "AndroidKeyStore"
    const val KEY_ALIAS = "dev.djaveb.gateway.credentials.v1"
    const val TRANSFORMATION = "AES/GCM/NoPadding"
    const val GCM_TAG_LENGTH_BITS = 128
    val LOCAL_HOSTS = setOf("localhost", "127.0.0.1", "10.0.2.2")
  }
}
