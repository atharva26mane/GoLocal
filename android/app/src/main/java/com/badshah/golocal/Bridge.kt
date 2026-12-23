package com.badshah.golocal

import android.app.AlarmManager
import android.app.NotificationManager
import android.content.Context
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.VibratorManager
import android.webkit.JavascriptInterface
import com.badshah.golocal.logic.Alert
import com.badshah.golocal.logic.Json
import com.badshah.golocal.logic.Reminder
import com.badshah.golocal.logic.WatchEngine
import com.badshah.golocal.logic.Watches
import java.io.IOException
import java.time.LocalDate
import java.util.concurrent.Executors

/**
 * window.GoLocalNative, exactly as in web/src/bridge.ts. The web part calls it from its own thread, so nothing here
 * touches the screen directly. Only our own bundled page is ever loaded, see [MainActivity].
 */
internal class Bridge(private val activity: MainActivity) {
    private val app: Context = activity.applicationContext
    private val store = Phone.store(app)

    @JavascriptInterface
    fun get(key: String?): String? = key?.let { store.get(it) }

    @JavascriptInterface
    fun set(key: String?, json: String?) {
        if (key == null || json == null) return
        when (key) {
            Phone.TODAY -> setToday(json)
            Watches.WEEK, Watches.OLD -> setWatch(json)
            Reminder.KEY -> setReminder(json)
            else -> {
                store.set(key, json)
                if (key == Phone.TIMETABLE) Phone.inBackground { Alarms.reschedule(app) }
                if (key == Watches.DAYS) Phone.inBackground { Today.apply(app) }
            }
        }
    }

    @JavascriptInterface
    fun httpGet(reqId: String?, url: String?, timeoutMs: Int) {
        if (reqId == null) return
        // The page has nothing to ask while nobody sees it.
        if (!Events.onScreen) return activity.answer(reqId, 0, "")
        NET.execute {
            val reply = Phone.http.text(url ?: "", timeoutMs.coerceIn(1_000, 60_000))
            activity.answer(reqId, reply.status, reply.body)
        }
    }

    @JavascriptInterface
    fun setWatch(json: String?) {
        // The page sends its plan often. Only a new one is work.
        if (json != null && json == store.get(Watches.WEEK)) return
        Watches.save(store, json ?: "")
        Phone.inBackground {
            AlertRunner(app).planChanged()
            // The name of a holiday may be new.
            SwitchWidget.refresh(app)
        }
    }

    /** "Left home": no last call. */
    @JavascriptInterface
    fun leftHome() = Phone.inBackground { AlertRunner(app).leftHome() }

    @JavascriptInterface
    fun setReminder(json: String?) {
        if (json == null || Reminder.parse(json) == null) store.remove(Reminder.KEY) else store.set(Reminder.KEY, json)
        Phone.inBackground { Alarms.reschedule(app) }
    }

    @JavascriptInterface
    fun setToday(json: String?) {
        Today.write(app, json ?: "")
        Phone.inBackground { Today.apply(app) }
    }

    @JavascriptInterface
    fun syncTimetable(force: Boolean) = Phone.inBackground {
        Events.send("timetable", TimetableSync(app).run(force).toJson())
    }

    @JavascriptInterface
    fun permissions(): String = permissions(app)

    @JavascriptInterface
    fun request(which: String?) {
        if (which != null) activity.runOnUiThread { activity.ask(which) }
    }

    @JavascriptInterface
    fun testAlert() {
        val engine = Phone.engine(app)
        val first = engine.legsFor(engine.routine, LocalDate.now()).firstOrNull()
        val words = first?.let { WatchEngine.leaveAlert(it.copy(runs = true)).text } ?: "Catch the 7:23 to Panvel, platform 1."
        Notifier.test(app, Alert(Alert.Kind.LEAVE, "Leave home now", "$words This is a test.", "main", 0), engine.vibrate)
    }

    @JavascriptInterface
    fun openUrl(url: String?) {
        if (url != null) activity.runOnUiThread { activity.openOutside(url) }
    }

    @JavascriptInterface
    fun systemBars(dark: Boolean) = activity.runOnUiThread { activity.paint(dark) }

    @JavascriptInterface
    fun vibrate(ms: Int) {
        if (ms <= 0) return
        app.getSystemService(VibratorManager::class.java).defaultVibrator
            .vibrate(VibrationEffect.createOneShot(ms.coerceAtMost(1_000).toLong(), VibrationEffect.DEFAULT_AMPLITUDE))
    }

    @JavascriptInterface
    fun version(): String = BuildConfig.VERSION_NAME

    @JavascriptInterface
    fun pinWidget(): Boolean = SwitchWidget.pin(app)

    @JavascriptInterface
    fun exit() = activity.runOnUiThread { activity.leave() }

    /** One position for the page. Only while he sees the app. */
    @JavascriptInterface
    fun locate(reqId: String?) {
        if (reqId == null) return
        Phone.inBackground { activity.place(reqId, if (Events.onScreen) Place.json(app) else "{\"ok\":false,\"why\":\"off\"}") }
    }

    @JavascriptInterface
    fun saveFile(name: String?, json: String?) {
        if (name == null || json == null) return
        try {
            Backup.keep(app, json)
        } catch (e: IOException) {
            Events.send("file", "{\"ok\":false,\"error\":\"write\"}")
            return
        }
        activity.runOnUiThread { activity.askWhereToSave(name) }
    }

    @JavascriptInterface
    fun openFile() = activity.runOnUiThread { activity.askWhichFile() }

    @JavascriptInterface
    fun checkUpdate() = Phone.inBackground { Events.send("update", Updates.check(app)) }

    @JavascriptInterface
    fun installUpdate() = activity.runOnUiThread { activity.installUpdate() }

    companion object {
        const val NAME = "GoLocalNative"
        private val NET = Executors.newFixedThreadPool(4)

        fun permissions(context: Context): String = Json.write(
            linkedMapOf(
                "notifications" to context.getSystemService(NotificationManager::class.java).areNotificationsEnabled(),
                "exactAlarms" to context.getSystemService(AlarmManager::class.java).canScheduleExactAlarms(),
                "location" to Place.permission(context),
                "battery" to context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName),
            ),
        )
    }
}
