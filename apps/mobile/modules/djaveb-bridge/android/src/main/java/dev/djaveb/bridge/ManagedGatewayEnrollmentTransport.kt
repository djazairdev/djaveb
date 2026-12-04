package dev.djaveb.bridge

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.net.URI
import java.util.concurrent.TimeUnit

internal object ManagedGatewayEnrollmentTransport {
  const val TARGET_URL = "https://staging.ksarjs.com/api/v1/devices/enroll"
  private const val MAX_REQUEST_BODY_BYTES = 16_384
  private const val MAX_RESPONSE_BODY_BYTES = 65_536
  private const val REQUEST_TIMEOUT_SECONDS = 5L
  private val JSON_MEDIA_TYPE = "application/json".toMediaType()
  private val allowedHeaders = setOf("content-type")

  fun isAllowedTarget(value: String): Boolean = value == TARGET_URL && runCatching {
    val uri = URI(value)
    uri.scheme == "https" && uri.host == "staging.ksarjs.com" &&
      uri.rawPath == "/api/v1/devices/enroll" && uri.rawQuery == null &&
      uri.rawFragment == null && uri.port == -1 && uri.userInfo == null
  }.getOrDefault(false)

  fun post(serializedRequest: String): String {
    val requestData = JSONObject(serializedRequest)
    val url = requestData.getString("url")
    require(isAllowedTarget(url)) { "Enrollment transport target is not allowed." }
    require(requestData.getString("method") == "POST") { "Enrollment transport requires POST." }
    val body = requestData.getString("body")
    require(body.toByteArray(Charsets.UTF_8).size <= MAX_REQUEST_BODY_BYTES) { "Enrollment request is too large." }
    val headers = requestData.getJSONObject("headers")
    require(headers.keys().asSequence().toSet() == allowedHeaders) { "Enrollment request headers are invalid." }
    require(headers.getString("content-type") == "application/json") { "Enrollment content type is invalid." }

    val request = Request.Builder()
      .url(TARGET_URL)
      .header("Content-Type", "application/json")
      .post(body.toRequestBody(JSON_MEDIA_TYPE))
      .build()

    return createEnrollmentClient().newCall(request).execute().use { response ->
      val responseBody = response.body?.source()?.let { source ->
        source.request(MAX_RESPONSE_BODY_BYTES + 1L)
        require(source.buffer.size <= MAX_RESPONSE_BODY_BYTES) { "Enrollment response is too large." }
        source.buffer.readUtf8()
      }.orEmpty()
      JSONObject()
        .put("status", response.code)
        .put("contentType", response.header("Content-Type").orEmpty())
        .put("body", responseBody)
        .toString()
    }
  }

  internal fun createEnrollmentClient(): OkHttpClient = OkHttpClient.Builder()
    .followRedirects(false)
    .followSslRedirects(false)
    .callTimeout(REQUEST_TIMEOUT_SECONDS, TimeUnit.SECONDS)
    .connectTimeout(REQUEST_TIMEOUT_SECONDS, TimeUnit.SECONDS)
    .readTimeout(REQUEST_TIMEOUT_SECONDS, TimeUnit.SECONDS)
    .writeTimeout(REQUEST_TIMEOUT_SECONDS, TimeUnit.SECONDS)
    .build()

}
