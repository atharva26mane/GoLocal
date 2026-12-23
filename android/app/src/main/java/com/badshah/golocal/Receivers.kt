package com.badshah.golocal

import android.app.AlarmManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import android.util.Log

/** Our own alarms. Not exported: only this app can send them. */
class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action
        finishLater(context) { app ->
            when (action) {
                Alarms.LEAVE -> AlertRunner(app).leave()
                Alarms.CHECK -> AlertRunner(app).check()
                Alarms.DAY -> AlertRunner(app).day()
            }
        }
    }
}

/**
 * Android forgets all alarms when the phone restarts, and they are wrong after a clock change.
 * DATE_CHANGED is listed for completeness, but Android does not deliver it to a closed app. The midnight alarm does
 * that job.
 */
class SystemReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED,
            Intent.ACTION_TIME_CHANGED,
            Intent.ACTION_TIMEZONE_CHANGED,
            Intent.ACTION_DATE_CHANGED,
            AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED,
            -> finishLater(context) { app -> AlertRunner(app).systemChange() }
        }
    }
}

/** Does the work on another thread and keeps the phone awake for it (15 seconds at most). */
internal fun BroadcastReceiver.finishLater(context: Context, work: (Context) -> Unit) {
    val app = context.applicationContext
    // Null when the test calls onReceive by itself, without a real broadcast.
    val result: BroadcastReceiver.PendingResult? = goAsync()
    val lock = app.getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "golocal:alarm")
    lock.setReferenceCounted(false)
    lock.acquire(15_000L)
    Phone.background.execute {
        try {
            work(app)
        } catch (e: Exception) {
            Log.e(Phone.TAG, "Alarm work failed", e)
        } finally {
            if (lock.isHeld) lock.release()
            result?.finish()
        }
    }
}
