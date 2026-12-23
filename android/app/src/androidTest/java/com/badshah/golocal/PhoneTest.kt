package com.badshah.golocal

import android.Manifest
import android.app.Activity
import android.app.Application
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Bundle
import android.os.SystemClock
import android.view.View
import android.widget.FrameLayout
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiSelector
import com.badshah.golocal.logic.AlertState
import com.badshah.golocal.logic.Json
import com.badshah.golocal.logic.LiveReport
import com.badshah.golocal.logic.SyncLog
import com.badshah.golocal.logic.Timetable
import com.badshah.golocal.logic.TodayOverride
import com.badshah.golocal.logic.Trip
import com.badshah.golocal.logic.Watches
import com.badshah.golocal.logic.WidgetText
import com.badshah.golocal.logic.fmt
import com.badshah.golocal.logic.isWeekend
import com.badshah.golocal.logic.text
import com.badshah.golocal.logic.weekday
import com.badshah.golocal.logic.whole
import java.io.File
import java.time.Clock
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.FixMethodOrder
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.MethodSorters

/**
 * Runs in the app on the emulator (tools/ci/emulator.sh). It uses the same classes as the real alarms, only with a
 * clock and live answers of its own. What it saw is written to files/ci, which the build collects.
 */
@RunWith(AndroidJUnit4::class)
@FixMethodOrder(MethodSorters.NAME_ASCENDING)
class PhoneTest {
    private val test = InstrumentationRegistry.getInstrumentation()
    private val app: Context = test.targetContext
    private val device = UiDevice.getInstance(test)
    private val store = Phone.store(app)
    private val out = File(app.filesDir, "ci").apply { mkdirs() }
    private val notes: NotificationManager = app.getSystemService(NotificationManager::class.java)

    /** The app's screen, also when a notification opened it. */
    @Volatile
    private var screen: MainActivity? = null
    private val tracker = object : Application.ActivityLifecycleCallbacks {
        override fun onActivityCreated(activity: Activity, state: Bundle?) {
            if (activity is MainActivity) screen = activity
        }

        override fun onActivityDestroyed(activity: Activity) {
            if (activity === screen) screen = null
        }

        override fun onActivityStarted(activity: Activity) = Unit
        override fun onActivityResumed(activity: Activity) = Unit
        override fun onActivityPaused(activity: Activity) = Unit
        override fun onActivityStopped(activity: Activity) = Unit
        override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit
    }

    /** A coming weekday, so that nothing of the real day gets mixed in. */
    private val day: LocalDate = generateSequence(LocalDate.now().plusDays(1)) { it.plusDays(1) }.first { !isWeekend(it) }

    @Before
    fun prepare() {
        (app.applicationContext as Application).registerActivityLifecycleCallbacks(tracker)
        test.uiAutomation.grantRuntimePermission(app.packageName, Manifest.permission.POST_NOTIFICATIONS)
        notes.cancelAll()
        store.remove(Phone.TODAY)
        store.remove(Phone.ALERT_STATE)
    }

    @After
    fun close() {
        screen?.let { a -> test.runOnMainSync { a.finish() } }
        waitFor("the app closes", 25_000) { screen == null }
        (app.applicationContext as Application).unregisterActivityLifecycleCallbacks(tracker)
        store.remove(Phone.ALERT_STATE)
        store.remove(Phone.TODAY)
    }

    // ---- the app and the bridge ----

    @Test
    fun a1_opensAndShowsThePage() {
        openApp()
        save("page.txt", js("document.body.innerText"))
        save("webview.txt", js("navigator.userAgent"))
        assertEquals("true", js("!!window.GoLocalNative&&!!window.__golocal"))
        assertEquals("the insets are there", "true", js("getComputedStyle(document.documentElement).getPropertyValue('--sat').trim().endsWith('px')"))
        SystemClock.sleep(1500)
        shot("1-main")
        for ((i, name) in listOf("Trips", "Settings", "Today").withIndex()) {
            val found = js(
                "(function(){var b=[].slice.call(document.querySelectorAll('nav button,nav a,[role=tab],button,a'))" +
                    ".filter(function(e){return e.innerText.trim()==='$name'})[0];if(b)b.click();return !!b})()",
            )
            SystemClock.sleep(800)
            if (found == "true") shot("${i + 2}-${name.lowercase()}")
        }
        // The web part must have told Android which trains to look after.
        save("watch.json", store.get(Watches.MORNING) ?: store.get(Watches.TRIP) ?: "none")
        assertNotNull("setWatch was never called", store.get(Watches.LAST))
    }

    @Test
    fun a2_bridgeKeepsAndGuards() {
        openApp()
        js("GoLocalNative.set('selftest',JSON.stringify({a:'x\"y'}))")
        assertEquals("{\"a\":\"x\\\"y\"}", store.get("selftest"))
        assertEquals("x\"y", js("JSON.parse(GoLocalNative.get('selftest')).a"))
        assertEquals("true", js("GoLocalNative.get('nothing_here')==null"))
        assertEquals("true", js("(function(){GoLocalNative.set('../evil','1');return GoLocalNative.get('../evil')==null})()"))
        store.remove("selftest")
        assertEquals("another site is refused", 0, fetch("https://example.com/", 5000).first)
        assertEquals("not encrypted is refused", 0, fetch("http://m-indicator.online/data/trains.json", 5000).first)
        val may = Json.obj(js("GoLocalNative.permissions()"))!!
        assertEquals(true, may["notifications"])
        assertEquals(true, may["exactAlarms"])
        assertEquals(BuildConfig.VERSION_NAME, js("GoLocalNative.version()"))
        js("GoLocalNative.testAlert()")
        waitFor("test alert") { titles().any { it.startsWith("Leave home now / ") } }
        // The page cannot leave our own address.
        js("location.href='https://example.com/'")
        SystemClock.sleep(1000)
        assertTrue(js("location.href").startsWith("https://appassets.androidplatform.net/assets/www/"))
    }

    @Test
    fun a5_liveAnswersForRandomTrains() {
        openApp()
        val now = LocalDateTime.now(ZoneId.of("Asia/Kolkata"))
        val minute = now.hour * 60 + now.minute
        val today = weekday(now.toLocalDate())
        val table = Timetable.parse(store.get(Phone.TIMETABLE))!!
        fun Trip.running() = today in days && stops.first().time <= minute && stops.last().time >= minute
        val picked = table.trips.filter { it.running() }.shuffled().take(8).ifEmpty { table.trips.shuffled().take(2) }
        val lines = ArrayList<String>()
        lines.add("India time $now, ${table.trips.count { it.running() }} of ${table.trips.size} trains running, timetable from ${table.source}")
        var answers = 0
        for (trip in picked) {
            val (status, body) = fetch(LiveFetcher.url(trip.id, trip.line), 12_000)
            val report = LiveReport.parse(trip.id, status, body, System.currentTimeMillis())
            if (status != 0) answers++
            lines.add("${trip.id} ${trip.line} ${trip.stops.first().code} ${fmt(trip.stops.first().time)} -> ${trip.stops.last().code}: HTTP $status, ${report.reason}, delay ${report.delay}, ${body.take(300)}")
            SystemClock.sleep(1000)
        }
        save("live.txt", lines.joinToString("\n"))
        assumeTrue("The site could not be reached from this machine", answers > 0)
    }

    @Test
    fun a4_updatesTheTimetableFromTheRealSite() {
        val before = store.get(Phone.TIMETABLE)
        val outcome = TimetableSync(app).run(force = true)
        val after = Timetable.parse(store.get(Phone.TIMETABLE))
        save("sync.txt", "${outcome.toJson()}\n${store.get(Phone.SYNC)}\n${after?.source} ${after?.fetchedAt} ${after?.etag} ${after?.trips?.size} trains\n${titles()}")
        assertNotNull("there is always a usable timetable", after)
        if (!outcome.ok) assertEquals("a failed update changes nothing", before, store.get(Phone.TIMETABLE))
        assertFalse("the site answered, but the timetable was refused: see sync.txt and logcat.txt", outcome.error == "data" || outcome.error == "error")
        assumeTrue("The site could not be reached from this machine: ${outcome.error}", outcome.ok)
        assertEquals("web", after!!.source)
        assertTrue(after.trips.size > 150)
        assertNotNull(SyncLog.parse(store.get(Phone.SYNC)).lastOkAt)
        assertFalse(TimetableSync(app).isDue())
        assertFalse("a second try the same day does nothing", TimetableSync(app).run(force = false).updated)
    }

    // ---- alerts ----

    @Test
    fun b1_leaveAlert() {
        val (first, _) = usual()
        val said = AlertRunner(app, clock(first - 13), { emptyMap() }, { }).leave()
        assertEquals("Leave home now", said.single().title)
        assertTrue(said.single().text, said.single().text.startsWith("Catch the ${fmt(first)} to Panvel"))
        waitFor("leave alert") { titles().any { it == "Leave home now / " + said.single().text } }
        assertEquals(Notifier.LEAVE, notes.activeNotifications.single { it.id == Notifier.ID_LEAVE }.notification.channelId)
        assertEquals("never twice", 0, AlertRunner(app, clock(first - 12), { emptyMap() }, { }).leave().size)
        shade("5-leave-alert")
    }

    @Test
    fun b2_lateAlerts() {
        val (first, second) = usual()
        Events.visible = false
        val plan = Watches.morning(store)!!
        val id = plan.legs[0].tripId
        fun round(minute: Int, delay: Int) = clock(minute).let { c ->
            AlertRunner(app, c, { legs -> legs.filter { it.tripId == id }.associate { it.tripId to LiveReport(delay, c.millis(), "ok") } }, { }).check()
        }
        assertEquals(emptyList<Any>(), round(first - 18, 2))
        assertEquals("You still catch the ${fmt(second)} at Panvel.", round(first - 15, 8).single().text)
        assertEquals(emptyList<Any>(), round(first - 12, 9))
        val lost = round(first - 9, 15).single()
        assertEquals("Your ${fmt(first)} is 15 min late", lost.title)
        assertEquals("You would miss the ${fmt(second)}. Tap to choose another way.", lost.text)
        waitFor("late alert") { titles().any { it == lost.title + " / " + lost.text } }
        shade("6-late-alert")

        // Tapping it opens the app.
        // A real tap: Android refuses to open a screen when the app itself sends this from the background.
        device.openNotification()
        val row = device.findObject(UiSelector().text(lost.title))
        assertTrue("the alert is in the list", row.waitForExists(15_000))
        SystemClock.sleep(1000)
        row.click()
        waitFor("the app opens") { Events.visible }
        SystemClock.sleep(3000)
        shot("7-after-tap")
        device.pressHome()

        // "Leave today" silences everything and takes the alerts away.
        Events.visible = false
        store.set(Phone.TODAY, TodayOverride(day, false).toJson())
        assertEquals(emptyList<Any>(), round(first - 6, 30))
        store.set(Phone.TODAY, TodayOverride(LocalDate.now(), false).toJson())
        Today.apply(app)
        waitFor("alerts are gone") { notes.activeNotifications.none { it.id == Notifier.ID_LATE } }
    }

    @Test
    fun b3_realReceiversAndRestart() {
        usual()
        Alarms.cancelAll(app)
        store.remove(Phone.ALARMS)
        SystemReceiver().onReceive(app, Intent(Intent.ACTION_BOOT_COMPLETED))
        waitFor("alarms after a restart") { store.get(Phone.ALARMS) != null }
        val times = Json.obj(store.get(Phone.ALARMS))!!
        save("alarms.txt", store.get(Phone.ALARMS) + "\n" + device.executeShellCommand("dumpsys alarm"))
        for (name in listOf("leave", "check", "day")) assertNotNull(name, times[name])
        assertTrue("leave home at 13 minutes before the train", LocalDateTime.parse(times.text("leave")).minute == (usual().first - 13) % 60)

        // The real receivers with the real clock: nothing may crash, and the next alarms must be there afterwards.
        for (action in listOf(Alarms.DAY, Alarms.CHECK, Alarms.LEAVE)) {
            store.remove(Phone.ALARMS)
            AlarmReceiver().onReceive(app, Intent(action))
            waitFor("alarms after $action") { store.get(Phone.ALARMS) != null }
        }
    }

    // ---- widget ----

    @Test
    fun c1_widgetSwitch() {
        val before = WidgetText.of(LocalDate.now(), Today.current(app)).on
        SwitchWidget().onReceive(app, Intent(SwitchWidget.TOGGLE))
        waitFor("switched") { WidgetText.of(LocalDate.now(), Today.current(app)).on != before }
        assertNotNull(store.get(Phone.TODAY))
        SystemClock.sleep(500)
        SwitchWidget().onReceive(app, Intent(SwitchWidget.TOGGLE))
        waitFor("switched back") { WidgetText.of(LocalDate.now(), Today.current(app)).on == before }
        assertEquals("back to normal leaves nothing behind", null, store.get(Phone.TODAY))
    }

    @Test
    fun c2_widgetLooks() {
        val wed = LocalDate.of(2026, 12, 23)
        val sat = LocalDate.of(2026, 12, 26)
        val states = listOf(
            "on" to WidgetText.of(wed, null),
            "off" to WidgetText.of(wed, TodayOverride(wed, false)),
            "weekend" to WidgetText.of(sat, null),
        )
        for (night in listOf(false, true)) {
            val config = Configuration(app.resources.configuration).apply {
                val mode = if (night) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO
                uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or mode
            }
            val home = app.createConfigurationContext(config)
            for ((name, words) in states) test.runOnMainSync {
                val box = FrameLayout(home)
                box.addView(SwitchWidget.views(home, words).apply(home, box))
                val scale = home.resources.displayMetrics.density
                val width = (340 * scale).toInt()
                val height = (80 * scale).toInt()
                box.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY))
                box.layout(0, 0, width, height)
                val picture = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                box.draw(Canvas(picture))
                File(out, "widget-$name-${if (night) "dark" else "light"}.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
            }
        }
    }

    // ---- helpers ----

    /** Departure of his two usual trains. When the web part has not set a plan yet, the 7:23 and the 7:43. */
    private fun usual(): Pair<Int, Int> {
        val table = Timetable.parse(store.get(Phone.TIMETABLE))!!
        fun leg(from: String, to: String, dep: Int): Map<String, Any?> {
            val t = table.trips.filter { it.goes(from, to) && 3 in it.days }.minByOrNull { Math.abs(it.stop(from)!!.time - dep) }!!
            return mapOf("tripId" to t.id, "line" to t.line, "from" to from, "to" to to, "dep" to t.stop(from)!!.time, "arr" to t.stop(to)!!.time)
        }
        val plan = mapOf(
            "v" to 1, "dir" to "office", "date" to null, "legs" to listOf(leg("KLMG", "PNVL", 443), leg("PNVL", "DIGH", 463)),
            "changeMin" to 5, "lateAlertMin" to 5, "leaveLeadMin" to 13, "alerts" to true, "vibrate" to true, "walkEndMin" to 10, "endName" to "office",
        )
        Watches.save(store, Json.write(plan))
        store.set(Phone.ALERT_STATE, AlertState(day).toJson())
        val legs = Watches.engine(store).legsFor(Watches.morning(store)!!, day)
        return legs[0].dep to legs[1].dep
    }

    private fun clock(minute: Int): Clock {
        val zone = ZoneId.systemDefault()
        return Clock.fixed(day.atStartOfDay().plusMinutes(minute.toLong()).atZone(zone).toInstant(), zone)
    }

    private fun openApp() {
        app.startActivity(Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        waitFor("the page", 60_000) { js("!!(window.__golocal&&document.getElementById('root')&&document.getElementById('root').childElementCount)") == "true" }
    }

    /** Runs JavaScript in the page. Strings come back without their quotes. */
    private fun js(script: String): String {
        val done = CountDownLatch(1)
        var answer: String? = null
        test.runOnMainSync {
            val page = screen?.page
            if (page == null) done.countDown() else page.evaluateJavascript(script) {
                answer = it
                done.countDown()
            }
        }
        done.await(20, TimeUnit.SECONDS)
        val value = answer ?: return "null"
        return if (value.startsWith("\"")) Json.parse(value) as String else value
    }

    /** httpGet of the bridge, with the answer caught before the page gets it. */
    private fun fetch(url: String, timeout: Int): Pair<Int, String> {
        val id = "T" + System.nanoTime()
        js(
            "(function(){if(!window.__t){window.__t={};var o=window.__golocal.http;window.__golocal.http=function(i,s,b)" +
                "{if(String(i)[0]==='T')window.__t[i]=JSON.stringify({s:s,b:b});else o(i,s,b)}}" +
                "GoLocalNative.httpGet('$id',${Json.quote(url)},$timeout)})()",
        )
        var text = "null"
        waitFor("answer of $url", timeout + 5_000L) {
            text = js("window.__t['$id']||null")
            text != "null"
        }
        val reply = Json.obj(text)!!
        return reply.whole("s")!! to (reply.text("b") ?: "")
    }

    private fun titles(): List<String> = notes.activeNotifications.map {
        "${it.notification.extras.getCharSequence("android.title")} / ${it.notification.extras.getCharSequence("android.text")}"
    }

    private fun waitFor(what: String, limit: Long = 15_000, ready: () -> Boolean) {
        val end = SystemClock.uptimeMillis() + limit
        while (!ready()) {
            if (SystemClock.uptimeMillis() > end) {
                shot("failed-" + what.filter { it.isLetterOrDigit() }.take(30))
                throw AssertionError("Waited too long for: $what. Notifications: ${titles()}")
            }
            SystemClock.sleep(250)
        }
    }

    private fun shade(name: String) {
        device.openNotification()
        SystemClock.sleep(1500)
        shot(name)
        device.pressHome()
        SystemClock.sleep(500)
    }

    private fun shot(name: String) {
        device.takeScreenshot(File(out, "$name.png"))
    }

    private fun save(name: String, text: String) = File(out, name).writeText(text)
}
