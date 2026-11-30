package dev.djaveb.bridge

import android.content.Context
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

internal class AnalyticsPreferenceStore(private val context: Context) {
  private val preferences by lazy {
    context.getSharedPreferences("dev.djaveb.analytics.v1", Context.MODE_PRIVATE)
  }

  fun getInstallationId(): String = synchronized(preferences) {
    val savedId = preferences.getString(installationIdKey, null)
    if (savedId != null) {
      return@synchronized try {
        UUID.fromString(savedId).toString()
      } catch (_: IllegalArgumentException) {
        throw IllegalStateException(storageErrorCode)
      }
    }

    val newId = UUID.randomUUID().toString()
    val saved = preferences.edit().putString(installationIdKey, newId).commit()
    if (!saved) throw IllegalStateException(storageErrorCode)
    newId
  }

  fun readQueueState(): String? = synchronized(preferences) {
    val serializedState = preferences.getString(queueStateKey, null) ?: return@synchronized null
    try {
      val installationId = getInstallationId()
      val state = readState(installationId) ?: throw IllegalStateException(storageErrorCode)
      val now = System.currentTimeMillis()
      val retainedEvents = retainedEntries(state.optJSONArray("events"), now, "expiresAt")
        ?: throw IllegalStateException(storageErrorCode)
      val retainedIds = retainedEntries(state.optJSONArray("seenEventIds"), now, "expiresAt")
        ?: throw IllegalStateException(storageErrorCode)
      val firstOpenIds = state.optJSONArray("firstOpenInstallationIds")
        ?: throw IllegalStateException(storageErrorCode)
      if (retainedEvents.length() == state.optJSONArray("events")?.length()
        && retainedIds.length() == state.optJSONArray("seenEventIds")?.length()) {
        return@synchronized serializedState
      }
      val prunedState = JSONObject()
        .put("version", stateVersion)
        .put("installationId", installationId)
        .put("events", retainedEvents)
        .put("seenEventIds", retainedIds)
        .put("firstOpenInstallationIds", firstOpenIds)
      val pruned = prunedState.toString()
      if (!preferences.edit().putString(queueStateKey, pruned).commit()) {
        throw IllegalStateException(storageErrorCode)
      }
      pruned
    } catch (_: Exception) {
      throw IllegalStateException(storageErrorCode)
    }
  }

  fun appendEvent(serializedRequest: String): String = synchronized(preferences) {
    try {
      if (serializedRequest.toByteArray(Charsets.UTF_8).size > maximumRequestBytes) return@synchronized storageErrorCode
      val request = JSONObject(serializedRequest)
      val event = request.optJSONObject("event") ?: return@synchronized storageErrorCode
      val queuedAt = request.optLong("queuedAt", -1)
      val expiresAt = request.optLong("expiresAt", -1)
      val maximumEvents = request.optInt("maxEvents", maximumEventCount)
      val maximumStateCharacters = request.optInt("maxStateCharacters", maximumStateBytes)
      if (queuedAt < 0 || expiresAt <= queuedAt) return@synchronized storageErrorCode
      if (maximumEvents !in 1..maximumEventCount) return@synchronized storageErrorCode
      if (maximumStateCharacters !in 1..maximumStateBytes) return@synchronized storageErrorCode

      val installationId = getInstallationId()
      if (event.optString("eventName") == firstOpenEvent && event.optString("installationId") != installationId) {
        return@synchronized installationMismatchCode
      }
      val eventId = event.optString("eventId")
      val eventName = event.optString("eventName")
      if (eventId.isEmpty() || eventName.isEmpty()) return@synchronized storageErrorCode

      val currentState = readState(installationId) ?: return@synchronized storageErrorCode
      val retainedEvents = retainedEntries(currentState.optJSONArray("events"), queuedAt, "expiresAt")
        ?: return@synchronized storageErrorCode
      val retainedIds = retainedEntries(currentState.optJSONArray("seenEventIds"), queuedAt, "expiresAt")
        ?: return@synchronized storageErrorCode
      val firstOpenIds = currentState.optJSONArray("firstOpenInstallationIds")
        ?: return@synchronized storageErrorCode
      if (containsValue(retainedIds, "eventId", eventId)) return@synchronized duplicateEventCode
      if (eventName == firstOpenEvent && containsString(firstOpenIds, installationId)) {
        return@synchronized duplicateFirstOpenCode
      }
      if (retainedEvents.length() >= maximumEvents) return@synchronized queueFullCode

      retainedEvents.put(JSONObject().put("event", event).put("queuedAt", queuedAt).put("expiresAt", expiresAt))
      retainedIds.put(JSONObject().put("eventId", eventId).put("expiresAt", expiresAt))
      if (eventName == firstOpenEvent) firstOpenIds.put(installationId)
      val nextState = JSONObject()
        .put("version", stateVersion)
        .put("installationId", installationId)
        .put("events", retainedEvents)
        .put("seenEventIds", retainedIds)
        .put("firstOpenInstallationIds", firstOpenIds)
      val serializedState = nextState.toString()
      if (serializedState.toByteArray(Charsets.UTF_8).size > maximumStateCharacters) return@synchronized queueFullCode
      if (!preferences.edit().putString(queueStateKey, serializedState).commit()) return@synchronized storageErrorCode
      acceptedCode
    } catch (_: Exception) {
      storageErrorCode
    }
  }

  private fun readState(installationId: String): JSONObject? {
    val serializedState = preferences.getString(queueStateKey, null)
    if (serializedState == null) {
      return JSONObject()
        .put("version", stateVersion)
        .put("installationId", installationId)
        .put("events", JSONArray())
        .put("seenEventIds", JSONArray())
        .put("firstOpenInstallationIds", JSONArray())
    }
    val state = JSONObject(serializedState)
    if (state.optInt("version", 0) != stateVersion) return null
    if (state.optString("installationId") != installationId) return null
    return state
  }

  private fun retainedEntries(entries: JSONArray?, now: Long, expiryKey: String): JSONArray? {
    if (entries == null) return null
    val retained = JSONArray()
    for (index in 0 until entries.length()) {
      val entry = entries.optJSONObject(index) ?: return null
      val expiresAt = entry.optLong(expiryKey, -1)
      if (expiresAt < 0) return null
      if (expiresAt > now) retained.put(entry)
    }
    return retained
  }

  private fun containsValue(entries: JSONArray, key: String, value: String): Boolean =
    (0 until entries.length()).any { index -> entries.optJSONObject(index)?.optString(key) == value }

  private fun containsString(values: JSONArray, value: String): Boolean =
    (0 until values.length()).any { index -> values.optString(index) == value }

  private companion object {
    const val installationIdKey = "installation_id"
    const val queueStateKey = "queue_state"
    const val maximumStateBytes = 65536
    const val maximumRequestBytes = 8192
    const val maximumEventCount = 100
    const val stateVersion = 1
    const val firstOpenEvent = "app_first_opened"
    const val acceptedCode = "accepted"
    const val duplicateEventCode = "duplicate_event"
    const val duplicateFirstOpenCode = "duplicate_first_open"
    const val queueFullCode = "queue_full"
    const val installationMismatchCode = "installation_mismatch"
    const val storageErrorCode = "analytics_storage_error"
  }
}
