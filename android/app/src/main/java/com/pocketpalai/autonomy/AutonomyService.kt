package com.pocketpalai.autonomy

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import com.pocketpalai.R
import com.pocketpalai.MainActivity

class AutonomyService : Service() {
    private val SILENT_CHANNEL_ID = "PocketPalSilentChannel"
    private val CHAT_CHANNEL_ID = "PocketPalChatChannel"
    private val SERVICE_NOTIFICATION_ID = 999
    private var wakeLock: PowerManager.WakeLock? = null

    companion object {
        private var instance: AutonomyService? = null
        private var working = false

        @Synchronized
        fun setWorking(value: Boolean) {
            working = value
            instance?.updateWakeLock()
        }
    }

    private fun updateWakeLock() {
        val lock = wakeLock ?: return
        if (working && !lock.isHeld) {
            lock.acquire(2 * 60 * 60 * 1000L /* safety limit: 2 hours */)
        } else if (!working && lock.isHeld) {
            lock.release()
        }
    }

    override fun onCreate() {
        super.onCreate()
        instance = this
        createChannels()
        
        val powerManager = getSystemService(POWER_SERVICE) as PowerManager
        wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Afferent:AutonomyWakeLock")
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        updateWakeLock()

        val title = intent?.getStringExtra("title") ?: ""
        val content = intent?.getStringExtra("content") ?: ""

        // Default silent notification for the foreground service
        val notification = createNotification(title, content)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(SERVICE_NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(SERVICE_NOTIFICATION_ID, notification)
        }

        // Restarting without the app's JavaScript running would achieve nothing.
        return START_NOT_STICKY
    }

    private fun createNotification(title: String, content: String): Notification {
        val notificationIntent = Intent(this, MainActivity::class.java).apply {
            setFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        
        val pendingIntent = PendingIntent.getActivity(
            this, 0, notificationIntent,
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT else PendingIntent.FLAG_UPDATE_CURRENT
        )

        // Force silence and minimize the service notification
        val builder = NotificationCompat.Builder(this, SILENT_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_afferent)
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .setVisibility(NotificationCompat.VISIBILITY_SECRET)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setNotificationSilent()
            .setContentTitle("Afferent")
            .setContentText("Service running")

        return builder.build()
    }

    override fun onDestroy() {
        super.onDestroy()
        if (instance === this) {
            instance = null
        }
        if (wakeLock?.isHeld == true) {
            wakeLock?.release()
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun createChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(NotificationManager::class.java)
            if (manager != null) {
                // Silent Channel
                val silentChannel = NotificationChannel(
                    SILENT_CHANNEL_ID,
                    "Afferent background service",
                    NotificationManager.IMPORTANCE_MIN
                ).apply {
                    setShowBadge(false)
                    enableVibration(false)
                    enableLights(false)
                }
                
                // Chat Channel
                val chatChannel = NotificationChannel(
                    CHAT_CHANNEL_ID,
                    "Afferent messages",
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    enableVibration(true)
                    setShowBadge(true)
                    lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                }

                manager.createNotificationChannel(silentChannel)
                manager.createNotificationChannel(chatChannel)
            }
        }
    }
}
