package com.badshah.golocal

import android.Manifest
import android.app.Activity
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.media.AudioAttributes
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.view.View
import android.widget.FrameLayout
import android.widget.RemoteViews
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiSelector
import com.badshah.golocal.logic.Alert
import com.badshah.golocal.logic.AlertState
import com.badshah.golocal.logic.Answers
import com.badshah.golocal.logic.Ask
import com.badshah.golocal.logic.Button
import com.badshah.golocal.logic.DayMark
import com.badshah.golocal.logic.Fix
import com.badshah.golocal.logic.Health
import com.badshah.golocal.logic.Json
import com.badshah.golocal.logic.LineInfo
import com.badshah.golocal.logic.LiveReport
import com.badshah.golocal.logic.Places
import com.badshah.golocal.logic.Reminder
import com.badshah.golocal.logic.Sound
import com.badshah.golocal.logic.Sounds
import com.badshah.golocal.logic.Step
import com.badshah.golocal.logic.StepNote
import com.badshah.golocal.logic.SyncLog
import com.badshah.golocal.logic.Tap
import com.badshah.golocal.logic.TapBox
import com.badshah.golocal.logic.Timetable
import com.badshah.golocal.logic.TodayOverride
import com.badshah.golocal.logic.Trip
import com.badshah.golocal.logic.Update
import com.badshah.golocal.logic.Voice
import com.badshah.golocal.logic.Wake
import com.badshah.golocal.logic.WatchEngine
import com.badshah.golocal.logic.Watches
import com.badshah.golocal.logic.Way
import com.badshah.golocal.logic.WidgetText
import com.badshah.golocal.logic.fmt
import com.badshah.golocal.logic.isWeekend
import com.badshah.golocal.logic.list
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
import org.junit.Assert.assertNull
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
        clean()
    }

    private fun clean() {
        for (key in listOf(Phone.TODAY, Phone.ALERT_STATE, TapBox.KEY, Watches.DAYS, Reminder.KEY, Places.KEY, Wake.KEY, Health.KEY)) store.remove(key)
    }

    @After
    fun close() {
        screen?.let { a -> test.runOnMainSync { a.finish() } }
        waitFor("the app closes", 25_000) { screen == null }
        (app.applicationContext as Application).unregisterActivityLifecycleCallbacks(tracker)
        clean()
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
        waitFor("the plan of the web part") { store.get(Watches.WEEK) != null }
        save("week.json", store.get(Watches.WEEK)!!)
        val week = Watches.week(store)
        assertTrue("the usual morning has trains", week.routine.legs.isNotEmpty())
        assertTrue("today and the next days", week.days.size >= 7)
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
        assertTrue(may.text("location") in listOf("off", "open", "always"))
        assertEquals(BuildConfig.VERSION_NAME, js("GoLocalNative.version()"))
        assertTrue(BuildConfig.VERSION_NAME, BuildConfig.VERSION_NAME.startsWith("2.1."))
        js("GoLocalNative.testAlert()")
        waitFor("test alert") { titles().any { it.startsWith("Leave home now / ") } }
        // "Get down" must ring, again and again, and one tap must end it.
        js("GoLocalNative.testAlert('down')")
        waitFor("get down") { titles().any { it.startsWith("Get down: Digha Gaon is next / ") } }
        val shown = notes.activeNotifications.single { it.id == Notifier.ID_TEST }.notification
        assertTrue("a try is no answer", shown.actions.orEmpty().all { it.title.toString() == "Stop" })
        Notifier.cancel(app, Notifier.ID_TEST)
        // The page cannot leave our own address.
        js("location.href='https://example.com/'")
        SystemClock.sleep(1000)
        assertTrue(js("location.href").startsWith("https://appassets.androidplatform.net/assets/www/"))
    }

    /** The back button of the phone: from a trip to the main screen, then out of the test, and only then out of the app. */
    @Test
    fun a3_backLeadsToTheMainScreen() {
        fun there(what: String, css: String) = waitFor(what) { js("!!document.querySelector('$css')") == "true" }
        fun tap(words: String) {
            waitFor("the button $words") {
                js(
                    "(function(){var b=[].slice.call(document.querySelectorAll('button')).filter(function(e){return e.innerText.trim().indexOf('$words')===0})[0];" +
                        "if(b)b.click();return !!b})()",
                ) == "true"
            }
            SystemClock.sleep(700)
        }
        openApp()
        SystemClock.sleep(1500)
        // At the time of a real trip the app opens on it.
        if (js("!!document.querySelector('nav.nav')") != "true") device.pressBack()
        there("the bar at the bottom", "nav.nav")
        tap("Settings")
        tap("Check the app")
        tap("Try another time")
        tap("On the train to office")
        there("a trip with its arrow", ".screen .up")
        shot("5-trip")
        device.pressBack()
        there("the main screen while a trip runs", ".screen[data-screen=running]")
        shot("6-main-during-a-trip")
        tap("Open trip")
        there("the trip again", ".screen .up")
        device.pressBack()
        tap("Stop trip")
        there("the main screen after a stop", ".screen[data-screen=office]")
        shot("7-main-after-a-stop")
        device.pressBack()
        waitFor("the test is over") { js("!document.querySelector('.testbar')") == "true" }
        assertTrue("still in the app", Events.onScreen)
        if (js("!!document.querySelector('nav.nav')") != "true") device.pressBack()
        SystemClock.sleep(700)
        device.pressBack()
        waitFor("the app goes to the background") { !Events.onScreen }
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
            val (status, body) = fetch(Outside.url(trip.id, trip.line), 12_000)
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

    @Test
    fun a6_newsOfTheRealSite() {
        openApp()
        val (status, body) = fetch(LineInfo.URL, 20_000)
        val today = LocalDate.now()
        val info = Outside.line(20_000, today)
        save("news.json", body)
        save("news.txt", "HTTP $status, ${body.length} characters\n$info\nslow ${info?.isSlow}, bad ${info?.isBad}, words: ${info?.words()}")
        assumeTrue("The site could not be reached from this machine", status == 200)
        assertNotNull("the news can be read", info)
    }

    /** On his phone the page is taken away after 15 minutes in the background. It must come back by itself. */
    @Test
    fun a7_aFreedPageComesBack() {
        openApp()
        val activity = screen!!
        device.pressHome()
        waitFor("the app is behind") { !Events.onScreen }
        test.runOnMainSync { activity.freePage() }
        assertNull(activity.page)
        assertEquals("nothing is asked while nobody looks", "null", js("1"))
        openApp()
        assertNotNull(screen?.page)
        assertEquals("true", js("!!window.GoLocalNative"))
    }

    // ---- alerts ----

    @Test
    fun b1_leaveAlertWithButtons() {
        val (first, second) = usual()
        Events.visible = false
        val slow = LineInfo(12, 3)
        round(first - 18, line = slow)
        val said = round(first - 13).single()
        assertEquals("Leave home now", said.title)
        assertTrue(said.text, said.text.startsWith("Catch the ${fmt(first)} to Panvel"))
        assertTrue(said.text, said.text.endsWith("Harbour line 12 min late. Today is a test."))
        waitFor("leave alert") { titles().any { it == "Leave home now / " + said.text } }
        val shown = notes.activeNotifications.single { it.id == Notifier.ID_LEAVE }.notification
        assertEquals("the plan is older than the choice of sounds", Notifier.LEAVE, shown.channelId)
        assertEquals(listOf("I left", "Not today"), shown.actions.map { it.title.toString() })
        shade("5-leave-alert")
        assertEquals("never twice", 0, round(first - 12).size)
        val last = round(first - 8).single()
        assertEquals("Last call for the ${fmt(first)}", last.title)
        assertEquals("Leave now, or take the ${fmt(first + 9)}.", last.text)
        waitFor("it replaces the first one") { titles().any { it.startsWith(last.title) } && titles().none { it.startsWith("Leave home now") } }
        shade("6-last-call")
        assertTrue("$second", second > first)
        save("wakes.json", store.get(Wake.KEY) ?: "none")
        assertEquals("every wake-up is in the log", listOf("last-call", "step", "leave", "check"), (Json.parse(store.get(Wake.KEY)!!) as List<*>).map { Json.asMap(it)!!.text("why") })
    }

    /** The real buttons, pressed as Android does it. */
    @Test
    fun b2_buttonsOfTheLeaveAlert() {
        usual()
        val today = LocalDate.now()
        val alert = Alert(
            Alert.Kind.LEAVE, "Leave home now", "Catch the 7:23 to Panvel, platform 1.", "main", 0, "98029",
            listOf(Button("I left", Tap.LEFT), Button("Not today", Button.NOT_TODAY)),
        )
        Notifier.post(app, alert, Voice(Sound.VIBRATE))
        waitFor("leave alert") { notes.activeNotifications.any { it.id == Notifier.ID_LEAVE } }
        press(Notifier.ID_LEAVE, "I left")
        waitFor("the alert goes") { notes.activeNotifications.none { it.id == Notifier.ID_LEAVE } }
        assertNull("today stays on", store.get(Phone.TODAY))
        waitFor("it says that it is saved") { titles().any { it.startsWith("Saved") } }
        assertEquals("the page can read it", listOf("left"), answers())
        waitFor("and is quiet again") { titles().none { it.startsWith("Saved") } }

        // Today must be on before "Not today" can switch it off.
        store.set(Watches.DAYS, "{\"$today\":{\"kind\":\"work\"}}")
        store.set(Reminder.KEY, "{\"date\":\"$today\",\"at\":1439,\"leaveBy\":1440,\"seatDep\":1440,\"home\":1441}")
        Notifier.post(app, alert, Voice(Sound.VIBRATE))
        waitFor("leave alert again") { notes.activeNotifications.any { it.id == Notifier.ID_LEAVE } }
        press(Notifier.ID_LEAVE, "Not today")
        waitFor("today is off") { TodayOverride.parse(store.get(Phone.TODAY)) == TodayOverride(today, false) }
        waitFor("everything goes") { notes.activeNotifications.none { it.id == Notifier.ID_LEAVE } && store.get(Reminder.KEY) == null }
        val tomorrow = today.plusDays(1).atStartOfDay()
        waitFor("no alarm is left for today") {
            val plan = Json.obj(store.get(Phone.ALARMS))!!
            listOf("leave", "check", "day", "reminder").all { plan.text(it) == null || LocalDateTime.parse(plan.text(it)) >= tomorrow }
        }
    }

    @Test
    fun b3_lateAlerts() {
        val (first, second) = usual()
        Events.visible = false
        store.set(Phone.ALERT_STATE, AlertState(day, leaveDone = true, answered = true, lineDone = true).toJson())
        assertEquals(emptyList<Alert>(), round(first - 18, 2))
        assertEquals("You still catch the ${fmt(second)} at Panvel.", round(first - 13, 8).single().text)
        assertEquals(emptyList<Alert>(), round(first - 8, 9))
        val lost = round(first - 3, 15).single()
        assertEquals("Your ${fmt(first)} is 15 min late", lost.title)
        assertEquals("You would miss the ${fmt(second)}. Tap to choose another way.", lost.text)
        waitFor("late alert") { titles().any { it == lost.title + " / " + lost.text } }
        shade("7-late-alert")

        // Tapping it opens the app.
        // A real tap: Android refuses to open a screen when the app itself sends this from the background.
        notes.cancel(Notifier.ID_STEP)
        device.openNotification()
        SystemClock.sleep(1500)
        val row = device.findObject(UiSelector().text(lost.title))
        if (row.waitForExists(6_000)) {
            row.click()
        } else {
            // On Android 14 the test tool sometimes gets an old picture of the list. A finger does not care: the alert is on top.
            shot("7b-before-the-tap")
            device.dumpWindowHierarchy(File(out, "7b-before-the-tap.xml"))
            assertTrue("the alert is still there", titles().any { it.startsWith(lost.title) })
            device.click(device.displayWidth / 2, device.displayHeight * 33 / 100)
        }
        waitFor("the app opens") { Events.visible }
        SystemClock.sleep(3000)
        shot("8-after-tap")
        device.pressHome()
        waitFor("the app is behind") { !Events.visible }

        // "Leave today" silences everything and takes the alerts away.
        usual()
        store.set(Phone.TODAY, TodayOverride(day, false).toJson())
        assertEquals(emptyList<Alert>(), round(first - 6, 30))
        store.set(Phone.TODAY, TodayOverride(LocalDate.now(), false).toJson())
        Today.apply(app)
        waitFor("alerts are gone") { notes.activeNotifications.none { it.id == Notifier.ID_LATE } }
    }

    /** One minute before his first train comes in: where does it go now? */
    @Test
    fun b8_readTheBoard() {
        val (first, _) = usual()
        Events.visible = false
        val words = "It can go to Goregaon 7:39, Thane 7:43 or CSMT 7:47. Yesterday it went to Goregaon. Then the 7:43 was on platform 3."
        val week = Json.obj(store.get(Watches.WEEK))!!
        Watches.save(store, Json.write(week + ("routine" to (Json.asMap(week["routine"])!! + ("board" to words)))))
        val arrives = Phone.engine(app).routine.legs.first().arr
        round(first)
        assertEquals("not while the train is on its way", 0, round(arrives - 2).size)
        val said = round(arrives - 1).single()
        assertEquals("Panvel: read the board", said.title)
        assertEquals(words, said.text)
        waitFor("the alert") { titles().any { it.startsWith(said.title) } }
        val shown = notes.activeNotifications.single { it.id == Notifier.ID_BOARD }.notification
        assertEquals(Notifier.BOARD, shown.channelId)
        assertEquals("he hears it", NotificationManager.IMPORTANCE_HIGH, notes.getNotificationChannel(Notifier.BOARD).importance)
        assertEquals("the second one is for all other trains", "Something else", shown.actions.last().title.toString())
        shade("13-read-the-board")
        assertEquals("once", 0, round(arrives).size)
    }

    /** The last minutes of the way, with the sounds he has chosen. */
    @Test
    fun b9_getDown() {
        val (_, second) = usual()
        Events.visible = false
        val week = Json.obj(store.get(Watches.WEEK))!!
        val back = "Get down at Thane. The next train brings you back."
        val last = Json.asMap(Json.asMap(week["routine"])!!.list("legs")!!.last())!!
        val more = mapOf("down" to mapOf("station" to "DIGH", "bag" to true, "stuck" to back), "ask" to true)
        val sounds = mapOf("leave" to "vibrate", "board" to "vibrate", "down" to "ring", "late" to "vibrate", "ask" to "silent")
        Watches.save(store, Json.write(week + mapOf("routine" to (Json.asMap(week["routine"])!! + more), "sounds" to sounds, "downLead" to mapOf("office" to 2, "home" to 2))))
        val arrives = Phone.engine(app).planFor(day)!!.legs.last().arr
        store.set(Phone.ALERT_STATE, AlertState(day, leaveDone = true, lastCallDone = true, answered = true, lineDone = true).toJson())
        round(second)
        assertEquals("too early", 0, round(arrives - 3).size)
        val said = round(arrives - 2).single()
        assertEquals("Get down: Digha Gaon is next", said.title)
        assertEquals("In 2 min. Go to the door. Take your bag from the rack.", said.text)
        waitFor("the alert") { titles().any { it.startsWith(said.title) } }
        val shown = notes.activeNotifications.single { it.id == Notifier.ID_DOWN }.notification
        assertEquals(listOf("I got down", "Could not"), shown.actions.map { it.title.toString() })
        assertTrue("it rings until he does something", shown.flags and Notification.FLAG_INSISTENT != 0)
        val channel = notes.getNotificationChannel(Notifier.channelId(Sounds.DOWN, Sound.RING))
        assertEquals("also when the phone is set to silent", AudioAttributes.USAGE_ALARM, channel.audioAttributes.usage)
        assertTrue(channel.shouldVibrate())
        assertTrue("an alarm of our own ends it", waiting().any { it.startsWith(Alarms.HUSH) })
        assertEquals("GET DOWN ${fmt(arrives)}", stepText())
        shade("14-get-down")

        // 45 seconds later: still there, with its buttons, and quiet.
        Notifier.hush(app, Notifier.ID_DOWN, said)
        waitFor("it is quiet") {
            notes.activeNotifications.any { it.id == Notifier.ID_DOWN && it.notification.flags and Notification.FLAG_INSISTENT == 0 }
        }
        val quiet = notes.activeNotifications.single { it.id == Notifier.ID_DOWN }.notification
        assertEquals(Notifier.channelId(Sounds.DOWN, Sound.SILENT), quiet.channelId)
        assertFalse(notes.getNotificationChannel(quiet.channelId).shouldVibrate())
        assertEquals(2, quiet.actions.size)

        // The real buttons. They run with the real clock, so here only what they save and what they show.
        AlertRunner(app, clock(arrives), schedule = { }).told(Tap.STUCK, last.text("tripId"), Notifier.ID_DOWN)
        waitFor("what to do now") { titles().any { it == "Could not get down / $back" } }
        assertTrue(notes.activeNotifications.none { it.id == Notifier.ID_DOWN })
        waitFor("the old way is over") { stepText() == null }
        assertEquals(listOf("stuck"), answers())
        assertEquals("no question after that", 0, round(arrives + 2).size)

        // On another day it went well.
        store.remove(TapBox.KEY)
        store.set(Phone.ALERT_STATE, AlertState(day, leaveDone = true, lastCallDone = true, answered = true, lineDone = true, downDone = last.text("tripId")).toJson())
        val asked = round(arrives + 2).single()
        assertEquals("Was it easy to get down?", asked.title)
        waitFor("the question") { notes.activeNotifications.any { it.id == Notifier.ID_ASK } }
        press(Notifier.ID_ASK, "Had to push")
        waitFor("answered") { notes.activeNotifications.none { it.id == Notifier.ID_ASK } && answers() == listOf("push") }
        assertTrue("no alarm is left for a ring that is over", waiting().none { it.startsWith(Alarms.HUSH) })
    }

    @Test
    fun b4_noSignAndTheLine() {
        val (first, _) = usual()
        Events.visible = false
        fun silent(minute: Int, near: Int?, line: LineInfo? = null) = clock(minute).let { c ->
            AlertRunner(app, c, { ask -> Answers(ask.trains.associate { it.tripId to if (it.tripId.startsWith("N") && near != null) LiveReport(near, c.millis(), "ok") else LiveReport(null, 0L, "no-report") }, line) }, { }).wake()
        }
        val bad = silent(first - 18, null, LineInfo(4, 22)).single()
        assertEquals("Harbour line is 22 min late", bad.title)
        assertEquals("Leave as planned or look for another way. Tap to see.", bad.text)
        silent(first - 13, null)
        // "Left home": no last call.
        AlertRunner(app, clock(first - 12), schedule = { }).leftHome()
        val sign = silent(first - 8, 3).single()
        assertEquals("No sign of your ${fmt(first)}", sign.title)
        assertEquals("Look at the indicator. Next: ${fmt(first + 9)}.", sign.text)
        waitFor("both alerts") { titles().count { it.startsWith("No sign of your") || it.startsWith("Harbour line is") } == 2 }
        shade("9-no-sign")
        assertEquals("once", 0, silent(first - 5, 3).size)
    }

    @Test
    fun b5_lockScreenStep() {
        val (first, second) = usual()
        Events.visible = false
        round(first - 13)
        waitFor("the step") { stepText() == "LEAVE for the ${fmt(first)}" }
        val shown = notes.activeNotifications.single { it.id == Notifier.ID_STEP }.notification
        assertEquals(Notifier.STEP, shown.channelId)
        assertEquals("silent, but on the lock screen", NotificationManager.IMPORTANCE_LOW, notes.getNotificationChannel(Notifier.STEP).importance)
        assertTrue(shown.flags and Notification.FLAG_ONGOING_EVENT != 0)
        assertTrue(shown.extras.getBoolean(Notifier.EXTRA_PROMOTE))
        assertEquals(fmt(first), shown.extras.getString(Notifier.EXTRA_SHORT_TEXT))
        assertEquals("the clock counts to the departure", clock(first).millis(), shown.`when`)
        assertTrue(shown.extras.getBoolean("android.showChronometer") && shown.extras.getBoolean("android.chronometerCountDown"))
        assertTrue("Android takes it away by itself", shown.timeoutAfter > 0)
        assertEquals(listOf("I left", "Missed it"), shown.actions.map { it.title.toString() })
        // His answer moves it on at once.
        AlertRunner(app, clock(first - 12), schedule = { }).told(Tap.LEFT, null, Notifier.ID_STEP)
        waitFor("on the platform") { stepText() == "WAIT ${fmt(first)}" }
        assertTrue("no second notification for that", notes.activeNotifications.none { it.id == Notifier.ID_REPLY })
        round(first)
        waitFor("riding") { stepText()?.startsWith("STAY ") == true }
        round(second - 10)
        waitFor("changing") { stepText() == "SWITCH ${fmt(second)}" }

        // Swiped away: it stays away for this trip.
        notes.cancel(Notifier.ID_STEP)
        waitFor("swiped") { stepText() == null }
        round(second - 7)
        round(second)
        SystemClock.sleep(1000)
        assertNull("it stays away", stepText())

        // The look, with the real clock. The emulator's lock screen has no PIN.
        val now = LocalDateTime.now()
        val minute = now.hour * 60 + now.minute + 8
        val way = Way(listOf(Way.Part(5, Step.SWITCH.color), Way.Part(15, Step.LEAVE.color), Way.Part(48, Step.WAIT.color)), 5)
        val note = StepNote(
            "office", Step.SWITCH, "SWITCH ${fmt(minute)}", "Panvel: Thane train, platform 3. On time", "Thane ${fmt(minute)}", fmt(minute), minute, minute + 70,
            Button("I got on", Tap.ON, "99018"), "99018", way = way,
        )
        Notifier.showStep(app, note, now.toLocalDate(), ZoneId.systemDefault())
        waitFor("the step again") { stepText() != null }
        shade("10-step")
        device.sleep()
        SystemClock.sleep(2000)
        device.wakeUp()
        SystemClock.sleep(3000)
        shot("11-step-on-the-lock-screen")
        save("step.txt", device.executeShellCommand("dumpsys notification --noredact").lines().filter { "golocal" in it || "promoted" in it.lowercase() || "shortCritical" in it }.joinToString("\n"))
        device.executeShellCommand("wm dismiss-keyguard")
        SystemClock.sleep(1000)
        device.pressHome()
        Notifier.clearTrip(app)
        waitFor("the step goes with the trip") { stepText() == null }
    }

    /** His bag on the rack: five minutes before, in the train where he sits or stands. And "Get down" at a change on the way. */
    @Test
    fun b91_bagAndChange() {
        val (_, second) = usual()
        Events.visible = false
        val week = Json.obj(store.get(Watches.WEEK))!!
        val routine = Json.asMap(week["routine"])!!
        val last = Json.asMap(routine.list("legs")!!.last())!!.text("tripId")!!
        val more = mapOf("down" to mapOf("station" to "DIGH", "bag" to true, "stuck" to null), "ask" to false, "bag" to last, "hops" to emptyList<Any>(), "gap" to null)
        Watches.save(store, Json.write(week + mapOf("routine" to (routine + more), "sounds" to mapOf("bag" to "ring", "down" to "ring"), "downLead" to mapOf("office" to 2, "home" to 2))))
        val arrives = Phone.engine(app).planFor(day)!!.legs.last().arr
        store.set(Phone.ALERT_STATE, AlertState(day, leaveDone = true, lastCallDone = true, answered = true, lineDone = true).toJson())
        round(second)
        assertEquals("too early", 0, round(arrives - 6).size)
        assertEquals("Take your bag from the rack / Digha Gaon in 5 min.", round(arrives - 5).single().let { it.title + " / " + it.text })
        waitFor("the bag") { notes.activeNotifications.any { it.id == Notifier.ID_BAG } }
        val shown = notes.activeNotifications.single { it.id == Notifier.ID_BAG }.notification
        assertTrue("it rings", shown.flags and Notification.FLAG_INSISTENT != 0)
        assertEquals(listOf("I have it"), shown.actions.map { it.title.toString() })
        shade("15-take-your-bag")
        AlertRunner(app, clock(arrives - 4), schedule = { }).told(Tap.BAG, last, Notifier.ID_BAG)
        waitFor("quiet") { notes.activeNotifications.none { it.id == Notifier.ID_BAG } }
        assertEquals(listOf("bag"), answers())
        assertEquals("he has it already", "In 2 min. Go to the door.", round(arrives - 2).single().text)

        val legs = Phone.engine(app).planFor(day)!!.legs
        Notifier.post(app, WatchEngine.hopAlert(legs[0], legs[1], 2, 11, lost = false, stays = true, bag = true), Voice(Sound.RING))
        waitFor("the change") { notes.activeNotifications.any { it.id == Notifier.ID_HOP } }
        assertEquals(listOf("I got down", "I stay in"), notes.activeNotifications.single { it.id == Notifier.ID_HOP }.notification.actions.map { it.title.toString() })
        shade("16-change-on-the-way")
        Notifier.answered(app, Tap.HOP)
        waitFor("quiet again") { notes.activeNotifications.none { it.id == Notifier.ID_HOP } }
    }

    /** "Stop trip" in the app: nothing of it stays on the phone, and the next trip can call him again. */
    @Test
    fun b51_aStoppedTripIsSilent() {
        val first = usual().first
        Events.visible = false
        round(first - 13)
        waitFor("the alert and the step") { stepText() == "LEAVE for the ${fmt(first)}" && notes.activeNotifications.any { it.id == Notifier.ID_LEAVE } }
        val before = store.get(Watches.WEEK)!!
        val week = Json.obj(before)!!
        val empty = Json.asMap(week["routine"])!! + mapOf("date" to day.toString(), "legs" to emptyList<Any>(), "leaveAt" to null)
        // As the page does it: first the plan of this day without trains, then the trip is forgotten.
        Watches.save(store, Json.write(week + ("days" to listOf(empty))))
        AlertRunner(app, clock(first - 12), schedule = { }).forgetTrip()
        waitFor("silence") { notes.activeNotifications.isEmpty() }
        assertEquals(emptyList<Alert>(), round(first - 8))
        assertNull("no step", stepText())
        Watches.save(store, before)
        round(first - 13)
        waitFor("a new trip calls again") { notes.activeNotifications.any { it.id == Notifier.ID_LEAVE } && stepText() == "LEAVE for the ${fmt(first)}" }
    }

    @Test
    fun b6_didYouMissIt() {
        for (permission in listOf(Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_BACKGROUND_LOCATION)) {
            test.uiAutomation.grantRuntimePermission(app.packageName, permission)
        }
        assertEquals("always", Place.permission(app))
        // The real thing once: whatever the emulator says, it must come back in time and not crash.
        val began = SystemClock.elapsedRealtime()
        val here = Place.json(app)
        save("place.txt", here.replace(Regex("-?\\d+\\.\\d+"), "#") + " after ${SystemClock.elapsedRealtime() - began} ms")
        assertTrue(SystemClock.elapsedRealtime() - began < 12_000)
        assertNotNull(Json.obj(here)!!["ok"])

        val (first, second) = usual(location = "always")
        Events.visible = false
        store.set(Phone.ALERT_STATE, AlertState(day, leaveDone = true, answered = true, lineDone = true).toJson())
        val home = Fix(19.0080, 73.0955, 30.0)
        val asked = ArrayList<Ask>()
        val said = AlertRunner(app, clock(first + 5), { asked.add(it); Answers(emptyMap(), null, home) }, { }).wake().single()
        assertEquals("one look at the place, and no internet", listOf(0), asked.map { it.requests })
        assertEquals("Did you miss the ${fmt(first)}?", said.title)
        assertEquals("You still seem to be near Khandeshwar.", said.text)
        waitFor("the question") { titles().any { it.startsWith(said.title) } }
        val shown = notes.activeNotifications.single { it.id == Notifier.ID_PLACE }.notification
        assertEquals(listOf("Missed it", "I'm on it"), shown.actions.map { it.title.toString() })
        shade("12-did-you-miss-it")
        val saved = store.get(Places.KEY)!!
        save("places.json", saved)
        assertFalse("no coordinates are kept", saved.contains("19.0") || saved.contains("73.0"))
        AlertRunner(app, clock(first + 6), schedule = { }).onIt(said.tripId!!)
        assertEquals("on", Places.parse(store.get(Places.KEY)).single().answer)
        waitFor("the question goes") { notes.activeNotifications.none { it.id == Notifier.ID_PLACE } }
        assertTrue(second > first)
    }

    @Test
    fun b7_reminder() {
        usual()
        store.set(Reminder.KEY, "{\"date\":\"$day\",\"at\":1081,\"leaveBy\":1091,\"seatDep\":1114,\"home\":1166}")
        val said = AlertRunner(app, clock(1081), schedule = { }).remind()!!
        assertEquals("Leave office by 6:11", said.title)
        assertEquals("For the 6:34 seat train. Home 7:26.", said.text)
        waitFor("reminder") { titles().any { it.startsWith(said.title) } }
        assertNull("only once", store.get(Reminder.KEY))
        // Through the bridge, with the real alarm.
        openApp()
        val at = LocalDateTime.now().plusMinutes(90)
        val minute = at.hour * 60 + at.minute
        js("GoLocalNative.setReminder(JSON.stringify({date:'${at.toLocalDate()}',at:$minute,leaveBy:${minute + 10},seatDep:${minute + 30},home:${minute + 80}}))")
        waitFor("its alarm") { "com.badshah.golocal.alarm.REMIND" in waiting() }
        js("GoLocalNative.setReminder('')")
        waitFor("no alarm") { "com.badshah.golocal.alarm.REMIND" !in waiting() }
    }

    // ---- alarms ----

    /** Our alarms that wait in Android now. The history at the end of the list is left out. */
    private fun waiting(): List<String> = device.executeShellCommand("dumpsys alarm").lines().map { it.trim() }
        .filter { it.startsWith("tag=*") && "com.badshah.golocal.alarm." in it }.map { it.substringAfter(":") }

    @Test
    fun c1_realReceiversAndRestart() {
        val (first, _) = usual()
        Alarms.cancelAll(app)
        waitFor("all alarms are cancelled") { waiting().isEmpty() }
        store.remove(Phone.ALARMS)
        SystemReceiver().onReceive(app, Intent(Intent.ACTION_BOOT_COMPLETED))
        waitFor("alarms after a restart") { store.get(Phone.ALARMS) != null }
        val times = Json.obj(store.get(Phone.ALARMS))!!
        save("alarms.txt", store.get(Phone.ALARMS) + "\n" + device.executeShellCommand("dumpsys alarm"))
        for (name in listOf("leave", "check", "day")) assertNotNull(name, times[name])
        assertNull("no widget, no midnight", times["widget"])
        assertEquals(listOf(Alarms.CHECK, Alarms.DAY, Alarms.LEAVE), waiting().sorted())
        val leave = LocalDateTime.parse(times.text("leave"))
        assertTrue("$leave", leave.hour * 60 + leave.minute in listOf(first - 13, first - 8, Phone.engine(app).planFor(leave.toLocalDate())!!.legs.last().arr - 2))

        // The real receivers with the real clock: nothing may crash, and the next alarms must be there afterwards.
        for (action in listOf(Alarms.DAY, Alarms.CHECK, Alarms.LEAVE, Alarms.REMIND, Alarms.WIDGET)) {
            store.remove(Phone.ALARMS)
            AlarmReceiver().onReceive(app, Intent(action))
            waitFor("alarms after $action") { store.get(Phone.ALARMS) != null }
        }
    }

    /** His most important wish: on days off the phone has nothing to do for this app. */
    @Test
    fun c2_daysOffHaveNoAlarms() {
        usual()
        Alarms.reschedule(app)
        assertTrue("the usual alarms", waiting().isNotEmpty())
        val today = LocalDate.now()
        val marks = (0L..12L).associate { today.plusDays(it).toString() to linkedMapOf("kind" to if (it % 2 == 0L) DayMark.LEAVE else DayMark.HOLIDAY) }
        openApp()
        js("GoLocalNative.set('days',${Json.quote(Json.write(marks))})")
        waitFor("no alarm at all") { waiting().isEmpty() }
        save("day-off.txt", store.get(Phone.ALARMS) + "\n" + device.executeShellCommand("dumpsys alarm").lines().filter { "golocal" in it }.joinToString("\n"))
        js("GoLocalNative.set('days','{}')")
        waitFor("they come back") { Alarms.LEAVE in waiting() }
    }

    /** The files that version 1 left on his phone. */
    @Test
    fun c3_updateFromVersionOne() {
        val week = store.get(Watches.WEEK)
        try {
            store.remove(Watches.WEEK)
            fun leg(id: String, line: String, from: String, to: String, dep: Int, arr: Int) = mapOf("tripId" to id, "line" to line, "from" to from, "to" to to, "dep" to dep, "arr" to arr)
            store.set(
                "watch_morning",
                Json.write(
                    mapOf(
                        "v" to 1, "dir" to "office", "date" to null, "legs" to listOf(leg("98029", "harbour", "KLMG", "PNVL", 443, 448), leg("99018", "trans", "PNVL", "DIGH", 463, 511)),
                        "changeMin" to 5, "lateAlertMin" to 5, "leaveLeadMin" to 13, "alerts" to true, "vibrate" to true, "walkEndMin" to 10, "endName" to "office",
                    ),
                ),
            )
            store.remove(Phone.ALARMS)
            SystemReceiver().onReceive(app, Intent(Intent.ACTION_MY_PACKAGE_REPLACED))
            waitFor("alarms after the update") { store.get(Phone.ALARMS) != null }
            assertNotNull("the 7:10 still rings", Json.obj(store.get(Phone.ALARMS))!!["leave"])
        } finally {
            store.remove("watch_morning")
            if (week != null) store.set(Watches.WEEK, week)
        }
    }

    // ---- backup and updates ----

    @Test
    fun d1_backupThereAndBack() {
        val json = Json.write(linkedMapOf("app" to "GoLocal", "v" to 1, "trips" to (1..400).map { mapOf("id" to "t$it", "text" to "\u0939\"\\\n") }))
        val file = File(app.cacheDir, "test-backup.json")
        file.writeText("x".repeat(200_000))
        Backup.keep(app, json)
        assertEquals("{\"ok\":true,\"error\":null}", Backup.write(app, Uri.fromFile(file)))
        assertEquals("an older, longer file leaves nothing behind", json, file.readText())
        val back = Json.obj(Backup.read(app, Uri.fromFile(file)))!!
        assertEquals(true, back["ok"])
        assertEquals(json, back.text("text"))
        assertEquals("the dialog was closed", false, Json.obj(Backup.read(app, null))!!["ok"])
        assertEquals(false, Json.obj(Backup.read(app, Uri.fromFile(File(app.cacheDir, "nothing.json"))))!!["ok"])
        file.delete()

        // The page puts the parts back into the store, piece by piece.
        openApp()
        js("GoLocalNative.set('selftest',JSON.stringify(JSON.parse(${Json.quote(json)}).trips))")
        assertEquals(400, (Json.parse(store.get("selftest")!!) as List<*>).size)
        store.remove("selftest")
    }

    @Test
    fun d2_updateFile() {
        // Before the first release there is no file yet: a calm answer, no crash.
        val real = Updates.check(app)
        save("update.txt", real)
        val answer = Json.obj(real)!!
        assertTrue(real, answer["available"] is Boolean && answer["error"] in listOf(null, "offline", "site"))
        // Our own app file passes the check, and another app does not.
        fun update(code: Long) = Update(code, "2.1.x", Update.FOLDER + "GoLocal.apk", "0".repeat(64), 1, emptyList())
        val mine = File(app.applicationInfo.sourceDir)
        Updates.inspect(app, update(BuildConfig.VERSION_CODE.toLong()), mine)
        fun refused(code: Long, file: File) = try {
            Updates.inspect(app, update(code), file)
            false
        } catch (e: java.io.IOException) {
            true
        }
        assertTrue("another version", refused(BuildConfig.VERSION_CODE + 1L, mine))
        assertTrue("another app", refused(BuildConfig.VERSION_CODE.toLong(), File(test.context.applicationInfo.sourceDir)))
        assertTrue("no app", refused(1, File(app.cacheDir, "nothing.apk")))
    }

    // ---- widget ----

    @Test
    fun e1_widgetSwitch() {
        val before = WidgetText.of(LocalDate.now(), Today.current(app)).on
        SwitchWidget().onReceive(app, Intent(SwitchWidget.TOGGLE))
        waitFor("switched") { WidgetText.of(LocalDate.now(), Today.current(app)).on != before }
        assertNotNull(store.get(Phone.TODAY))
        SystemClock.sleep(500)
        SwitchWidget().onReceive(app, Intent(SwitchWidget.TOGGLE))
        waitFor("switched back") { WidgetText.of(LocalDate.now(), Today.current(app)).on == before }
        assertEquals("back to normal leaves nothing behind", null, store.get(Phone.TODAY))
    }

    /** During a trip: one picture for every step, in one row and in two. */
    @Test
    fun e3_widgetDuringATrip() {
        val (first, second) = usual()
        val engine = Phone.engine(app)
        val minutes = listOf(first - 12, first - 3, first + 1, second - 5, second + 10, engine.planFor(day)!!.legs.last().arr - 1)
        test.runOnMainSync {
            for (minute in minutes) {
                val c = clock(minute)
                val note = engine.note(LocalDateTime.now(c), c.millis(), AlertState(day, leaveDone = true))!!
                for ((layout, high) in listOf(R.layout.widget_step to 80, R.layout.widget_step_high to 170)) {
                    picture("widget-step-${note.step.name.lowercase()}-$minute-$high", SwitchWidget.stepView(app, note, layout), app, high)
                }
                assertNotNull(SwitchWidget.stepViews(app, note).apply(app, FrameLayout(app)))
            }
        }
    }

    @Test
    fun e2_widgetLooks() {
        val wed = LocalDate.of(2026, 12, 23)
        val sat = LocalDate.of(2026, 12, 26)
        val states = listOf(
            "on" to WidgetText.of(wed, null),
            "off" to WidgetText.of(wed, TodayOverride(wed, false)),
            "weekend" to WidgetText.of(sat, null),
            "holiday" to WidgetText.of(wed, null, mapOf(wed to DayMark(DayMark.HOLIDAY)), "Christmas"),
        )
        for (night in listOf(false, true)) {
            val config = Configuration(app.resources.configuration).apply {
                val mode = if (night) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO
                uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or mode
            }
            val home = app.createConfigurationContext(config)
            for ((name, words) in states) test.runOnMainSync {
                picture("widget-$name-${if (night) "dark" else "light"}", SwitchWidget.views(home, words), home, 80)
            }
        }
    }

    /** Draws the widget into a file. On the main thread. */
    private fun picture(name: String, views: RemoteViews, home: Context, high: Int) {
        val box = FrameLayout(home)
        box.addView(views.apply(home, box))
        val scale = home.resources.displayMetrics.density
        val width = (340 * scale).toInt()
        val height = (high * scale).toInt()
        box.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY))
        box.layout(0, 0, width, height)
        val picture = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        box.draw(Canvas(picture))
        File(out, "$name.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    // ---- helpers ----

    /**
     * Departure of his two usual trains (the 7:23 and the 7:43 of the stored timetable), and the plan with them in the
     * store, written as the web part writes it.
     */
    private fun usual(location: String = "off"): Pair<Int, Int> {
        val table = Timetable.parse(store.get(Phone.TIMETABLE))!!
        fun leg(from: String, to: String, dep: Int): Map<String, Any?> {
            val t = table.trips.filter { it.goes(from, to) && 3 in it.days }.minByOrNull { Math.abs(it.stop(from)!!.time - dep) }!!
            val at = t.stop(from)!!.time
            return linkedMapOf(
                "tripId" to t.id, "line" to t.line, "from" to from, "to" to to, "dep" to at, "arr" to t.stop(to)!!.time, "terminus" to to,
                "runStart" to at - 60, "startsHere" to false,
                "near" to (1..3).map { linkedMapOf("tripId" to "N$it", "line" to t.line, "runStart" to at - 60 - it) },
            )
        }
        val legs = listOf(leg("KLMG", "PNVL", 443), leg("PNVL", "DIGH", 463))
        val first = legs[0]["dep"] as Int
        val morning = linkedMapOf(
            "date" to null, "on" to true, "dir" to "office", "legs" to legs, "next" to mapOf("dep" to first + 9, "to" to "PNVL"),
            "sample" to emptyList<Any>(), "leaveAt" to first - 13, "windowFrom" to first - 18, "windowUntil" to 570, "reachPlace" to 521,
            "extra" to listOf("Today is a test."), "holiday" to null, "offText" to null,
        )
        val week = linkedMapOf(
            "v" to 2, "days" to emptyList<Any>(), "routine" to morning, "changeMin" to 5, "lateAlertMin" to 5, "leaveLeadMin" to 13, "lastCallMin" to 5,
            "alerts" to true, "vibrate" to true, "lockStep" to true, "location" to location, "walkEndMin" to mapOf("office" to 10, "home" to 5),
        )
        Watches.save(store, Json.write(week))
        store.set(Phone.ALERT_STATE, AlertState(day).toJson())
        return first to (legs[1]["dep"] as Int)
    }

    /** One wake-up at this minute. His first train reports [delay], and nobody else reports anything. */
    private fun round(minute: Int, delay: Int = 0, line: LineInfo? = null): List<Alert> {
        val c = clock(minute)
        val mine = Phone.engine(app).routine.legs.first().tripId
        return AlertRunner(
            app, c,
            { ask -> Answers(ask.trains.associate { it.tripId to if (it.tripId == mine) LiveReport(delay, c.millis(), "ok") else LiveReport(null, 0L, "error") }, line ?: LineInfo()) },
            { },
        ).wake()
    }

    private fun press(id: Int, words: String) = notes.activeNotifications.single { it.id == id }.notification.actions.single { it.title.toString() == words }.actionIntent.send()

    /** What the buttons have saved for the page. */
    private fun answers(): List<String?> = (Json.parse(store.get(TapBox.KEY) ?: "[]") as List<*>).map { Json.asMap(it)?.text("what") }

    private fun stepText(): String? = notes.activeNotifications.firstOrNull { it.id == Notifier.ID_STEP }?.notification?.extras?.getCharSequence("android.title")?.toString()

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
