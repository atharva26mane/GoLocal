package com.badshah.golocal

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import com.badshah.golocal.logic.Alert
import com.badshah.golocal.logic.Json
import com.badshah.golocal.logic.KvStore
import com.badshah.golocal.logic.NextLeave
import com.badshah.golocal.logic.Sound
import com.badshah.golocal.logic.Voice
import com.badshah.golocal.logic.Wake
import com.badshah.golocal.logic.flag
import com.badshah.golocal.logic.long
import com.badshah.golocal.logic.text
import java.io.File
import java.time.ZoneId
import java.util.concurrent.Executor

/** Our own alarms. Not exported: only this app can send them. */
class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action
        val id = intent.getIntExtra(Alarms.EXTRA_ID, 0)
        val alert = Alert.parse(intent.getStringExtra(Alarms.EXTRA_ALERT))
        finishLater(context, if (action == Alarms.DAY) DAY_AWAKE_MS else AWAKE_MS) { app ->
            when (action) {
                Alarms.LEAVE -> AlertRunner(app, outside = { Outside.ask(app, it, Outside.SHORT_LIMIT_MS) }).wake()
                Alarms.CHECK -> AlertRunner(app).wake()
                Alarms.DAY -> AlertRunner(app).day()
                Alarms.REMIND -> AlertRunner(app).remind()
                Alarms.HUSH -> if (alert != null) {
                    val began = SystemClock.elapsedRealtime()
                    Notifier.hush(app, id, alert)
                    WakeLog.add(app, Wake.STEP, 0, began)
                }
                // Comes when the phone is awake anyway, so it is no wake-up and is not in the log.
                Alarms.WIDGET -> AlertRunner(app).widget()
            }
        }
    }
}

/** The buttons in the notifications that do not open the app. */
class ActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action
        val tripId = intent.getStringExtra(MainActivity.EXTRA_TRIP)
        val what = intent.getStringExtra(EXTRA_WHAT)
        val from = intent.getIntExtra(EXTRA_FROM, 0)
        finishLater(context, worker = Phone.buttons) { app ->
            when (action) {
                ANSWER -> if (what != null) AlertRunner(app).told(what, tripId, from)
                LEAVE_TODAY -> Today.switch(app, false)
                ON_IT -> if (tripId != null) AlertRunner(app).onIt(tripId)
                STOP -> Notifier.cancel(app, from)
            }
        }
    }

    companion object {
        /** One of the answers in [com.badshah.golocal.logic.Tap]. */
        const val ANSWER = "com.badshah.golocal.action.ANSWER"
        const val STOP = "com.badshah.golocal.action.STOP"
        const val EXTRA_WHAT = "what"
        const val EXTRA_FROM = "from"
        const val LEAVE_TODAY = "com.badshah.golocal.action.LEAVE_TODAY"
        const val ON_IT = "com.badshah.golocal.action.ON_IT"
    }
}

/**
 * Android forgets all alarms when the phone restarts, and they are wrong in another time zone. A small correction of the
 * clock (TIME_SET) is not listened to: Android sends it on many days, and alarms stay right without it.
 */
class SystemReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED,
            Intent.ACTION_TIMEZONE_CHANGED,
            AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED,
            -> finishLater(context) { app ->
                // Not done at the start of the app when the phone was still locked then.
                Phone.seedTimetable(app)
                LockedReceiver.forget(app)
                AlertRunner(app).restarted()
                SwitchWidget.refresh(app)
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
            val voice = Voice(Sound.of(saved.text("sound")), saved.flag("vibrate") != false)
            if (now >= at - 30_000L) Notifier.post(context, alert, voice, open = false)
        } else if (intent.action == Intent.ACTION_LOCKED_BOOT_COMPLETED) {
            val ring = PendingIntent.getBroadcast(context, 0, ring(context), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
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

        private fun ring(context: Context) = Intent(context, LockedReceiver::class.java).setAction(RING).addFlags(Intent.FLAG_RECEIVER_FOREGROUND)

        /** The phone is unlocked: the normal alarms do it now, and this one must not wake it on a day off. */
        internal fun forget(context: Context) {
            val old = PendingIntent.getBroadcast(context, 0, ring(context), PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE) ?: return
            context.getSystemService(AlarmManager::class.java).cancel(old)
            old.cancel()
        }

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
                    "title" to next.alert.title, "text" to next.alert.text,
                    "sound" to next.voice.sound?.id, "vibrate" to next.voice.vibrate,
                ),
            )
            if (store.get(KEY) != json) store.set(KEY, json)
        }

        private fun store(context: Context) = KvStore(File(context.createDeviceProtectedStorageContext().filesDir, "locked"))
    }
}

private const val AWAKE_MS = 20_000L
private const val DAY_AWAKE_MS = 45_000L

/** Does the work on another thread and keeps the phone awake for it, [awakeMs] at most. */
internal fun BroadcastReceiver.finishLater(context: Context, awakeMs: Long = AWAKE_MS, worker: Executor = Phone.background, work: (Context) -> Unit) {
    val app = context.applicationContext
    // Null when the test calls onReceive by itself, without a real broadcast.
    val result: BroadcastReceiver.PendingResult? = goAsync()
    val lock = app.getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "golocal:alarm")
    lock.setReferenceCounted(false)
    lock.acquire(awakeMs)
    worker.execute {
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
