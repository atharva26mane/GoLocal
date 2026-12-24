package com.badshah.golocal.logic

import java.io.File
import java.io.StringReader
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneOffset
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/**
 * The same cases as in web/src/core/shared.test.ts. The answers in the file come from the TypeScript code, so the alerts
 * of the phone and the screen of the app cannot drift apart.
 */
class SharedCasesTest {
    @get:Rule
    val folder = TemporaryFolder()

    private val cases: JsonMap = Json.obj(File(System.getProperty("golocal.cases") ?: "../../web/src/core/fixtures/shared-cases.json").readText())!!

    private fun JsonMap.items(key: String): List<JsonMap> = list(key)!!.map { Json.asMap(it)!! }

    private fun day(value: JsonMap) = LocalDate.parse(value.text("date"))

    @Test
    fun scheduleOnAndOff() {
        for (c in cases.items("schedule")) {
            val today = TodayOverride.parse(Json.write(c["today"]))
            assertEquals(c.toString(), c.flag("on"), isScheduleOn(day(c), today, DayMark.parseAll(Json.write(c["days"]))))
        }
    }

    @Test
    fun liveAnswers() {
        for (c in cases.items("live")) {
            val report = LiveReport.parse("98029", c.whole("status")!!, c.text("body")!!, c.long("now")!!)
            assertEquals("delay of $c", c.whole("delay"), report.delay)
            assertEquals("refused: $c", c.flag("blocked"), report.reason == "blocked")
        }
    }

    @Test
    fun hiddenTrains() {
        for (c in cases.items("hidden")) {
            val trip = Trip("1", "trans", c.text("type")!!, "up", emptyList(), emptyList(), c.text("note"), false)
            assertEquals(c.toString(), c.list("hidden")!!.map { wholeNumber(it) }, (0..6).filter { trip.isHidden(it) })
        }
    }

    @Test
    fun timetableFiltering() {
        val c = cases.map("filtering")!!
        val kept = TimetableFilter.read(StringReader(Json.write(c["raw"])), "x", null).trips.sortedWith(compareBy({ it.id }, { it.days.first() }))
        val want = c.items("trips")
        assertEquals(want.map { it["id"] }, kept.map { it.id })
        for ((a, b) in want.zip(kept)) {
            val expected = Json.write(listOf(a["id"], a["line"], a["type"], a["direction"], a["days"], a["note"], a["stops"]))
            val found = b.toMap()
            assertEquals(expected, Json.write(listOf(b.id, b.line, b.type, b.direction, b.days, b.note, found["stops"])))
        }
    }

    @Test
    fun alertsOfEveryPlan() {
        var alerts = 0
        for ((n, c) in cases.items("plans").withIndex()) {
            val about = "${c["name"]}, ${c["table"]}"
            val date = day(c)
            val table = table(cases.map("tables")!!.map(c.text("table")!!)!!)
            val store = KvStore(folder.newFolder("plan$n"))
            store.set("timetable", table.toJson())
            give(store, cases.items("plans").first { it.text("name") == "usual" }.map("watch")!!)
            give(store, c.map("watch")!!)
            val engine = Watches.engine(store)
            val fresh = AlertState(date)
            val dawn = date.atStartOfDay().plusHours(4)

            val changes = TimetableDiff.of(TimetableTest.seed(), table, legsOf(c.map("watch")!!, date))
            if (c.flag("silent") == false) assertEquals("changes: $about", Json.write(c["changes"]), Json.write(changes.map { it.toMap() }))

            val alarms = engine.alarms(dawn, ms(dawn), fresh, null, false)
            val ring = alarms.leave?.takeIf { it.toLocalDate() == date }
            val check = alarms.check?.takeIf { it.toLocalDate() == date }
            if (c.flag("silent") == true) {
                assertEquals("no alerts: $about", null, ring)
                // With alerts off only the lock-screen step is left, and that one says nothing and asks nothing.
                if (check != null) assertTrue("nothing to ask: $about", !engine.alerts && engine.ask(check, ms(check), fresh).first.isNothing)
                continue
            }
            // Leave home.
            val leave = c.map("leave")
            if (leave == null) {
                // The first loud thing of such a trip is "Read the board" or "Get down".
                val said = ring?.let { engine.speak(it, fresh).alerts.single().kind }
                assertTrue("no leave alert: $about, $said", said == null || said == Alert.Kind.BOARD || said == Alert.Kind.DOWN)
            } else {
                val at = leave.whole("at")
                if (at != null) assertEquals("leave: $about", atMinute(date, at), ring)
                val said = engine.speak(ring!!, fresh).alerts.single()
                assertEquals("Leave home now", said.title)
                assertTrue("$about: ${said.text}", if (at != null) said.text == leave.text("text") else said.text.endsWith(leave.text("text")!!))
            }
            val legs = c.list("legs") ?: continue
            // The trains and their times.
            val plan = engine.planFor(date)!!
            val mine = plan.legs
            assertEquals("trains: $about", Json.write(legs), Json.write(mine.map { linkedMapOf("tripId" to it.tripId, "dep" to it.dep, "arr" to it.arr, "platform" to it.platform) }))
            assertTrue("first look: $about", check != null && check <= atMinute(date, mine.first().dep))
            // Late trains: does the change hold, and what is said.
            val now = atMinute(date, c.whole("now")!!)
            for (late in c.items("late")) {
                val live = late.map("delays")!!.mapValues { LiveReport(wholeNumber(it.value)!!.coerceAtLeast(0), ms(now), "ok") }
                val said = engine.hear(now, ms(now), fresh, Ask(false, emptyList(), emptyList(), null), Answers(live)).alerts
                assertEquals("late: $about ${late["delays"]}", late.list("alerts"), said.map { it.title + " / " + it.text })
                assertTrue(said.all { (it.screen == "choose") == it.text.contains("would miss") })
                alerts += said.size
            }
        }
        assertTrue("only $alerts alerts were compared", alerts > 200)
    }

    /** A plan of version 1 arrives as the files of version 1, as after the update on his phone. */
    private fun give(store: KvStore, watch: JsonMap) {
        if (watch.whole("v") == 2) Watches.save(store, Json.write(watch))
        else store.set(if (watch["date"] == null) "watch_morning" else "watch_trip", Json.write(watch))
    }

    private fun legsOf(watch: JsonMap, date: LocalDate): List<WatchLeg> {
        val week = WatchWeek.parse(Json.write(watch)) ?: return watch.list("legs")!!.map { WatchLeg.parse(it)!! }
        return (week.days.firstOrNull { it.date == date } ?: week.routine).legs
    }

    private fun ms(t: LocalDateTime) = t.toInstant(ZoneOffset.UTC).toEpochMilli()

    /** The hand-collected timetable with a few trains moved (minutes), taken out (null) or of another type (text). */
    private fun table(edits: JsonMap): Timetable {
        val seed = TimetableTest.seed()
        return Timetable("web", "2026-12-24T01:00:00Z", null, seed.trips.mapNotNull { t ->
            if (t.id !in edits) return@mapNotNull t
            when (val x = edits[t.id]) {
                null -> null
                is String -> t.copy(type = x)
                else -> t.copy(stops = t.stops.map { it.copy(time = it.time + wholeNumber(x)!!, arrival = it.arrival?.plus(wholeNumber(x)!!)) })
            }
        })
    }
}
