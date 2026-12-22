package com.pocketpalai.autonomy

import android.content.Intent
import android.app.Notification
import android.app.NotificationChannel
import androidx.core.app.NotificationCompat
import android.app.NotificationManager
import android.app.PendingIntent
import android.os.Build
import android.util.Log
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.pocketpalai.R
import com.pocketpalai.MainActivity

class AutonomyModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    private val CHAT_CHANNEL_ID = "PocketPalChatChannel"
    private val TAG = "AutonomyModule"

    override fun getName(): String = "AutonomyModule"

    @ReactMethod
    fun startService(title: String, content: String) {
        val intent = Intent(reactApplicationContext, AutonomyService::class.java).apply {
            putExtra("title", title)
            putExtra("content", content)
        }
        // Android refuses to start a foreground service while the app is in the
        // background. Generation still works then, so this must not crash the app.
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                reactApplicationContext.startForegroundService(intent)
            } else {
                reactApplicationContext.startService(intent)
            }
        } catch (e: IllegalStateException) {
            Log.w(TAG, "Background service not started: ${e.message}")
        }
    }

    /** Keeps the CPU awake only while a reply is being generated. */
    @ReactMethod
    fun setWorking(working: Boolean) {
        AutonomyService.setWorking(working)
    }

    @ReactMethod
    fun stopService() {
        val intent = Intent(reactApplicationContext, AutonomyService::class.java)
        reactApplicationContext.stopService(intent)
    }

    @ReactMethod
    fun showNotification(title: String, message: String) {
        // Function disabled as per user request to remove all system notifications
        Log.d(TAG, "showNotification: disabled")
    }
}
