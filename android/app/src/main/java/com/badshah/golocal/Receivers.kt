package com.badshah.golocal

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import android.util.Log
import com.badshah.golocal.logic.Alert
import com.badshah.golocal.logic.Json
import com.badshah.golocal.logic.KvStore
import com.badshah.golocal.logic.NextLeave
import com.badshah.golocal.logic.flag
import com.badshah.golocal.logic.long
import com.badshah.golocal.logic.text
import java.io.File
import java.time.ZoneId

/** Our own alarms. Not exported: only this app can send them. */
class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action
        finishLater(context) { app ->
            when (action) {
                // Also draws the widget and asks for the timetable: in deep sleep this alarm comes before the midnight
                // one, and planning the next alarms then replaces that one.
                Alarms.LEAVE -> AlertRunner(app).systemChange()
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
            -> finishLater(context) { app ->
                // Not done at the start of the app when the phone was still locked then.
                Phone.seedTimetable(app)
                AlertRunner(app).systemChange()
            }
        }
    }
}

/**
 * After a restart Android keeps the app's files closed until he unlocks the phone, and BOOT_COMPLETED comes only then.
 * A phone that restarted by itself at night would be silent at 7:10. So the next leave-home alert is also kept in the
 * small storage that is open before that, and rings from here. Once the phone is unlocked, the normal alarm does it.
 */
class LockedReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (Phone.isUnlocked(context)) return
        val saved = Json.obj(store(context).get(KEY)) ?: return
        val at = saved.long("at") ?: return
        val until = saved.long("until") ?: return
        val now = System.currentTimeMillis()
        if (now >= until) return
        if (intent.action == RING) {
            val alert = Alert(Alert.Kind.LEAVE, saved.text("title") ?: return, saved.text("text") ?: return, "main", 0)
            if (now >= at - 30_000L) Notifier.post(context, alert, saved.flag("vibrate") != false)
        } else if (intent.action == Intent.ACTION_LOCKED_BOOT_COMPLETED) {
            val ring = PendingIntent.getBroadcast(
                context,
                0,
                Intent(context, LockedReceiver::class.java).setAction(RING).addFlags(Intent.FLAG_RECEIVER_FOREGROUND),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val manager = context.getSystemService(AlarmManager::class.java)
            // A moment that is already over rings at once.
            if (manager.canScheduleExactAlarms()) {
                manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, ring)
            } else {
                manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, ring)
            }
        }
    }

    companion object {
        private const val RING = "com.badshah.golocal.alarm.LOCKED_LEAVE"
        private const val KEY = "leave"

        /** Null: there is nothing to ring. */
        internal fun keep(context: Context, next: NextLeave?, zone: ZoneId) {
            val store = store(context)
            if (next == null) {
                store.remove(KEY)
                return
            }
            val json = Json.write(
                linkedMapOf(
                    "at" to next.at.atZone(zone).toInstant().toEpochMilli(),
                    "until" to next.until.atZone(zone).toInstant().toEpochMilli(),
                    "title" to next.alert.title, "text" to next.alert.text, "vibrate" to next.vibrate,
                ),
            )
            if (store.get(KEY) != json) store.set(KEY, json)
        }

        private fun store(context: Context) = KvStore(File(context.createDeviceProtectedStorageContext().filesDir, "locked"))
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
