package com.badshah.golocal

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import com.badshah.golocal.logic.Alert
import com.badshah.golocal.logic.Button
import com.badshah.golocal.logic.Reply
import com.badshah.golocal.logic.Sound
import com.badshah.golocal.logic.Sounds
import com.badshah.golocal.logic.StepNote
import com.badshah.golocal.logic.Tap
import com.badshah.golocal.logic.Voice
import com.badshah.golocal.logic.Way
import com.badshah.golocal.logic.atMinute
import java.time.LocalDate
import java.time.ZoneId

/**
 * The notifications: the alerts, each with its own choice "ring, vibrate or silent"; "updates" (normal); "replies" (what
 * takes the place of a pressed alert) and "step" (silent, on the lock screen).
 */
internal object Notifier {
    const val UPDATES = "updates"
    const val STEP = "step"
    const val REPLIES = "replies"

    /** The channels from before the choice. In use only until the app has been opened once after that update. */
    const val LEAVE = "leave"
    const val LATE = "late"
    const val BOARD = "board"
    private val OLD = listOf(LEAVE, LATE, BOARD, "leave_quiet", "late_quiet", "board_quiet")
    const val ID_LEAVE = 1
    const val ID_LATE = 10
    const val ID_LINE = 20
    const val ID_SIGN = 21
    const val ID_PLACE = 22
    const val ID_REMINDER = 23
    const val ID_BOARD = 24
    const val ID_DOWN = 25
    const val ID_ASK = 26
    const val ID_REPLY = 27
    const val ID_HOP = 28
    const val ID_BAG = 29
    const val ID_UPDATE = 30
    const val ID_TEST = 40
    const val ID_STEP = 50

    /** Not a notification: the buttons of the widget need numbers of their own. */
    const val ID_WIDGET = 60
    private const val LATE_SLOTS = 4
    private const val MINUTE = 60_000L
    private const val HOUR = 60 * MINUTE
    private const val SHORT_MS = 4_000L

    /** Names of Android 16 (API 36), for its "Live Update" on the lock screen and in the status bar. Older phones ignore them. */
    const val EXTRA_PROMOTE = "android.requestPromotedOngoing"
    const val EXTRA_SHORT_TEXT = "android.shortCriticalText"

    fun createChannels(context: Context) {
        val manager = manager(context)
        manager.createNotificationChannel(
            NotificationChannel(UPDATES, "Timetable changes", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "When the times of your usual trains change"
            },
        )
        manager.createNotificationChannel(quiet(STEP, "Current step", "What to do now, on the lock screen, without a sound"))
        manager.createNotificationChannel(quiet(REPLIES, "After your tap", "Says that your answer is saved, and what to do now"))
    }

    private fun quiet(id: String, name: String, about: String) = NotificationChannel(id, name, NotificationManager.IMPORTANCE_LOW).apply {
        description = about
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        setShowBadge(false)
        setSound(null, null)
        enableVibration(false)
    }

    /** His choice "ring, vibrate or silent" is known, so the channels from before it are of no use any more. */
    fun dropOldChannels(context: Context) {
        val manager = manager(context)
        for (id in OLD) manager.deleteNotificationChannel(id)
    }

    fun hasOldChannels(context: Context): Boolean = manager(context).notificationChannels.any { it.id in OLD }

    private fun idOf(alert: Alert): Int = when (alert.kind) {
        Alert.Kind.LEAVE -> ID_LEAVE
        Alert.Kind.LATE -> ID_LATE + alert.slot
        Alert.Kind.LINE -> ID_LINE
        Alert.Kind.SIGN -> ID_SIGN
        Alert.Kind.PLACE -> ID_PLACE
        Alert.Kind.REMINDER -> ID_REMINDER
        Alert.Kind.BOARD -> ID_BOARD
        Alert.Kind.DOWN -> ID_DOWN
        Alert.Kind.HOP -> ID_HOP
        Alert.Kind.BAG -> ID_BAG
        Alert.Kind.ASK -> ID_ASK
        Alert.Kind.UPDATE -> ID_UPDATE
    }

    /**
     * [open] false: before the phone is unlocked for the first time. Then nothing in the app could answer a button or end
     * the ringing, so there are no buttons and it rings only once.
     */
    fun post(context: Context, alert: Alert, voice: Voice, open: Boolean = true) =
        show(context, idOf(alert), if (open) alert else alert.copy(buttons = emptyList()), voice, repeat = open)

    /** The "Try it" buttons in Settings. */
    fun test(context: Context, alert: Alert, voice: Voice) = show(context, ID_TEST, alert, voice, repeat = true)

    fun cancel(context: Context, id: Int) {
        manager(context).cancel(id)
        Alarms.dropHush(context, id)
    }

    /** Leave today: alerts about today's trip make no sense any more. */
    fun clearTrip(context: Context) {
        val alerts = listOf(ID_LEAVE, ID_LINE, ID_SIGN, ID_PLACE, ID_REMINDER, ID_BOARD, ID_DOWN, ID_HOP, ID_BAG, ID_ASK, ID_REPLY, ID_STEP)
        for (id in alerts + (0 until LATE_SLOTS).map { ID_LATE + it }) cancel(context, id)
    }

    /** He has answered, here or on the step or on the widget: the alert with the same question goes, and stops ringing. */
    fun answered(context: Context, what: String) {
        val ids = when (what) {
            Tap.LEFT -> listOf(ID_LEAVE)
            Tap.ON, Tap.SEAT -> listOf(ID_LEAVE, ID_PLACE)
            Tap.SAME, Tap.ELSEWHERE -> listOf(ID_BOARD)
            Tap.OFF, Tap.STUCK -> listOf(ID_BOARD, ID_DOWN, ID_HOP, ID_BAG)
            Tap.HOP -> listOf(ID_HOP)
            Tap.BAG -> listOf(ID_BAG)
            Tap.EASY, Tap.PUSH -> listOf(ID_ASK)
            else -> emptyList()
        }
        for (id in ids) cancel(context, id)
    }

    /** He has the app in front of him, and it shows and asks the same things. So nothing rings on, and nothing asks twice. */
    fun seen(context: Context) {
        for (it in manager(context).activeNotifications) {
            if (it.id == ID_ASK || it.notification.flags and Notification.FLAG_INSISTENT != 0) cancel(context, it.id)
        }
    }

    /** One silent line in the place of the alert that he has just answered. */
    fun reply(context: Context, reply: Reply) {
        val notification = Notification.Builder(context, REPLIES)
            .setSmallIcon(R.drawable.ic_stat_train)
            .setColor(context.getColor(R.color.brand))
            .setContentTitle(reply.title)
            .setCategory(Notification.CATEGORY_STATUS)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setShowWhen(false)
            .setAutoCancel(true)
            .setContentIntent(open(context, "main", ID_REPLY))
            .setTimeoutAfter(if (reply.stays) 30 * MINUTE else SHORT_MS)
        if (reply.text.isNotEmpty()) {
            notification.setContentText(reply.text)
            notification.setStyle(Notification.BigTextStyle().bigText(reply.text))
        }
        manager(context).notify(ID_REPLY, notification.build())
    }

    private fun show(context: Context, id: Int, alert: Alert, voice: Voice, repeat: Boolean) {
        val rings = voice.sound == Sound.RING && alert.kind != Alert.Kind.UPDATE
        val notification = Notification.Builder(context, channel(context, alert.kind, voice))
            .setSmallIcon(R.drawable.ic_stat_train)
            .setColor(context.getColor(R.color.brand))
            .setContentTitle(alert.title)
            .setContentText(alert.text)
            .setStyle(Notification.BigTextStyle().bigText(alert.text))
            .setCategory(if (alert.kind == Alert.Kind.UPDATE) Notification.CATEGORY_STATUS else if (rings) Notification.CATEGORY_ALARM else Notification.CATEGORY_REMINDER)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setShowWhen(true)
            .setAutoCancel(true)
            .setContentIntent(open(context, alert.screen, id))
        alert.buttons.forEachIndexed { i, button -> notification.addAction(action(context, button.words, press(context, button, id, i))) }
        if (id == ID_TEST && rings) notification.addAction(action(context, "Stop", tell(context, ActionReceiver.STOP, null, id, 0)))
        // An alert about a train that left hours ago only gets in the way.
        when (alert.kind) {
            Alert.Kind.UPDATE -> Unit
            Alert.Kind.DOWN, Alert.Kind.HOP, Alert.Kind.BAG -> notification.setTimeoutAfter(15 * MINUTE)
            else -> notification.setTimeoutAfter(2 * HOUR)
        }
        val built = notification.build()
        if (rings && repeat) {
            // Sound and vibration start again and again until he does something. Android has no limit for that, so an
            // alarm of our own makes it quiet.
            built.flags = built.flags or Notification.FLAG_INSISTENT
            Alarms.hushLater(context, id, alert)
        }
        manager(context).notify(id, built)
    }

    /** It rang long enough. The alert stays, with its buttons, but without a sound. */
    fun hush(context: Context, id: Int, alert: Alert) {
        val manager = manager(context)
        if (manager.activeNotifications.none { it.id == id }) return
        // Taken away first: that surely ends the sound and the vibration.
        manager.cancel(id)
        show(context, id, alert, Voice(Sound.SILENT), repeat = false)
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
        if (note.short != null) extras.putString(EXTRA_SHORT_TEXT, note.short)
        val notification = Notification.Builder(context, STEP)
            .setSmallIcon(R.drawable.ic_stat_train)
            .setColor(note.step.color)
            .setContentTitle(note.title)
            .setContentText(note.text)
            .setStyle(note.way?.let { bar(it) } ?: Notification.BigTextStyle().bigText(note.text))
            .setCategory(Notification.CATEGORY_NAVIGATION)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setWhen(millis(note.until))
            .setShowWhen(true)
            .setUsesChronometer(true)
            .setChronometerCountDown(true)
            .setContentIntent(open(context, note.screen, ID_STEP))
            .addExtras(extras)
        if (note.button != null) notification.addAction(action(context, note.button.words, press(context, note.button, ID_STEP, 0)))
        if (note.missed != null) notification.addAction(action(context, "Missed it", missed(context, note.missed, ID_STEP)))
        // The test plays another day, so the time left may make no sense there.
        notification.setTimeoutAfter(left.coerceIn(60_000L, 4 * HOUR))
        manager(context).notify(ID_STEP, notification.build())
    }

    /**
     * The way as a bar with the place of the change, a style of Android 16 (API 36). The app is built with the names of
     * API 35, so it is asked for by name. Null on older phones, and when anything about it is different than expected.
     */
    private fun bar(way: Way): Notification.Style? {
        if (Build.VERSION.SDK_INT < 36) return null
        return try {
            val number = Int::class.javaPrimitiveType!!
            val style = Class.forName("android.app.Notification\$ProgressStyle")
            val segment = Class.forName("android.app.Notification\$ProgressStyle\$Segment")
            val point = Class.forName("android.app.Notification\$ProgressStyle\$Point")
            val segments = way.parts.map { part ->
                val one = segment.getConstructor(number).newInstance(part.minutes)
                segment.getMethod("setColor", number).invoke(one, part.color)
                one
            }
            val points = way.changes.map { point.getConstructor(number).newInstance(it) }
            val out = style.getConstructor().newInstance()
            style.getMethod("setProgressSegments", List::class.java).invoke(out, segments)
            style.getMethod("setProgressPoints", List::class.java).invoke(out, points)
            style.getMethod("setProgress", number).invoke(out, way.at)
            out as? Notification.Style
        } catch (e: ReflectiveOperationException) {
            Log.w(Phone.TAG, "No bar on this phone", e)
            null
        } catch (e: RuntimeException) {
            Log.w(Phone.TAG, "No bar on this phone", e)
            null
        }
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

    /** [from]: the notification (or the widget) of the button. [index]: its place there. Together they are its number. */
    fun press(context: Context, button: Button, from: Int, index: Int): PendingIntent = when (button.what) {
        Button.MISSED -> missed(context, button.tripId.orEmpty(), from)
        Button.NOT_TODAY -> tell(context, ActionReceiver.LEAVE_TODAY, button, from, index)
        Button.ON_IT -> tell(context, ActionReceiver.ON_IT, button, from, index)
        else -> tell(context, ActionReceiver.ANSWER, button, from, index)
    }

    /**
     * Answers without opening the app. Android takes two of these for the same one when only their extras differ, so every
     * button has a number of its own.
     */
    private fun tell(context: Context, action: String, button: Button?, from: Int, index: Int): PendingIntent {
        val intent = Intent(context, ActionReceiver::class.java).setAction(action).addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
            .putExtra(ActionReceiver.EXTRA_FROM, from)
        if (button != null) {
            intent.putExtra(ActionReceiver.EXTRA_WHAT, button.what)
            if (button.tripId != null) intent.putExtra(MainActivity.EXTRA_TRIP, button.tripId)
        }
        return PendingIntent.getBroadcast(context, BUTTON_CODES + from * 10 + index, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    // ---- channels ----

    private val NAMES = mapOf(
        Sounds.LEAVE to "Leave home", Sounds.BOARD to "Read the board", Sounds.DOWN to "Get down", Sounds.BAG to "Take your bag",
        Sounds.LATE to "Train is late", Sounds.ASK to "Was it easy?",
    )

    /**
     * Android fixes the sound and the vibration of a channel when the channel is made. So every alert has one channel for
     * each way to call him. They are made on first use, so the phone lists only those that he uses.
     */
    private fun channel(context: Context, kind: Alert.Kind, voice: Voice): String {
        val alert = kind.sound ?: return UPDATES
        val sound = voice.sound ?: return oldChannel(context, alert, voice.vibrate)
        val id = channelId(alert, sound)
        val importance = if (sound == Sound.SILENT) NotificationManager.IMPORTANCE_DEFAULT else NotificationManager.IMPORTANCE_HIGH
        val channel = NotificationChannel(id, "${NAMES[alert]}: ${sound.id}", importance)
        channel.description = "Chosen in GoLocal, Settings, Alerts"
        channel.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        if (sound == Sound.RING) {
            val use = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
            channel.setSound(alarmSound(context), use)
        } else {
            channel.setSound(null, null)
        }
        if (sound != Sound.SILENT) channel.vibrationPattern = Sounds.pattern(alert)
        channel.enableVibration(sound != Sound.SILENT)
        manager(context).createNotificationChannel(channel)
        return id
    }

    fun channelId(alert: String, sound: Sound): String = alert + "_" + sound.id

    /** The alarm sound of the phone. When he has none there, his ringtone. */
    private fun alarmSound(context: Context): Uri? {
        val alarm = try {
            RingtoneManager.getActualDefaultRingtoneUri(context, RingtoneManager.TYPE_ALARM)
        } catch (e: RuntimeException) {
            null
        }
        return RingtoneManager.getDefaultUri(if (alarm != null) RingtoneManager.TYPE_ALARM else RingtoneManager.TYPE_RINGTONE)
    }

    /** As in version 2.0: the notification sound of the phone, and a vibration when that is on in his settings. */
    private fun oldChannel(context: Context, alert: String, vibrate: Boolean): String {
        val id = if (vibrate) alert else alert + "_quiet"
        val channel = NotificationChannel(id, NAMES[alert] + if (vibrate) "" else ", no vibration", NotificationManager.IMPORTANCE_HIGH)
        channel.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        if (vibrate) channel.vibrationPattern = longArrayOf(0, 400, 200, 400)
        channel.enableVibration(vibrate)
        manager(context).createNotificationChannel(channel)
        return id
    }

    private const val MISSED_CODES = 200
    private const val BUTTON_CODES = 1000

    private fun manager(context: Context): NotificationManager = context.getSystemService(NotificationManager::class.java)
}
