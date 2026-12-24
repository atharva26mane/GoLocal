package com.badshah.golocal

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Bundle
import com.badshah.golocal.logic.Alert
import com.badshah.golocal.logic.StepNote
import com.badshah.golocal.logic.atMinute
import java.time.LocalDate
import java.time.ZoneId

/** The notifications: "leave" and "late" (loud, vibrating), "updates" (normal), and "step" (silent, on the lock screen). */
internal object Notifier {
    const val LEAVE = "leave"
    const val LATE = "late"
    const val BOARD = "board"
    const val UPDATES = "updates"
    const val STEP = "step"
    const val ID_LEAVE = 1
    const val ID_LATE = 10
    const val ID_LINE = 20
    const val ID_SIGN = 21
    const val ID_PLACE = 22
    const val ID_REMINDER = 23
    const val ID_BOARD = 24
    const val ID_UPDATE = 30
    const val ID_TEST = 40
    const val ID_STEP = 50
    private const val LATE_SLOTS = 4
    private const val HOUR = 60 * 60_000L

    /** Names of Android 16 (API 36), for its "Live Update" on the lock screen and in the status bar. Older phones ignore them. */
    const val EXTRA_PROMOTE = "android.requestPromotedOngoing"
    const val EXTRA_SHORT_TEXT = "android.shortCriticalText"

    fun createChannels(context: Context) {
        val manager = manager(context)
        manager.createNotificationChannel(loud(LEAVE, "Leave home", "Rings when it is time to leave for the train", true))
        manager.createNotificationChannel(loud(LATE, "Train is late", "When a train of your plan runs late or is missing", true))
        manager.createNotificationChannel(loud(BOARD, "Read the board", "When your first train comes in: where it goes now", true))
        manager.createNotificationChannel(
            NotificationChannel(UPDATES, "Timetable changes", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "When the times of your usual trains change"
            },
        )
        manager.createNotificationChannel(
            NotificationChannel(STEP, "Current step", NotificationManager.IMPORTANCE_LOW).apply {
                description = "Your next train on the lock screen, without a sound"
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                setShowBadge(false)
                setSound(null, null)
                enableVibration(false)
            },
        )
    }

    private fun idOf(alert: Alert): Int = when (alert.kind) {
        Alert.Kind.LEAVE -> ID_LEAVE
        Alert.Kind.LATE -> ID_LATE + alert.slot
        Alert.Kind.LINE -> ID_LINE
        Alert.Kind.SIGN -> ID_SIGN
        Alert.Kind.PLACE -> ID_PLACE
        Alert.Kind.REMINDER -> ID_REMINDER
        Alert.Kind.BOARD -> ID_BOARD
        Alert.Kind.UPDATE -> ID_UPDATE
    }

    /** [buttons] false: before the phone is unlocked for the first time, nothing in the app could answer them. */
    fun post(context: Context, alert: Alert, vibrate: Boolean, buttons: Boolean = true) = show(context, idOf(alert), alert, vibrate, buttons)

    /** The "Test alert" button in Settings. */
    fun test(context: Context, alert: Alert, vibrate: Boolean) = show(context, ID_TEST, alert, vibrate, false)

    fun cancel(context: Context, id: Int) = manager(context).cancel(id)

    /** Leave today: alerts about today's trip make no sense any more. */
    fun clearTrip(context: Context) {
        for (id in listOf(ID_LEAVE, ID_LINE, ID_SIGN, ID_PLACE, ID_REMINDER, ID_BOARD, ID_STEP) + (0 until LATE_SLOTS).map { ID_LATE + it }) cancel(context, id)
    }

    private fun show(context: Context, id: Int, alert: Alert, vibrate: Boolean, buttons: Boolean) {
        val notification = Notification.Builder(context, channel(context, alert.kind, vibrate))
            .setSmallIcon(R.drawable.ic_stat_train)
            .setColor(context.getColor(R.color.brand))
            .setContentTitle(alert.title)
            .setContentText(alert.text)
            .setStyle(Notification.BigTextStyle().bigText(alert.text))
            .setCategory(if (alert.kind == Alert.Kind.UPDATE) Notification.CATEGORY_STATUS else Notification.CATEGORY_REMINDER)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setShowWhen(true)
            .setAutoCancel(true)
            .setContentIntent(open(context, alert.screen, id))
        if (buttons && alert.kind == Alert.Kind.LEAVE) {
            notification.addAction(action(context, "Left home", tell(context, ActionReceiver.LEFT_HOME, null)))
            notification.addAction(action(context, "Leave today", tell(context, ActionReceiver.LEAVE_TODAY, null)))
        }
        if (buttons && alert.kind == Alert.Kind.PLACE && alert.tripId != null) {
            notification.addAction(action(context, "Missed it", missed(context, alert.tripId, id)))
            notification.addAction(action(context, "I'm on it", tell(context, ActionReceiver.ON_IT, alert.tripId)))
        }
        // An alert about a train that left hours ago only gets in the way.
        if (alert.kind != Alert.Kind.UPDATE) notification.setTimeoutAfter(2 * HOUR)
        manager(context).notify(id, notification.build())
    }

    // ---- lock-screen step ----

    /**
     * One quiet notification that stays for the trip. The clock on it counts by itself, so no minute wakes the app, and
     * Android takes it away at the end of the trip, also when the app is not running any more.
     */
    fun showStep(context: Context, note: StepNote, date: LocalDate, zone: ZoneId) {
        fun millis(minute: Int) = atMinute(date, minute).atZone(zone).toInstant().toEpochMilli()
        val left = millis(note.end) - System.currentTimeMillis()
        val extras = Bundle()
        extras.putBoolean(EXTRA_PROMOTE, true)
        extras.putString(EXTRA_SHORT_TEXT, note.short)
        val notification = Notification.Builder(context, STEP)
            .setSmallIcon(R.drawable.ic_stat_train)
            .setColor(context.getColor(R.color.brand))
            .setContentTitle(note.title)
            .setContentText(note.text)
            .setStyle(Notification.BigTextStyle().bigText(note.text))
            .setCategory(Notification.CATEGORY_NAVIGATION)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setWhen(millis(note.until))
            .setShowWhen(true)
            .setUsesChronometer(true)
            .setChronometerCountDown(true)
            .setContentIntent(open(context, "main", ID_STEP))
            .addExtras(extras)
        if (note.missed != null) notification.addAction(action(context, "Missed it", missed(context, note.missed, ID_STEP)))
        // The test plays another day, so the time left may make no sense there.
        notification.setTimeoutAfter(left.coerceIn(60_000L, 4 * HOUR))
        manager(context).notify(ID_STEP, notification.build())
    }

    fun removeStep(context: Context) = cancel(context, ID_STEP)

    fun stepIsThere(context: Context): Boolean = manager(context).activeNotifications.any { it.id == ID_STEP }

    // ---- what a tap does ----

    private fun action(context: Context, words: String, target: PendingIntent): Notification.Action =
        Notification.Action.Builder(Icon.createWithResource(context, R.drawable.ic_stat_train), words, target).build()

    /** Opens the app on that screen. */
    fun open(context: Context, screen: String, code: Int): PendingIntent = page(context, code) { putExtra(MainActivity.EXTRA_SCREEN, screen) }

    /** Opens the app, which then does the same as its own button "Missed it". */
    private fun missed(context: Context, tripId: String, code: Int): PendingIntent = page(context, MISSED_CODES + code) {
        putExtra(MainActivity.EXTRA_SCREEN, "main")
        putExtra(MainActivity.EXTRA_DO, "missed")
        putExtra(MainActivity.EXTRA_TRIP, tripId)
    }

    private fun page(context: Context, code: Int, fill: Intent.() -> Unit): PendingIntent = PendingIntent.getActivity(
        context,
        code,
        Intent(context, MainActivity::class.java)
            .setAction(MainActivity.ACTION_OPEN)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .apply(fill),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    /** Answers without opening the app. */
    private fun tell(context: Context, action: String, tripId: String?): PendingIntent {
        val intent = Intent(context, ActionReceiver::class.java).setAction(action).addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
        if (tripId != null) intent.putExtra(MainActivity.EXTRA_TRIP, tripId)
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    // ---- channels ----

    /**
     * Android fixes the vibration of a channel when the channel is made. So "Vibrate: off" in his settings needs
     * channels of its own. They are made on first use, so normally the phone lists only the usual ones.
     */
    private fun channel(context: Context, kind: Alert.Kind, vibrate: Boolean): String = when (kind) {
        Alert.Kind.UPDATE -> UPDATES
        Alert.Kind.LEAVE, Alert.Kind.REMINDER -> if (vibrate) LEAVE else quiet(context, LEAVE, "Leave home, no vibration")
        Alert.Kind.BOARD -> if (vibrate) BOARD else quiet(context, BOARD, "Read the board, no vibration")
        else -> if (vibrate) LATE else quiet(context, LATE, "Train is late, no vibration")
    }

    private fun quiet(context: Context, base: String, name: String): String {
        val id = base + "_quiet"
        manager(context).createNotificationChannel(loud(id, name, "Used when Vibrate is off in GoLocal", false))
        return id
    }

    private fun loud(id: String, name: String, about: String, vibrate: Boolean) =
        NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH).apply {
            description = about
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            if (vibrate) vibrationPattern = longArrayOf(0, 400, 200, 400)
            enableVibration(vibrate)
        }

    private const val MISSED_CODES = 200

    private fun manager(context: Context): NotificationManager = context.getSystemService(NotificationManager::class.java)
}
