package com.edairyapp

import android.content.Context
import android.content.Intent
import android.net.wifi.WifiManager
import android.os.Build
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * Best-effort helpers to put the device into an offline-friendly state.
 *
 * Modern Android (API 29+) does not allow third-party apps to silently disable
 * Wi‑Fi or mobile data. We attempt the legacy Wi‑Fi toggle when it still works,
 * then open system settings so the user can turn off Wi‑Fi / mobile data.
 */
class NetworkControlModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "NetworkControl"

  @ReactMethod
  fun prepareDeviceOffline(promise: Promise) {
    val result = Arguments.createMap()
    var wifiDisabled = false
    var wifiAttempted = false
    var settingsOpened = false
    var settingsAction = ""

    try {
      val wifiManager =
        reactContext.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
      if (wifiManager != null && wifiManager.isWifiEnabled) {
        wifiAttempted = true
        // Deprecated / restricted for apps targeting API 29+. May no-op.
        @Suppress("DEPRECATION")
        wifiDisabled = try {
          wifiManager.setWifiEnabled(false)
        } catch (_: SecurityException) {
          false
        } catch (_: Exception) {
          false
        }
      }
    } catch (_: Exception) {
      // Ignore — fall through to settings.
    }

    // Mobile data cannot be toggled by normal apps; open wireless / airplane settings.
    settingsOpened = openPreferredNetworkSettings()
    settingsAction =
      if (settingsOpened) {
        "wireless_or_airplane_settings"
      } else {
        ""
      }

    val silentToggleSupported = wifiDisabled
    result.putBoolean("wifiAttempted", wifiAttempted)
    result.putBoolean("wifiDisabled", wifiDisabled)
    result.putBoolean("mobileDataToggleSupported", false)
    result.putBoolean("silentToggleSupported", silentToggleSupported)
    result.putBoolean("settingsOpened", settingsOpened)
    result.putString("settingsAction", settingsAction)
    result.putString(
      "message",
      if (silentToggleSupported) {
        "Wi‑Fi was turned off. Please also turn off mobile data in Settings if it is still on."
      } else {
        "Android does not allow this app to turn off Wi‑Fi or mobile data automatically. Use the Settings screen to turn them off, then return to the app."
      }
    )
    promise.resolve(result)
  }

  @ReactMethod
  fun openNetworkSettings(promise: Promise) {
    val opened = openPreferredNetworkSettings()
    val result = Arguments.createMap()
    result.putBoolean("settingsOpened", opened)
    if (opened) {
      promise.resolve(result)
    } else {
      promise.reject("SETTINGS_UNAVAILABLE", "Could not open network settings")
    }
  }

  @ReactMethod
  fun getNetworkControlCapabilities(promise: Promise) {
    val result = Arguments.createMap()
    result.putBoolean("canAttemptWifiDisable", Build.VERSION.SDK_INT < Build.VERSION_CODES.Q)
    result.putBoolean("canToggleMobileData", false)
    result.putBoolean("canOpenSettings", true)
    promise.resolve(result)
  }

  private fun openPreferredNetworkSettings(): Boolean {
    val actions =
      listOf(
        Settings.ACTION_AIRPLANE_MODE_SETTINGS,
        Settings.ACTION_WIRELESS_SETTINGS,
        Settings.ACTION_WIFI_SETTINGS,
        Settings.ACTION_NETWORK_OPERATOR_SETTINGS,
      )

    for (action in actions) {
      try {
        val intent =
          Intent(action).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
        reactContext.startActivity(intent)
        return true
      } catch (_: Exception) {
        // Try next action.
      }
    }

    return try {
      val intent =
        Intent(Settings.ACTION_SETTINGS).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
      reactContext.startActivity(intent)
      true
    } catch (_: Exception) {
      false
    }
  }
}
