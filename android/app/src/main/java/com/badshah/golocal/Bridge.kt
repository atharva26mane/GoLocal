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
import com.badshah.golocal.logic.WatchEngine
import com.badshah.golocal.logic.Watches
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
            Watches.LAST -> setWatch(json)
            else -> {
                store.set(key, json)
                if (key == Phone.TIMETABLE) reschedule()
            }
        }
    }

    @JavascriptInterface
    fun httpGet(reqId: String?, url: String?, timeoutMs: Int) {
        if (reqId == null) return
        NET.execute {
            val reply = Phone.http.text(url ?: "", timeoutMs.coerceIn(1_000, 60_000))
            activity.answer(reqId, reply.status, reply.body)
        }
    }

    @JavascriptInterface
    fun setWatch(json: String?) {
        Watches.save(store, json ?: "")
        reschedule()
    }

    @JavascriptInterface
    fun setToday(json: String?) {
        Today.write(app, json ?: "")
        Phone.inBackground { Today.apply(app) }
    }

    @JavascriptInterface
    fun syncTimetable(force: Boolean) = Phone.inBackground {
        val outcome = TimetableSync(app).run(force)
        if (!outcome.ok) SyncWorker.enqueue(app, restart = false)
        Events.send("timetable", outcome.toJson())
    }

    @JavascriptInterface
    fun permissions(): String = permissions(app)

    @JavascriptInterface
    fun request(which: String?) {
        if (which != null) activity.runOnUiThread { activity.ask(which) }
    }

    @JavascriptInterface
    fun testAlert() {
        val plan = Watches.morning(store)
        val words = plan?.takeIf { it.legs.isNotEmpty() }
            ?.let { WatchEngine.leaveAlert(Watches.engine(store).legsFor(it, LocalDate.now()).first().copy(runs = true)).text }
            ?: "Catch the 7:23 to Panvel, platform 1."
        Notifier.test(app, Alert(Alert.Kind.LEAVE, "Leave home now", "$words This is a test.", "main", 0), plan?.vibrate != false)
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

    private fun reschedule() = Phone.inBackground { Alarms.reschedule(app) }

    companion object {
        const val NAME = "GoLocalNative"
        private val NET = Executors.newFixedThreadPool(4)

        fun permissions(context: Context): String = Json.write(
            linkedMapOf(
                "notifications" to context.getSystemService(NotificationManager::class.java).areNotificationsEnabled(),
                "exactAlarms" to context.getSystemService(AlarmManager::class.java).canScheduleExactAlarms(),
                "battery" to context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName),
            ),
        )
    }
}
