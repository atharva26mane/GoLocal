package com.badshah.golocal.logic

import com.badshah.golocal.logic.TimetableTest.Companion.seed
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneOffset
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WatchTest {
    private val wed = LocalDate.of(2026, 12, 23)
    private val seed = seed()

    private fun at(h: Int, m: Int, s: Int = 0, date: LocalDate = wed): LocalDateTime = date.atTime(h, m, s)

    private fun ms(t: LocalDateTime) = t.toInstant(ZoneOffset.UTC).toEpochMilli()

    private fun leg(from: String, to: String, dep: Int): WatchLeg {
        val t = seed.trips.first { it.goes(from, to) && it.stop(from)!!.time == dep }
        return WatchLeg(t.id, t.line, from, to, dep, t.stop(to)!!.let { it.arrival ?: it.time })
    }

    private val first = leg("KLMG", "PNVL", 443)
    private val main = leg("PNVL", "DIGH", 463)
    private val home1 = leg("DIGH", "TNA", 1099)
    private val home2 = leg("TNA", "KLMG", 1114)

    private val morning = WatchPlan("office", null, listOf(first, main), 5, 5, 13, alerts = true, vibrate = true)
    private val evening = WatchPlan("home", wed, listOf(home1, home2), 5, 5, 13, alerts = true, vibrate = true)

    private fun engine(trip: WatchPlan? = null, today: TodayOverride? = null, tt: Timetable? = seed, usual: WatchPlan? = morning) =
        WatchEngine(usual, trip, today, tt)

    private fun live(vararg delays: Pair<WatchLeg, Int>, now: LocalDateTime) =
        delays.associate { (l, d) -> l.tripId to LiveReport(d, ms(now), "ok") }

    private fun WatchEngine.lateAt(now: LocalDateTime, state: AlertState, vararg delays: Pair<WatchLeg, Int>) =
        late(now, ms(now), state, live(*delays, now = now))

    private fun words(o: WatchEngine.Outcome) = o.alerts.map { it.title + " / " + it.text }

    // ---- leave home ----

    @Test
    fun leaveAlertRingsAtTenPastSeven() {
        val e = engine()
        assertEquals(at(7, 10), e.nextLeave(at(6, 0), AlertState(wed)))
        val out = e.leave(at(7, 10), AlertState(wed))
        assertEquals(listOf("Leave home now / Catch the 7:23 to Panvel, platform 1."), words(out))
        assertTrue(out.state.leaveDone)
        assertEquals("next day", at(7, 10, 0, wed.plusDays(1)), e.nextLeave(at(7, 10, 1), out.state))
        assertEquals("never twice", 0, e.leave(at(7, 11), out.state).alerts.size)
    }

    @Test
    fun leaveAlertSkipsTheWeekendAndDaysOff() {
        val fri = wed.plusDays(2)
        val mon = wed.plusDays(5)
        assertEquals(at(7, 10, 0, mon), engine().nextLeave(at(8, 0, 0, fri), AlertState(fri)))
        assertEquals(at(7, 10, 0, wed.plusDays(1)), engine(today = TodayOverride(wed, false)).nextLeave(at(6, 0), AlertState(wed)))
        val sat = wed.plusDays(3)
        assertEquals(at(7, 10, 0, sat), engine(today = TodayOverride(sat, true)).nextLeave(at(6, 0, 0, sat), AlertState(sat)))
        assertEquals(0, engine(today = TodayOverride(wed, false)).leave(at(7, 10), AlertState(wed)).alerts.size)
        assertNull(engine(usual = morning.copy(alerts = false)).nextLeave(at(6, 0), AlertState(wed)))
        assertNull(engine(usual = null).nextLeave(at(6, 0), AlertState(wed)))
    }

    @Test
    fun leaveAlertComesLateAfterARestartButNotAfterTheTrain() {
        val e = engine()
        assertEquals("missed by seconds: now", at(7, 11), e.nextLeave(at(7, 11), AlertState(wed)))
        assertEquals("long ago: tomorrow", at(7, 10, 0, wed.plusDays(1)), e.nextLeave(at(7, 14), AlertState(wed)))
        assertEquals("phone restarted at 7:15", 1, e.leave(at(7, 15), AlertState(wed)).alerts.size)
        assertEquals(0, e.leave(at(7, 23), AlertState(wed)).alerts.size)
        assertEquals("too early", 0, e.leave(at(7, 9), AlertState(wed)).alerts.size)
        assertEquals("a second early is fine", 1, e.leave(at(7, 9, 59), AlertState(wed)).alerts.size)
    }

    @Test
    fun leaveAlertFollowsTheStoredTimetable() {
        val moved = Timetable(
            "web", "x", null,
            seed.trips.map { t -> if (t.id == first.tripId) t.copy(stops = t.stops.map { it.copy(time = it.time - 4) }) else t },
        )
        val e = engine(tt = moved)
        assertEquals(at(7, 6), e.nextLeave(at(6, 0), AlertState(wed)))
        assertEquals("Catch the 7:19 to Panvel, platform 1.", e.leave(at(7, 6), AlertState(wed)).alerts.single().text)
        assertEquals("no timetable: times of the plan", at(7, 10), engine(tt = null).nextLeave(at(6, 0), AlertState(wed)))
        assertEquals("Catch the 7:23 to Panvel.", engine(tt = null).leave(at(7, 10), AlertState(wed)).alerts.single().text)
        assertEquals(at(7, 3), engine(usual = morning.copy(leaveLeadMin = 20)).nextLeave(at(6, 0), AlertState(wed)))
    }

    @Test
    fun aTrainThatDoesNotRunTodayIsNotPromised() {
        val sun = wed.plusDays(4)
        val weekdaysOnly = Timetable("web", "x", null, seed.trips.map { if (it.id == first.tripId) it.copy(days = listOf(1, 2, 3, 4, 5, 6)) else it })
        val e = engine(today = TodayOverride(sun, true), tt = weekdaysOnly)
        assertEquals("Your 7:23 does not run today. Open GoLocal to see today's plan.", e.leave(at(7, 10, 0, sun), AlertState(sun)).alerts.single().text)
        assertEquals("only the train that runs is watched", listOf(main.tripId), e.targets(at(7, 30, 0, sun), AlertState(sun)).map { it.tripId })
    }

    @Test
    fun noLeaveAlertWhenHeIsAlreadyOut() {
        val fromPanvel = morning.copy(date = wed, legs = listOf(leg("PNVL", "DIGH", 484)))
        assertNull(engine(trip = fromPanvel).nextLeave(at(7, 45), AlertState(wed))?.takeIf { it.toLocalDate() == wed })
        assertEquals("evening trips have none", at(7, 10, 0, wed.plusDays(1)), engine(trip = evening).nextLeave(at(17, 0), AlertState(wed)))
    }

    // ---- late trains ----

    @Test
    fun checksRunEveryThreeMinutesUntilTheLastTrainLeft() {
        val e = engine()
        val s = AlertState(wed)
        fun next(now: LocalDateTime, state: AlertState = s) = e.nextCheck(now, state, ms(now))
        assertEquals(at(7, 5), next(at(3, 0)))
        assertEquals(at(7, 8), next(at(7, 5)))
        assertEquals("the rounds stay in step when the app is opened in between", at(7, 8), next(at(7, 7, 59)))
        assertEquals(at(7, 41), next(at(7, 39)))
        assertEquals("the 7:43 has left", at(7, 5, 0, wed.plusDays(1)), next(at(7, 41)))
        val late = s.copy(seen = mapOf(main.tripId to AlertState.Seen(8, ms(at(7, 41)))))
        assertEquals("the 7:43 is 8 min late", at(7, 44), next(at(7, 41), late))
        assertEquals(at(7, 50), next(at(7, 47), late))
        assertEquals(at(7, 5, 0, wed.plusDays(1)), next(at(7, 50), late))
        assertEquals("not on the weekend", at(7, 5, 0, wed.plusDays(5)), next(at(9, 0, 0, wed.plusDays(2))))
    }

    @Test
    fun asksOnlyAboutTrainsThatHaveNotLeft() {
        val e = engine()
        val s = AlertState(wed)
        fun ids(now: LocalDateTime, state: AlertState = s) = e.targets(now, state).map { it.tripId }
        assertEquals(emptyList<String>(), ids(at(7, 0)))
        assertEquals(listOf(first.tripId, main.tripId), ids(at(7, 5)))
        assertEquals(listOf(main.tripId), ids(at(7, 23)))
        assertEquals(listOf(first.tripId, main.tripId), ids(at(7, 30), s.copy(seen = mapOf(first.tripId to AlertState.Seen(10, 0)))))
        assertEquals(emptyList<String>(), ids(at(7, 43)))
        assertEquals(emptyList<String>(), engine(today = TodayOverride(wed, false)).targets(at(7, 8), s))
    }

    @Test
    fun lateWordsAreExact() {
        val e = engine()
        val s = AlertState(wed)
        assertEquals(emptyList<String>(), words(e.lateAt(at(7, 8), s, first to 4)))
        assertEquals(listOf("Your 7:23 is 8 min late / You still catch the 7:43 at Panvel."), words(e.lateAt(at(7, 8), s, first to 8)))
        val lost = e.lateAt(at(7, 11), s, first to 15)
        assertEquals(listOf("Your 7:23 is 15 min late / You would miss the 7:43. Tap to choose another way."), words(lost))
        assertEquals("choose", lost.alerts.single().screen)
        val back = engine(trip = evening)
        assertEquals(listOf("Your 6:34 is 6 min late / You reach Khandeshwar at 7:27."), words(back.lateAt(at(18, 20), s, home2 to 6)))
        assertEquals("main", back.lateAt(at(18, 20), s, home2 to 6).alerts.single().screen)
    }

    @Test
    fun speaksAgainOnlyWhenItGetsWorse() {
        val e = engine()
        var s = AlertState(wed)
        fun round(now: LocalDateTime, vararg d: Pair<WatchLeg, Int>): List<String> {
            // The state goes through its file every time, as on the phone.
            val out = e.lateAt(now, AlertState.parse(s.toJson(), now.toLocalDate()), *d)
            s = out.state
            return out.alerts.map { it.title }
        }
        assertEquals(listOf("Your 7:23 is 5 min late"), round(at(7, 5), first to 5))
        assertEquals(emptyList<String>(), round(at(7, 8), first to 7))
        assertEquals(listOf("Your 7:23 is 8 min late"), round(at(7, 11), first to 8))
        assertEquals("only 2 more, but now the change is lost", listOf("Your 7:23 is 11 min late"), round(at(7, 14), first to 11))
        assertEquals(emptyList<String>(), round(at(7, 17), first to 13))
        assertEquals(emptyList<String>(), round(at(7, 20), first to 6))
        assertEquals(emptyList<String>(), round(at(7, 23)))
        assertEquals("a new day starts clean", emptyMap<String, Int>(), s.on(wed.plusDays(1)).told)
    }

    @Test
    fun aLateSecondTrainStillWaits() {
        val e = engine()
        val s = AlertState(wed)
        val both = e.lateAt(at(7, 11), s, first to 15, main to 12)
        assertEquals(
            listOf("Your 7:23 is 15 min late / You still catch the 7:43 at Panvel.", "Your 7:43 is 12 min late / You reach Digha Gaon at 8:43."),
            words(both),
        )
        // Three minutes later the site says nothing about the 7:43: what it said before is still fresh enough.
        assertEquals(emptyList<String>(), words(e.lateAt(at(7, 14), both.state, first to 16)))
        // Ten minutes later it is not.
        val later = e.late(at(7, 21), ms(at(7, 21)), both.state, live(first to 16, now = at(7, 21)))
        assertEquals("Your 7:23 is 16 min late / You would miss the 7:43. Tap to choose another way.", words(later).single())
    }

    @Test
    fun theLimitOfTheChangeIsFiveMinutes() {
        // 7:23 reaches Panvel 7:28. With 10 min delay it is 7:38, exactly 5 before the 7:43.
        assertTrue(engine().lateAt(at(7, 8), AlertState(wed), first to 10).alerts.single().text.startsWith("You still catch"))
        assertTrue(engine().lateAt(at(7, 8), AlertState(wed), first to 11).alerts.single().text.startsWith("You would miss"))
        assertEquals(0, engine(usual = morning.copy(lateAlertMin = 10)).lateAt(at(7, 8), AlertState(wed), first to 9).alerts.size)
    }

    @Test
    fun theEveningTripWinsOnItsDateOnly() {
        val e = engine(trip = evening)
        assertEquals(at(18, 1), e.nextCheck(at(17, 50), AlertState(wed), 0))
        assertEquals(listOf(home1.tripId, home2.tripId), e.targets(at(18, 1), AlertState(wed)).map { it.tripId })
        assertEquals("the usual morning works again", at(7, 5, 0, wed.plusDays(1)), e.nextCheck(at(18, 40), AlertState(wed), 0))
        assertEquals(at(7, 10, 0, wed.plusDays(1)), e.nextLeave(at(18, 40), AlertState(wed)))
        assertEquals("yesterday's trip is ignored", listOf(first.tripId, main.tripId), e.targets(at(7, 5, 0, wed.plusDays(1)), AlertState(wed)).map { it.tripId })
        val choosing = engine(trip = evening.copy(legs = emptyList()))
        assertEquals("nothing to watch while he is choosing", emptyList<String>(), choosing.targets(at(7, 8), AlertState(wed)).map { it.tripId })
    }

    @Test
    fun aSiteThatSaysNoIsLeftAlone() {
        val e = engine()
        val now = at(7, 5)
        val out = e.late(now, ms(now), AlertState(wed), mapOf(first.tripId to LiveReport.parse(first.tripId, 403, "", ms(now))))
        assertEquals(at(7, 5, 0, wed.plusDays(1)), e.nextCheck(now, out.state, ms(now)))
        assertEquals("the evening is far enough away", at(18, 1), engine(trip = evening).nextCheck(now, out.state, ms(now)))
        assertEquals("kept over midnight", out.state.quietUntil, AlertState.parse(out.state.toJson(), wed.plusDays(1)).quietUntil)
    }

    /** Plays the alarms of a whole week in the same way as AlertRunner, for several settings. */
    @Test
    fun aWeekOfAlarmsNeverRunsInCircles() {
        for (lead in listOf(0, 1, 2, 13, 40)) for (late in listOf(0, 9, 45)) {
            val e = engine(usual = morning.copy(leaveLeadMin = lead))
            var now = wed.atStartOfDay()
            var state = AlertState(wed)
            var rings = 0
            val said = ArrayList<String>()
            while (now < wed.plusDays(7).atStartOfDay()) {
                val skipped = if (rings == 0) now else now.plusSeconds(60)
                val leave = e.nextLeave(now, state.on(now.toLocalDate()))!!
                val check = e.nextCheck(skipped, state.on(now.toLocalDate()), ms(skipped))!!
                val first = if (leave < check) leave else check
                assertTrue("time goes on", first >= now)
                // Android is never early and often a little late.
                now = first.plusNanos(40_000_000)
                rings++
                assertTrue("too many alarms with lead $lead and $late min late", rings < 400)
                val out = if (first == leave) {
                    e.leave(now, state)
                } else {
                    e.late(now, ms(now), state, live(*e.targets(now, state).map { t -> (if (t.tripId == main.tripId) main else this.first) to late }.toTypedArray(), now = now))
                }
                state = out.state
                if (now < wed.plusDays(7).atStartOfDay()) said.addAll(out.alerts.map { "${now.toLocalDate()} ${it.title}" })
            }
            assertEquals("lead $lead", if (lead == 0) 0 else 5, said.count { it.endsWith("Leave home now") })
            assertEquals("each late train once a day", if (late == 0) 0 else 10, said.count { it.contains("min late") })
        }
    }

    // ---- reading ----

    @Test
    fun readsLiveAnswers() {
        val now = ms(at(10, 5))
        fun body(delay: String, updated: String = "2026-12-23T10:04:10.677Z", id: String = "\"99026\"") =
            "{\"source\":\"Mobond m-Tracker\",\"updatedAt\":\"$updated\",\"trains\":[{\"id\":$id,\"line\":\"trans\",\"lastStop\":\"KHARGHAR - BELPADA\"," +
                "\"status\":\"At KHARGHAR\",\"lat\":null,\"lng\":null,\"delayMinutes\":$delay,\"positionKind\":\"at-station\",\"nextStop\":null}]}"
        fun read(status: Int, text: String) = LiveReport.parse("99026", status, text, now).let { it.delay to it.reason }
        assertEquals(6 to "ok", read(200, body("6")))
        assertEquals(0 to "ok", read(200, body("-2")))
        assertEquals(6 to "ok", read(200, body("6", id = "99026")))
        assertEquals(null to "no-report", read(200, body("null")))
        assertEquals(null to "no-report", read(200, body("6", id = "\"99028\"")))
        assertEquals(null to "stale", read(200, body("6", updated = "2026-12-23T09:59:59Z")))
        assertEquals(null to "stale", read(200, body("6", updated = "soon")))
        assertEquals(null to "no-report", read(503, "{\"message\":\"A fresh live update is unavailable from the provider.\"}"))
        assertEquals(null to "error", read(502, "<html>"))
        assertEquals(null to "offline", read(0, ""))
        assertEquals(null to "blocked", read(403, "{\"message\":\"no\"}"))
        assertEquals(null to "error", read(429, "{}"))
    }

    @Test
    fun readsWatchPlansFromTheWebPart() {
        val json = "{\"v\":1,\"dir\":\"office\",\"date\":null,\"legs\":[{\"tripId\":\"98011\",\"line\":\"harbour\",\"from\":\"KLMG\",\"to\":\"PNVL\",\"dep\":443,\"arr\":448}]," +
            "\"changeMin\":5,\"lateAlertMin\":10,\"leaveLeadMin\":13,\"alerts\":true,\"vibrate\":false,\"walkEndMin\":10,\"endName\":\"office\"}"
        val plan = WatchPlan.parse(json)!!
        assertNull(plan.date)
        assertEquals(10, plan.lateAlertMin)
        assertFalse(plan.vibrate)
        assertEquals(WatchLeg("98011", "harbour", "KLMG", "PNVL", 443, 448), plan.legs.single())
        assertEquals(wed, WatchPlan.parse(json.replace("null", "\"2026-12-23\""))!!.date)
        assertNull("a broken date is not an every-day plan", WatchPlan.parse(json.replace("null", "\"tomorrow\"")))
        assertNull(WatchPlan.parse(json.replace("443", "\"7:23\"")))
        assertNull(WatchPlan.parse("null"))
    }
}
