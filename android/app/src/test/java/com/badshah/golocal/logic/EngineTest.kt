package com.badshah.golocal.logic

import com.badshah.golocal.logic.Kit.at
import com.badshah.golocal.logic.Kit.engine
import com.badshah.golocal.logic.Kit.first
import com.badshah.golocal.logic.Kit.home2
import com.badshah.golocal.logic.Kit.main
import com.badshah.golocal.logic.Kit.ms
import com.badshah.golocal.logic.Kit.plan
import com.badshah.golocal.logic.Kit.round
import com.badshah.golocal.logic.Kit.wed
import com.badshah.golocal.logic.Kit.words
import java.time.LocalDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class EngineTest {
    private val fresh = AlertState(wed)
    private val evening = Kit.week.copy(days = listOf(Kit.evening(wed)))

    // ---- leave home ----

    /** "Stop trip" at 7:30: silence, and when he starts again it is a new trip that can ring. */
    @Test
    fun aStoppedTripIsForgotten() {
        val e = Kit.engine()
        val busy = AlertState(
            wed, leaveDone = true, lastCallDone = true, answered = true, boardDone = Kit.first.tripId, stepGone = "office", stepShown = "office|WAIT 7:23", asleep = "x",
            said = setOf("left", "on:${Kit.first.tripId}"), downDone = Kit.main.tripId, askDone = Kit.main.tripId, downLooks = 2, lastCheck = 445, healthSaid = wed, quietUntil = 7L,
        )
        val s = e.forgotten(Kit.at(7, 30), busy)
        assertEquals("like a new day, but the site stays left alone and its trouble is not told twice", AlertState(wed, quietUntil = 7L, healthSaid = wed), s)
        // No trains in the plan of today: nothing wakes the phone any more until tomorrow.
        val stopped = Kit.engine(Kit.week.copy(days = listOf(Kit.morning.copy(date = wed, legs = emptyList(), leaveAt = null))))
        val alarms = stopped.alarms(Kit.at(7, 30), Kit.ms(Kit.at(7, 30)), s, Kit.at(6, 10), false)
        assertTrue("$alarms", listOfNotNull(alarms.leave, alarms.check).all { it.toLocalDate() > wed })
        // Started again before the train goes: "Leave home now" comes once more.
        assertEquals(listOf("Leave home now"), e.speak(Kit.at(7, 10), e.forgotten(Kit.at(7, 5), busy)).alerts.map { it.title })
    }

    @Test
    fun leaveAlertRingsAtTenPastSeven() {
        val e = engine()
        assertEquals(at(7, 10), e.plan(at(6, 0)).leave)
        assertEquals("too early", 0, e.speak(at(7, 9), fresh).alerts.size)
        assertEquals("a second early is fine", 1, e.speak(at(7, 9, 59), fresh).alerts.size)
        val out = e.speak(at(7, 10), fresh)
        assertEquals(listOf("Leave home now / Catch the 7:23 to Panvel, platform 1."), words(out))
        assertEquals(first.tripId, out.alerts.single().tripId)
        assertEquals("never twice", 0, e.speak(at(7, 11), out.state).alerts.size)
        assertEquals("the last call is next", at(7, 15), e.plan(at(7, 10), out.state).leave)
        assertEquals("then tomorrow", at(7, 10, 0, wed.plusDays(1)), e.plan(at(7, 16), out.state).leave)
        assertEquals("missed by seconds: now", at(7, 11), e.plan(at(7, 11)).leave)
        assertEquals("phone restarted at 7:18", 1, e.speak(at(7, 18), fresh).alerts.size)
        assertEquals("the train has left", 0, e.speak(at(7, 23), fresh).alerts.size)
    }

    @Test
    fun leaveAlertSkipsDaysOff() {
        val thu = wed.plusDays(1)
        val fri = wed.plusDays(2)
        val sat = wed.plusDays(3)
        val mon = wed.plusDays(5)
        assertEquals(at(7, 10, 0, mon), engine().plan(at(8, 0, 0, fri), AlertState(fri, leaveDone = true)).leave)
        assertEquals(at(7, 10, 0, thu), engine(today = TodayOverride(wed, false)).plan(at(6, 0)).leave)
        assertEquals(at(7, 10, 0, sat), engine(today = TodayOverride(sat, true)).plan(at(6, 0, 0, sat), AlertState(sat)).leave)
        assertEquals("a working Saturday", at(7, 10, 0, sat), engine(marks = mapOf(sat to DayMark("work"))).plan(at(6, 0, 0, sat), AlertState(sat)).leave)
        val off = mapOf(wed to DayMark("leave"), thu to DayMark("holiday"))
        assertEquals(at(7, 10, 0, fri), engine(marks = off).plan(at(6, 0)).leave)
        assertEquals("the switch of today wins", at(7, 10), engine(marks = off, today = TodayOverride(wed, true)).plan(at(6, 0)).leave)
        assertEquals(0, engine(marks = off).speak(at(7, 10), fresh).alerts.size)
        assertNull(engine(Kit.week.copy(alerts = false)).plan(at(6, 0)).leave)
    }

    @Test
    fun theDayHasItsOwnPlan() {
        // Reach office by 8:30 on Thursday: another first train, so another alarm.
        val early = Kit.morning.copy(date = wed.plusDays(1), leaveAt = 400, windowFrom = 395, legs = listOf(first.copy(tripId = "?", dep = 413, arr = 418), main))
        val e = engine(Kit.week.copy(days = listOf(Kit.morning.copy(date = wed), early)), tt = null)
        assertEquals(at(7, 10), e.plan(at(6, 0)).leave)
        assertEquals(at(6, 40, 0, wed.plusDays(1)), e.plan(at(8, 0), fresh.copy(leaveDone = true)).leave)
        assertEquals("then the routine", at(7, 10, 0, wed.plusDays(2)), e.plan(at(8, 0, 0, wed.plusDays(1)), AlertState(wed.plusDays(1), leaveDone = true)).leave)
        val done = engine(Kit.week.copy(days = listOf(Kit.morning.copy(date = wed, legs = emptyList()))))
        assertNull("office reached: nothing more today", done.planFor(wed))
        assertEquals(at(7, 10, 0, wed.plusDays(1)), done.plan(at(8, 45)).leave)
    }

    @Test
    fun leaveAlertFollowsTheStoredTimetable() {
        val moved = Timetable("web", "x", null, Kit.table.trips.map { t -> if (t.id == first.tripId) t.copy(stops = t.stops.map { it.copy(time = it.time - 4) }) else t })
        val e = engine(tt = moved)
        assertEquals(at(7, 6), e.plan(at(6, 0)).leave)
        assertEquals("the window moves too", at(7, 1), e.plan(at(6, 0)).check)
        assertEquals("Catch the 7:19 to Panvel, platform 1.", e.speak(at(7, 6), fresh).alerts.single().text)
        assertEquals("no timetable: times of the plan", at(7, 10), engine(tt = null).plan(at(6, 0)).leave)
        assertEquals("Catch the 7:23 to Panvel.", engine(tt = null).speak(at(7, 10), fresh).alerts.single().text)
    }

    @Test
    fun aTrainThatDoesNotRunTodayIsNotPromised() {
        val sun = wed.plusDays(4)
        val weekdaysOnly = Timetable("web", "x", null, Kit.table.trips.map { if (it.id == first.tripId) it.copy(days = listOf(1, 2, 3, 4, 5, 6)) else it })
        val e = engine(today = TodayOverride(sun, true), tt = weekdaysOnly)
        assertEquals("Your 7:23 does not run today. Open GoLocal to see today's plan.", e.speak(at(7, 10, 0, sun), AlertState(sun)).alerts.single().text)
        assertNull("no step for it", e.step(at(7, 12, 0, sun), 0L, AlertState(sun)))
        // On a public holiday, only what the plan of that day says counts.
        val notOnHolidays = Timetable("web", "x", null, Kit.table.trips.map { if (it.id == first.tripId) it.copy(note = "Not on Sunday and Holidays") else it })
        val holiday = Kit.week.copy(days = listOf(Kit.morning.copy(date = wed, holiday = "Christmas")))
        assertTrue(engine(holiday, tt = notOnHolidays).speak(at(7, 10), fresh).alerts.single().text.startsWith("Your 7:23 does not run today."))
        assertTrue(engine(tt = notOnHolidays).speak(at(7, 10), fresh).alerts.single().text.startsWith("Catch the 7:23"))
    }

    @Test
    fun extraSentences() {
        val day = Kit.morning.copy(date = wed, extra = listOf("Today is Christmas.", "Your train pass ends on Monday."))
        val week = Kit.week.copy(days = listOf(day))
        val slow = fresh.copy(lineWords = "Harbour line 12 min late, Thane line normal")
        assertEquals(
            "Catch the 7:23 to Panvel, platform 1. Harbour line 12 min late, Thane line normal. Today is Christmas. Your train pass ends on Monday.",
            engine(week).speak(at(7, 10), slow).alerts.single().text,
        )
        // The live status: once per trouble, also when the web part put the same sentence into the plan.
        val broken = Health(badDays = listOf(wed.minusDays(2), wed.minusDays(1)))
        val both = Kit.week.copy(days = listOf(day.copy(extra = listOf(Health.SENTENCE))))
        val out = engine(both, health = broken).speak(at(7, 10), fresh)
        assertEquals("Catch the 7:23 to Panvel, platform 1. Live status is not working.", out.alerts.single().text)
        val tomorrow = AlertState.parse(out.state.toJson(), wed.plusDays(1))
        assertEquals("Catch the 7:23 to Panvel, platform 1.", engine(health = broken).speak(at(7, 10, 0, wed.plusDays(1)), tomorrow).alerts.single().text)
    }

    @Test
    fun theNextAlertIsReadyForALockedPhone() {
        val thu = wed.plusDays(1)
        val n = engine().nextLeaveAlert(wed.atTime(22, 0), fresh.copy(leaveDone = true))!!
        assertEquals(thu.atTime(7, 10), n.at)
        assertEquals("not after the train", thu.atTime(7, 23), n.until)
        assertEquals("Catch the 7:23 to Panvel, platform 1.", n.alert.text)
        assertEquals(thu.plusDays(1).atTime(7, 10), engine(marks = mapOf(thu to DayMark("leave"))).nextLeaveAlert(wed.atTime(22, 0), fresh)!!.at)
        assertNull(engine(Kit.week.copy(alerts = false)).nextLeaveAlert(wed.atTime(22, 0), fresh))
    }

    // ---- last call ----

    @Test
    fun lastCall() {
        val e = engine()
        val rung = e.speak(at(7, 10), fresh).state
        assertEquals(0, e.speak(at(7, 14), rung).alerts.size)
        val out = e.speak(at(7, 15), rung)
        assertEquals(listOf("Last call for the 7:23 / Leave now, or take the 7:32."), words(out))
        assertEquals("replaces the first one", Alert.Kind.LEAVE, out.alerts.single().kind)
        assertEquals("once", 0, e.speak(at(7, 16), out.state).alerts.size)
        val gone = e.answered(at(7, 12), rung)
        assertTrue(gone.answered)
        assertEquals("he left home", 0, e.speak(at(7, 15), gone).alerts.size)
        assertEquals("and no alarm for it", at(7, 10, 0, wed.plusDays(1)), e.plan(at(7, 12), gone).leave)
        assertFalse("opening the app the evening before is no answer", e.answered(at(22, 0), fresh).answered)
        for (week in listOf(Kit.week.copy(lastCallMin = 0), Kit.week.copy(routine = Kit.morning.copy(next = null)), Kit.week.copy(lastCallMin = 13))) {
            assertEquals(0, engine(week).speak(at(7, 24), rung).alerts.size)
            assertEquals(0, engine(week).speak(at(7, 20), rung).alerts.size)
        }
        assertEquals("restarted late: first the first alert", "Leave home now", e.speak(at(7, 17), fresh).alerts.single().title)
    }

    // ---- looks ----

    /** Follows the alarms of one day, without leave alert and step, and answers every request with [delay]. */
    private fun looks(week: WatchWeek = Kit.week, delay: Int = 0): List<String> {
        val e = engine(week.copy(lockStep = false))
        var s = fresh.copy(lineDone = true, leaveDone = true, answered = true)
        var now = at(7, 0)
        val out = ArrayList<String>()
        while (true) {
            now = e.plan(now, s).check!!
            if (now.toLocalDate() != wed) return out
            out.add(fmt(minutesOf(wed, now)))
            val (ask, asked) = e.ask(now, ms(now), s)
            assertTrue("never woken for nothing at $now", ask.requests > 0)
            s = e.hear(now, ms(now), asked, ask, Answers(ask.trains.associate { it.tripId to LiveReport(delay, ms(now), "ok") })).state
        }
    }

    @Test
    fun asksOnlyWhatHelps() {
        val e = engine()
        val (ask, s) = e.ask(at(7, 5), 0L, fresh)
        assertTrue(ask.line)
        assertEquals("the 7:43 starts later, so nobody can report about it", listOf(first.tripId, "T1", "T2", "T3"), ask.trains.map { it.tripId })
        assertEquals(5, ask.requests)
        assertEquals("not twice", 0, e.ask(at(7, 6), 0L, s).first.requests)
        val done = s.copy(lineDone = true)
        assertEquals(listOf(first.tripId), e.ask(at(7, 10), 0L, done).first.trains.map { it.tripId })
        assertEquals(listOf(main.tripId), e.ask(at(7, 33), 0L, done.copy(lastCheck = 441)).first.trains.map { it.tripId })
        assertTrue(e.ask(at(7, 43), 0L, done.copy(lastCheck = 459)).first.isNothing)
        assertTrue("asleep before the window", e.ask(at(7, 4), 0L, fresh).first.isNothing)
        assertTrue(engine(today = TodayOverride(wed, false)).ask(at(7, 10), 0L, fresh).first.isNothing)
        assertTrue("news that did not come are asked once more", e.ask(at(7, 10), 0L, s).first.line)
        assertFalse(e.ask(at(7, 15), 0L, e.ask(at(7, 10), 0L, s).second).first.line)
    }

    @Test
    fun theRhythmOfTheLooks() {
        assertEquals(listOf("7:05", "7:10", "7:15", "7:18", "7:21", "7:33", "7:36", "7:39", "7:42"), looks())
        // 8 minutes late: the looks go on until the train has really left.
        assertEquals(listOf("7:05", "7:10", "7:15", "7:20", "7:25", "7:28", "7:33", "7:38", "7:43", "7:46", "7:49"), looks(delay = 8))
        assertEquals("never after the end of the window", listOf("7:25", "7:30"), looks(Kit.week.copy(routine = Kit.morning.copy(windowUntil = 450)), 90).takeLast(2))
    }

    @Test
    fun aSiteThatSaysNoIsLeftAlone() {
        val e = engine()
        val now = at(7, 5)
        val ask = Ask(false, emptyList(), emptyList(), null)
        val out = e.hear(now, ms(now), fresh, ask, Answers(mapOf(first.tripId to LiveReport.parse(first.tripId, 403, "", ms(now)))))
        assertEquals("nothing to ask", 0, e.ask(at(7, 10), ms(at(7, 10)), out.state).first.requests)
        assertEquals("only the step is left", at(7, 23), e.plan(at(7, 5), out.state).check)
        assertEquals("the leave alert still rings", at(7, 10), e.plan(at(7, 5), out.state).leave)
        assertEquals("kept over midnight", out.state.quietUntil, AlertState.parse(out.state.toJson(), wed.plusDays(1)).quietUntil)
    }

    @Test
    fun lookingAtTheAppPausesTheClosedOne() {
        val e = engine()
        val s = e.looked(at(7, 12), fresh.copy(leaveDone = true, answered = true, lastCheck = 430))
        assertEquals(432, s.lastCheck)
        assertEquals(at(7, 17), e.plan(at(7, 12), s).check)
        assertFalse("the page has read the news", e.ask(at(7, 17), 0L, s).first.line)
        assertNull("nothing changes outside the window", e.looked(at(22, 0), fresh).lastCheck)
    }

    // ---- late trains ----

    @Test
    fun lateWordsAreExact() {
        val e = engine()
        assertEquals(emptyList<String>(), words(e.round(at(7, 8), fresh, first to 4)))
        assertEquals(listOf("Your 7:23 is 8 min late / You still catch the 7:43 at Panvel."), words(e.round(at(7, 8), fresh, first to 8)))
        assertTrue("exactly 5 minutes to change", e.round(at(7, 8), fresh, first to 10).alerts.single().text.startsWith("You still catch"))
        val lost = e.round(at(7, 11), fresh, first to 15)
        assertEquals(listOf("Your 7:23 is 15 min late / You would miss the 7:43. Tap to choose another way."), words(lost))
        assertEquals("choose", lost.alerts.single().screen)
        assertEquals(listOf("Your 6:34 is 6 min late / You reach Khandeshwar at 7:27."), words(engine(evening).round(at(18, 20), fresh, home2 to 6)))
        assertEquals(0, engine(Kit.week.copy(lateAlertMin = 10)).round(at(7, 8), fresh, first to 9).alerts.size)
        assertEquals("alerts off", 0, engine(Kit.week.copy(alerts = false)).round(at(7, 8), fresh, first to 9).alerts.size)
        assertEquals("it has left", 0, e.round(at(7, 24), fresh, first to 9).alerts.size)
    }

    @Test
    fun speaksAgainOnlyWhenItGetsWorse() {
        val e = engine()
        var s = fresh
        fun round(now: LocalDateTime, vararg d: Pair<WatchLeg, Int?>): List<String> {
            val out = e.round(now, AlertState.parse(s.toJson(), now.toLocalDate()), *d)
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
        val both = e.round(at(7, 11), fresh, first to 15, main to 12)
        assertEquals(
            listOf("Your 7:23 is 15 min late / You still catch the 7:43 at Panvel.", "Your 7:43 is 12 min late / You reach Digha Gaon at 8:43."), words(both),
        )
        assertEquals("said 3 minutes ago", emptyList<String>(), words(e.round(at(7, 14), both.state, first to 16)))
        assertEquals("10 minutes ago: a late train does not get faster without news", emptyList<String>(), words(e.round(at(7, 21), both.state, first to 16)))
        assertEquals("news that it has caught up", "Your 7:23 is 16 min late / You would miss the 7:43. Tap to choose another way.", words(e.round(at(7, 21), both.state, first to 16, main to 0)).single())
    }

    // ---- line ----

    @Test
    fun aBadLineIsToldBeforeHeLeaves() {
        val e = engine()
        val bad = e.round(at(7, 5), fresh, first to 0, line = LineInfo(12, 22))
        assertEquals(listOf("Harbour line is 22 min late / Leave as planned or look for another way. Tap to see."), words(bad))
        assertEquals("line", bad.alerts.single().screen)
        assertTrue(bad.state.lineDone)
        assertEquals(0, e.round(at(7, 12), fresh.copy(answered = true), line = LineInfo(12, 22)).alerts.size)
        val slow = e.round(at(7, 5), fresh, line = LineInfo(4, 12))
        assertEquals(0, slow.alerts.size)
        assertEquals("Catch the 7:23 to Panvel, platform 1. Harbour line 12 min late.", e.speak(at(7, 10), slow.state).alerts.single().text)
        assertNull(e.round(at(7, 5), fresh, line = LineInfo(4, 6)).state.lineWords)
        // The Thane line comes from the sample trains, not from his own.
        val (ask, s) = e.ask(at(7, 5), 0L, fresh)
        val now = at(7, 5)
        val live = Kit.live(first.tripId to 0, "T1" to 12, "T2" to 30, "T3" to 11, now = now)
        assertEquals("Thane line about 12 min late", e.hear(now, ms(now), s, ask, Answers(live, LineInfo())).state.lineWords)
        assertFalse("no news: try again", e.hear(now, ms(now), s, ask, Answers(live, null)).state.lineDone)
    }

    // ---- no sign ----

    @Test
    fun noSignOfHisTrain() {
        val e = engine()
        val done = fresh.copy(lineDone = true, leaveDone = true)
        fun round(now: LocalDateTime, s: AlertState, own: LiveReport, near: Int): Triple<List<String>, List<String>, AlertState> {
            val (ask, asked) = e.ask(now, ms(now), s)
            val live = ask.trains.associate { t -> t.tripId to if (t.tripId == first.tripId) own else if (t.tripId.removePrefix("H").toInt() <= near) LiveReport(2, ms(now), "ok") else LiveReport(null, 0, "no-report") }
            val out = e.hear(now, ms(now), asked, ask, Answers(live))
            return Triple(ask.trains.map { it.tripId }, words(out), out.state)
        }
        val none = LiveReport(null, 0, "no-report")
        val one = round(at(7, 5), done, none, 3)
        assertEquals("others are not asked in the same round", listOf(first.tripId), one.first)
        val two = round(at(7, 10), one.third, none, 2)
        assertEquals("only those that run", listOf(first.tripId, "H1", "H2", "H3"), two.first)
        assertEquals(listOf("No sign of your 7:23 / Look at the indicator. Next: 7:32."), two.second)
        val three = round(at(7, 15), two.third, none, 3)
        assertEquals("once per train", listOf(first.tripId), three.first)
        assertEquals(emptyList<String>(), three.second)
        assertEquals("one other report is not enough", emptyList<String>(), round(at(7, 10), one.third, none, 1).second)
        for (why in listOf("offline", "error", "blocked")) assertEquals(why, emptyList<String>(), round(at(7, 10), one.third, LiveReport(null, 0, why), 3).second)
        // Seen 25 minutes ago or less: it is on its way.
        assertEquals("an old report is a sign", emptyList<String>(), round(at(7, 10), one.third, LiveReport(null, ms(at(6, 46)), "stale"), 3).second)
        assertEquals("a very old one is not", 1, round(at(7, 10), one.third, LiveReport(null, ms(at(6, 44)), "stale"), 3).second.size)
        val seen = one.third.copy(seen = mapOf(first.tripId to AlertState.Seen(0, ms(at(6, 50)))))
        assertEquals("nobody else is asked then", listOf(first.tripId), round(at(7, 10), seen, none, 3).first)
        assertEquals(emptyList<String>(), round(at(7, 10), seen, none, 3).second)
        // A train that starts at his station can not be judged.
        assertEquals(listOf(main.tripId), round(at(7, 36), done.copy(silent = setOf(main.tripId), lastCheck = 453), none, 3).first)
    }

    // ---- lock-screen step ----

    private fun WatchEngine.shown(now: LocalDateTime, s: AlertState = fresh) = step(now, ms(now), s)?.let { listOf(it.title, it.text, it.short) }

    private fun seen(leg: WatchLeg, delay: Int, now: LocalDateTime) = fresh.copy(seen = mapOf(leg.tripId to AlertState.Seen(delay, ms(now))))

    @Test
    fun theStepsOfAMorning() {
        val e = engine()
        assertNull("not before the leave alert", e.step(at(7, 9), 0L, fresh))
        assertEquals(listOf("LEAVE for the 7:23", "To Panvel, platform 1. Timetable only", "7:23"), e.shown(at(7, 10)))
        assertEquals(listOf("LEAVE for the 7:23", "To Panvel, platform 1. On time", "7:23"), e.shown(at(7, 15), seen(first, 0, at(7, 15))))
        assertEquals("he must be there now", listOf("WAIT 7:23", "To Panvel, platform 1. Timetable only", "7:23"), e.shown(at(7, 18)))
        assertEquals(listOf("WAIT 7:27", "To Panvel, platform 1. 4 min late", "7:27"), e.shown(at(7, 24), seen(first, 4, at(7, 21))))
        assertEquals(listOf("STAY 7:28", "Until Panvel. Then switch to the 7:43", "7:28"), e.shown(at(7, 23)))
        assertEquals(listOf("STAY 7:40", "You would miss the 7:43. Tap to choose another way.", "7:40"), e.shown(at(7, 36), seen(first, 12, at(7, 33))))
        assertEquals("choose", e.step(at(7, 36), ms(at(7, 36)), seen(first, 12, at(7, 33)))!!.screen)
        assertEquals(listOf("SWITCH 7:43", "Panvel: Thane train, look at the indicator", "7:43"), e.shown(at(7, 28)))
        assertEquals(listOf("STAY 8:31", "Until Digha Gaon. Office 8:41", "8:31"), e.shown(at(7, 43)))
        assertEquals(listOf("STAY 8:35", "Until Digha Gaon. Office 8:45. 4 min late", "8:35"), e.shown(at(7, 50), seen(main, 4, at(7, 39))))
        assertNull(e.step(at(8, 32), 0L, fresh))
        val note = e.step(at(7, 12), 0L, fresh)!!
        assertEquals("the clock runs to the departure", 443, note.until)
        assertEquals("Android removes it one minute after the last arrival", 512, note.end)
        assertEquals(first.tripId, note.missed)
        assertNull("no button while riding", e.step(at(7, 24), 0L, fresh)!!.missed)
    }

    @Test
    fun aLostChangeLeavesNoWrongStep() {
        val late = fresh.copy(seen = mapOf(first.tripId to AlertState.Seen(20, 0L)))
        assertEquals("STAY 7:48", engine().step(at(7, 44), 0L, late)!!.title)
        assertNull(engine().step(at(7, 48), 0L, late))
    }

    @Test
    fun theStepsOfAnEvening() {
        val e = engine(evening)
        assertEquals(listOf("WAIT 6:19", "To Thane, platform 3. Timetable only", "6:19"), e.shown(at(18, 1)))
        assertEquals(listOf("STAY 6:25", "Until Thane. Then switch to the 6:34", "6:25"), e.shown(at(18, 20)))
        assertEquals(listOf("SWITCH 6:34", "Thane: Panvel train, look at the indicator", "6:34"), e.shown(at(18, 25)))
        assertEquals(listOf("STAY 7:21", "Until Khandeshwar. Home 7:26", "7:21"), e.shown(at(18, 40)))
        assertNull(e.step(at(17, 0), 0L, fresh))
        assertNull(engine(evening, today = TodayOverride(wed, false)).step(at(18, 20), 0L, fresh))
        assertNull(engine(evening.copy(lockStep = false)).step(at(18, 20), 0L, fresh))
    }

    @Test
    fun swipedAwayStaysAway() {
        val e = engine()
        val (first, one) = e.stepChange(at(7, 10), 0L, fresh, showing = false)
        assertTrue(first is StepChange.Show)
        assertEquals(StepChange.Keep, e.stepChange(at(7, 15), 0L, one, showing = true).first)
        assertTrue("new text", e.stepChange(at(7, 23), 0L, one, showing = true).first is StepChange.Show)
        val (gone, two) = e.stepChange(at(7, 15), 0L, AlertState.parse(one.toJson(), wed), showing = false)
        assertEquals(StepChange.Remove, gone)
        assertEquals("office", two.stepGone)
        assertEquals(StepChange.Remove, e.stepChange(at(7, 43), 0L, two, showing = false).first)
        assertEquals("and no wake-ups for it", at(7, 33), e.plan(at(7, 22), two.copy(leaveDone = true, lineDone = true, lastCheck = 441)).check)
        val home = engine(evening).stepChange(at(18, 1), 0L, two, showing = false).first
        assertTrue("the way home is another trip", home is StepChange.Show)
        // In the evening the note of the morning is long gone. That is no swipe.
        assertTrue(engine(evening).stepChange(at(18, 1), 0L, one, showing = false).first is StepChange.Show)
        assertEquals("day off", StepChange.Remove, engine(today = TodayOverride(wed, false)).stepChange(at(7, 15), 0L, one, showing = true).first)
    }

    // ---- place ----

    private val home = Fix(19.0080, 73.0955, 30.0)
    private val panvel = Fix(18.9893, 73.1213, 30.0)
    private val away = Fix(19.05, 73.02, 50.0)
    private val always = Kit.week.copy(location = "always")

    private fun WatchEngine.look(now: LocalDateTime, s: AlertState, fix: Fix?, places: List<PlaceCheck> = emptyList()): WatchEngine.Outcome {
        val (ask, asked) = ask(now, ms(now), s)
        assertNotNull("a look is due at $now", ask.place)
        return hear(now, ms(now), asked, ask, Answers(emptyMap(), null, fix), places)
    }

    @Test
    fun didYouMissIt() {
        val e = engine(always, locate = true)
        val s = fresh.copy(leaveDone = true, lineDone = true, lastCheck = 441)
        assertNull("too early", e.ask(at(7, 26), 0L, s).first.place)
        assertNull("not without the permission", engine(always).ask(at(7, 28), 0L, s).first.place)
        assertNull("not without the setting", engine(locate = true).ask(at(7, 28), 0L, s).first.place)
        val still = e.look(at(7, 28), s, home)
        assertEquals(listOf("Did you miss the 7:23? / You still seem to be near Khandeshwar."), words(still))
        assertEquals(PlaceCheck(wed, first.tripId, "KLMG", "still", 448), still.place)
        assertNull("one look per train", e.ask(at(7, 30), 0L, still.state).first.place)
        assertNotNull("never an automatic switch: the step goes on", e.step(at(7, 30), 0L, still.state))

        // He never answered and is still at home when the second train has left: sleep.
        val end = e.look(at(7, 47), still.state, home, listOf(still.place!!))
        assertEquals("asked once", emptyList<String>(), words(end))
        assertEquals("still", end.place!!.result)
        assertNull(e.step(at(7, 48), 0L, end.state))
        assertEquals("nothing more today", wed.plusDays(1), e.plan(at(7, 48), end.state).check!!.toLocalDate())
        assertNotNull("I'm on it", e.step(at(7, 48), 0L, e.onIt(end.state, main.tripId)))
        assertNotNull(e.step(at(7, 48), 0L, e.look(at(7, 47), still.state, home, listOf(still.place!!.copy(answer = "on"))).state))
    }

    @Test
    fun placesOnTheWay() {
        val e = engine(always, locate = true)
        val s = fresh.copy(leaveDone = true, lineDone = true, lastCheck = 441)
        val left = e.look(at(7, 28), s, away)
        assertEquals(0, left.alerts.size)
        assertEquals("left", left.place!!.result)
        val stuck = e.look(at(7, 47), left.state, panvel)
        assertEquals(listOf("Did you miss the 7:43? / You still seem to be near Panvel."), words(stuck))
        assertEquals(PlaceCheck(wed, main.tripId, "PNVL", "still", 467), stuck.place)
        assertEquals("unknown", e.look(at(7, 28), s, null).place!!.result)
        assertEquals("a rough position says nothing", "unknown", e.look(at(7, 28), s, Fix(19.0080, 73.0955, 1500.0)).place!!.result)
        val late = s.copy(seen = mapOf(first.tripId to AlertState.Seen(6, 0L)))
        assertNull("a late train is given its time", e.ask(at(7, 31), 0L, late).first.place)
        assertNotNull(e.ask(at(7, 34), 0L, late).first.place)
        assertNull("much too late to ask", e.ask(at(7, 40), 0L, s).first.place)
    }

    // ---- reminder ----

    @Test
    fun leaveOfficeBy() {
        val r = Reminder.parse("{\"date\":\"2026-12-23\",\"at\":1081,\"leaveBy\":1091,\"seatDep\":1114,\"home\":1166}")!!
        val e = engine(reminder = r)
        assertEquals(at(18, 1), e.plan(at(17, 0)).reminder)
        assertNull(e.reminderDue(at(18, 0)))
        val alert = e.reminderDue(at(18, 1))!!
        assertEquals("Leave office by 6:11 / For the 6:34 seat train. Home 7:26.", alert.title + " / " + alert.text)
        assertEquals("a restart at 6:05 rings at once", at(18, 5), e.plan(at(18, 5)).reminder)
        assertNull("too late", e.plan(at(18, 11)).reminder)
        for (bad in listOf(null, "", "null", "{}", "{\"date\":\"x\"}")) assertNull(Reminder.parse(bad))
    }

    // ---- state ----

    @Test
    fun theStateSurvivesItsFile() {
        val s = AlertState(
            wed, true, true, true, "a", 441, 2, true, "Harbour line 12 min late", mapOf("a" to 5), setOf("a"), mapOf("a" to AlertState.Seen(5, 9L)),
            setOf("b"), setOf("c"), setOf("d"), "KLMG", "office:a+b", "home", "office|x", 77L, wed.minusDays(1),
            setOf("left", "on:a"), "b", setOf("a"), "a NEU", "a", "b", 503, 1, "b", "office|y",
        )
        assertEquals(s, AlertState.parse(s.toJson(), wed))
        assertEquals(AlertState(wed.plusDays(1), quietUntil = 77L, healthSaid = wed.minusDays(1), widgetShown = "office|y"), AlertState.parse(s.toJson(), wed.plusDays(1)))
        assertEquals("the file of version 1", AlertState(wed, leaveDone = true), AlertState.parse("{\"date\":\"2026-12-23\",\"leaveDone\":true,\"told\":{},\"toldMissed\":[],\"seen\":{},\"quietUntil\":0}", wed))
        assertEquals(fresh, AlertState.parse("{", wed))
    }

    @Test
    fun aNewVersionWaitsUntilNoTripIsNear() {
        val e = Kit.engine()
        fun quiet(h: Int, m: Int) = e.isQuiet(Kit.at(h, m))
        assertTrue(quiet(2, 0))
        assertTrue(quiet(6, 19))
        assertFalse(quiet(6, 20)) // the window opens at 7:05
        assertFalse(quiet(7, 10))
        assertFalse(quiet(9, 30))
        assertTrue(quiet(9, 31))
        assertTrue(quiet(23, 50))
        val home = Kit.engine(Kit.week.copy(days = listOf(Kit.evening(Kit.wed))))
        assertTrue(home.isQuiet(Kit.at(17, 0)))
        assertFalse(home.isQuiet(Kit.at(18, 30)))
        assertTrue(Kit.engine(today = TodayOverride(Kit.wed, false)).isQuiet(Kit.at(7, 10)))
    }
}
