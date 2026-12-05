package dev.djaveb.bridge

import android.content.Context
import android.content.res.Configuration
import java.util.Locale

internal object NativeLocaleContext {
  fun wrap(context: Context): Context {
    val settings = NativeSetupReadiness.localeSettings(context)
    val saved = settings["preferredLocale"].orEmpty()
    val system = settings["systemLocale"].orEmpty()
    val language = when {
      saved in SUPPORTED_LOCALES -> saved
      system in SUPPORTED_LOCALES -> system
      else -> FALLBACK_LOCALE
    }
    val locale = Locale.forLanguageTag(language)
    val configuration = Configuration(context.resources.configuration).apply {
      setLocale(locale)
      setLayoutDirection(locale)
    }
    return context.createConfigurationContext(configuration)
  }

  private val SUPPORTED_LOCALES = setOf("ar", "fr", "en")
  private const val FALLBACK_LOCALE = "ar"
}
