package com.badshah.golocal

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.util.Log
import com.badshah.golocal.logic.AlertState
import java.time.Clock
import java.time.LocalDateTime

/**
 * The alarms that wait: the next alert at home, the next look or step, the timetable of the next day that is on, his
 * reminder, and midnight for the widget. Each is only the next one of its kind. They are worked out again after every
 * change, and a kind that is not needed is cancelled. When no day is on, nothing waits.
 */
internal object Alarms {
    const val LEAVE = "com.badshah.golocal.alarm.LEAVE"
    const val CHECK = "com.badshah.golocal.alarm.CHECK"
    const val DAY = "com.badshah.golocal.alarm.DAY"
    const val REMIND = "com.badshah.golocal.alarm.REMIND"
    const val WIDGET = "com.badshah.golocal.alarm.WIDGET"

    @Synchronized
    fun reschedule(context: Context) {
        val clock = Clock.systemDefaultZone()
        val now = LocalDateTime.now(clock)
        val store = Phone.store(context)
        val engine = Phone.engine(context)
        val state = AlertState.parse(store.get(Phone.ALERT_STATE), now.toLocalDate())
        val plan = engine.alarms(now, clock.millis(), state, TimetableSync(context).lastOk(), SwitchWidget.isThere(context))
        exact(context, LEAVE, plan.leave, clock)
        exact(context, CHECK, plan.check, clock)
        exact(context, DAY, plan.day, clock)
        exact(context, REMIND, plan.reminder, clock)
        midnight(context, plan.widget, clock)
        LockedReceiver.keep(context, engine.nextLeaveAlert(now, state), clock.zone)
        // Not used by the app itself. It answers the question "was the alarm set at all?".
        val text = plan.toJson()
        if (store.get(Phone.ALARMS) != text) store.set(Phone.ALARMS, text)
    }

    fun cancelAll(context: Context) {
        for (action in listOf(LEAVE, CHECK, DAY, REMIND, WIDGET)) cancel(context, action)
    }

    /** Nobody sees the widget while the screen is off, so this one does not wake the phone. */
    private fun midnight(context: Context, at: LocalDateTime?, clock: Clock) {
        if (at == null) {
            cancel(context, WIDGET)
            return
        }
        val manager = context.getSystemService(AlarmManager::class.java)
        // An alarm that is not exact may come up to an hour late, and the widget would show yesterday until then.
        if (manager.canScheduleExactAlarms()) {
            manager.setExact(AlarmManager.RTC, millis(at, clock), pending(context, WIDGET))
        } else {
            manager.set(AlarmManager.RTC, millis(at, clock), pending(context, WIDGET))
        }
    }

    private fun exact(context: Context, action: String, at: LocalDateTime?, clock: Clock) {
        if (at == null) {
            cancel(context, action)
            return
        }
        val manager = context.getSystemService(AlarmManager::class.java)
        val target = pending(context, action)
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

    private fun cancel(context: Context, action: String) {
        val target = PendingIntent.getBroadcast(context, 0, intent(context, action), PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE) ?: return
        context.getSystemService(AlarmManager::class.java).cancel(target)
        target.cancel()
    }

    private fun intent(context: Context, action: String): Intent {
        val intent = Intent(context, AlarmReceiver::class.java).setAction(action)
        // These go to the front of the queue. A look at the site does not: it may take 10 seconds.
        if (action == LEAVE || action == REMIND) intent.addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
        return intent
    }

    private fun pending(context: Context, action: String): PendingIntent =
        PendingIntent.getBroadcast(context, 0, intent(context, action), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
}
