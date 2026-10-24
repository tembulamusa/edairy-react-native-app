package com.edairyapp

import android.app.Activity
import android.content.Intent
import android.content.IntentSender
import android.location.LocationManager
import android.os.Build
import android.provider.Settings
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.ResolvableApiException
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.LocationSettingsRequest
import com.google.android.gms.location.LocationSettingsStatusCodes
import com.google.android.gms.location.Priority

/**
 * Checks and prompts to enable device location services.
 * Required for reliable BLE scanning on many Android 12–14 devices.
 */
class BleLocationModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    private const val REQUEST_CHECK_SETTINGS = 24241
  }

  private var pendingPromise: Promise? = null

  private val activityEventListener: ActivityEventListener =
    object : BaseActivityEventListener() {
      override fun onActivityResult(
        activity: Activity,
        requestCode: Int,
        resultCode: Int,
        data: Intent?
      ) {
        if (requestCode != REQUEST_CHECK_SETTINGS) {
          return
        }
        val promise = pendingPromise ?: return
        pendingPromise = null
        if (resultCode == Activity.RESULT_OK) {
          promise.resolve(true)
        } else {
          promise.resolve(isLocationEnabled())
        }
      }
    }

  init {
    reactContext.addActivityEventListener(activityEventListener)
  }

  override fun getName(): String = "BleLocation"

  @ReactMethod
  fun isLocationEnabled(promise: Promise) {
    try {
      promise.resolve(isLocationEnabled())
    } catch (error: Exception) {
      promise.reject("LOCATION_CHECK_FAILED", error.message, error)
    }
  }

  @ReactMethod
  fun promptEnableLocation(promise: Promise) {
    try {
      if (isLocationEnabled()) {
        promise.resolve(true)
        return
      }

      val activity = reactContext.currentActivity
      if (activity == null) {
        openLocationSettingsFallback()
        promise.resolve(false)
        return
      }

      if (pendingPromise != null) {
        promise.reject("LOCATION_PROMPT_IN_PROGRESS", "A location prompt is already showing.")
        return
      }

      pendingPromise = promise

      val locationRequest =
        LocationRequest.Builder(Priority.PRIORITY_BALANCED_POWER_ACCURACY, 10_000L).build()
      val settingsRequest =
        LocationSettingsRequest.Builder()
          .addLocationRequest(locationRequest)
          .setAlwaysShow(true)
          .build()

      LocationServices.getSettingsClient(activity)
        .checkLocationSettings(settingsRequest)
        .addOnSuccessListener {
          pendingPromise = null
          promise.resolve(true)
        }
        .addOnFailureListener { exception ->
          val statusCode =
            if (exception is ApiException) exception.statusCode else -1

          when (statusCode) {
            LocationSettingsStatusCodes.RESOLUTION_REQUIRED -> {
              try {
                val resolvable = exception as ResolvableApiException
                resolvable.startResolutionForResult(activity, REQUEST_CHECK_SETTINGS)
              } catch (sendError: IntentSender.SendIntentException) {
                pendingPromise = null
                openLocationSettingsFallback()
                promise.resolve(false)
              } catch (castError: ClassCastException) {
                pendingPromise = null
                openLocationSettingsFallback()
                promise.resolve(false)
              }
            }
            else -> {
              pendingPromise = null
              openLocationSettingsFallback()
              promise.resolve(false)
            }
          }
        }
    } catch (error: Exception) {
      pendingPromise = null
      promise.reject("LOCATION_PROMPT_FAILED", error.message, error)
    }
  }

  private fun isLocationEnabled(): Boolean {
    val locationManager =
      reactContext.getSystemService(LocationManager::class.java) ?: return false

    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      locationManager.isLocationEnabled
    } else {
      locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER) ||
        locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
    }
  }

  private fun openLocationSettingsFallback() {
    val activity = reactContext.currentActivity
    val intent = Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    if (activity != null) {
      activity.startActivity(intent)
    } else {
      reactContext.startActivity(intent)
    }
  }
}
