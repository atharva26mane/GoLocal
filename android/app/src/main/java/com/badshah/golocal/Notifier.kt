package com.badshah.golocal

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import com.badshah.golocal.logic.Alert

/** The three kinds of notifications: "leave" and "late" (loud, vibrating) and "updates" (normal). */
internal object Notifier {
    const val LEAVE = "leave"
    const val LATE = "late"
    const val UPDATES = "updates"
    const val ID_LEAVE = 1
    const val ID_LATE = 10
    const val ID_UPDATE = 30
    const val ID_TEST = 40
    private const val LATE_SLOTS = 4
    private const val HOUR = 60 * 60_000L

    fun createChannels(context: Context) {
        val manager = manager(context)
        manager.createNotificationChannel(loud(LEAVE, "Leave home", "Rings when it is time to leave for the train", true))
        manager.createNotificationChannel(loud(LATE, "Train is late", "When a train of your plan runs late", true))
        manager.createNotificationChannel(
            NotificationChannel(UPDATES, "Timetable changes", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "When the times of your usual trains change"
            },
        )
    }

    fun post(context: Context, alert: Alert, vibrate: Boolean) {
        val id = when (alert.kind) {
            Alert.Kind.LEAVE -> ID_LEAVE
            Alert.Kind.LATE -> ID_LATE + alert.slot
            Alert.Kind.UPDATE -> ID_UPDATE
        }
        show(context, id, alert, vibrate)
    }

    /** The "Test alert" button in Settings. */
    fun test(context: Context, alert: Alert, vibrate: Boolean) = show(context, ID_TEST, alert, vibrate)

    /** Leave today: alerts about today's trip make no sense any more. */
    fun clearTrip(context: Context) {
        val manager = manager(context)
        manager.cancel(ID_LEAVE)
        for (i in 0 until LATE_SLOTS) manager.cancel(ID_LATE + i)
    }

    private fun show(context: Context, id: Int, alert: Alert, vibrate: Boolean) {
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
        // An alert about a train that left hours ago only gets in the way.
        if (alert.kind != Alert.Kind.UPDATE) notification.setTimeoutAfter(2 * HOUR)
        manager(context).notify(id, notification.build())
    }

    /** Opens the app on that screen. */
    fun open(context: Context, screen: String, code: Int): PendingIntent = PendingIntent.getActivity(
        context,
        code,
        Intent(context, MainActivity::class.java)
            .setAction(MainActivity.ACTION_OPEN)
            .putExtra(MainActivity.EXTRA_SCREEN, screen)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    /**
     * Android fixes the vibration of a channel when the channel is made. So "Vibrate: off" in his settings needs
     * channels of its own. They are made on first use, so normally the phone lists only the three.
     */
    private fun channel(context: Context, kind: Alert.Kind, vibrate: Boolean): String = when (kind) {
        Alert.Kind.UPDATE -> UPDATES
        Alert.Kind.LEAVE -> if (vibrate) LEAVE else quiet(context, LEAVE, "Leave home, no vibration")
        Alert.Kind.LATE -> if (vibrate) LATE else quiet(context, LATE, "Train is late, no vibration")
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

    private fun manager(context: Context): NotificationManager = context.getSystemService(NotificationManager::class.java)
}
