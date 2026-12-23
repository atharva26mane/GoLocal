package com.badshah.golocal

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.util.Log
import com.badshah.golocal.logic.AlertState
import com.badshah.golocal.logic.Json
import com.badshah.golocal.logic.SyncDue
import com.badshah.golocal.logic.Watches
import java.time.Clock
import java.time.Duration
import java.time.LocalDateTime

/**
 * At most three alarms wait at any time: the next leave-home alert, the next look at late trains, and one for the
 * day itself (midnight: the widget shows the new day; 6:02: timetable update). They are worked out again after every
 * change, so nothing has to be repeated by Android.
 */
internal object Alarms {
    const val LEAVE = "com.badshah.golocal.alarm.LEAVE"
    const val CHECK = "com.badshah.golocal.alarm.CHECK"
    const val DAY = "com.badshah.golocal.alarm.DAY"

    /** [skip]: a check that is being done right now must not be planned again, so look a little further ahead. */
    @Synchronized
    fun reschedule(context: Context, skip: Duration = Duration.ZERO) {
        val clock = Clock.systemDefaultZone()
        val now = LocalDateTime.now(clock)
        val store = Phone.store(context)
        val engine = Watches.engine(store)
        val state = AlertState.parse(store.get(Phone.ALERT_STATE), now.toLocalDate())

        val next = engine.nextLeaveAlert(now, state)
        val leave = next?.at
        val check = engine.nextCheck(now.plus(skip), state, clock.millis() + skip.toMillis())
        exact(context, LEAVE, leave, clock)
        exact(context, CHECK, check, clock)
        LockedReceiver.keep(context, next, clock.zone)

        val midnight = SyncDue.nextMidnight(now)
        val morning = SyncDue.nextMorning(now)
        val manager = context.getSystemService(AlarmManager::class.java)
        if (midnight < morning) {
            // Nobody sees the widget while the screen is off, so this one does not wake the phone. An alarm that is not
            // exact may come up to an hour late, and the widget would show yesterday until then.
            val at = millis(midnight, clock)
            if (manager.canScheduleExactAlarms()) {
                manager.setExact(AlarmManager.RTC, at, pending(context, DAY))
            } else {
                manager.set(AlarmManager.RTC, at, pending(context, DAY))
            }
        } else {
            // Exact too: an hour later the new times would come too late for the 7:10 alert.
            exact(context, DAY, morning, clock)
        }
        // Not used by the app itself. It answers the question "was the alarm set at all?".
        val day = if (midnight < morning) midnight else morning
        store.set(Phone.ALARMS, Json.write(linkedMapOf("leave" to leave?.toString(), "check" to check?.toString(), "day" to day.toString())))
    }

    fun cancelAll(context: Context) {
        val manager = context.getSystemService(AlarmManager::class.java)
        for (action in listOf(LEAVE, CHECK, DAY)) manager.cancel(pending(context, action))
    }

    private fun exact(context: Context, action: String, at: LocalDateTime?, clock: Clock) {
        val manager = context.getSystemService(AlarmManager::class.java)
        val target = pending(context, action)
        if (at == null) {
            manager.cancel(target)
            return
        }
        val time = millis(at, clock)
        try {
            if (manager.canScheduleExactAlarms()) {
                manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, target)
                return
            }
        } catch (e: SecurityException) {
            Log.w(Phone.TAG, "Exact alarms are not allowed", e)
        }
        // Without the permission Android may be some minutes late. Still better than no alert.
        manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, target)
    }

    private fun millis(at: LocalDateTime, clock: Clock): Long = at.atZone(clock.zone).toInstant().toEpochMilli()

    private fun pending(context: Context, action: String): PendingIntent {
        val intent = Intent(context, AlarmReceiver::class.java).setAction(action)
        // The leave alert goes to the front of the queue. The check does not: it may take 9 seconds for the network.
        if (action == LEAVE) intent.addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
}
