package com.badshah.golocal.logic

import com.badshah.golocal.logic.Kit.ms
import java.time.LocalDate
import java.time.LocalDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * His most important wish: the app sleeps when he does not need it. This plays 14 days minute by minute in the same
 * order as Alarms and AlertRunner, and counts every start of the closed app and every request.
 */
class PowerTest {
    private class Day(val wakes: ArrayList<String> = ArrayList(), var requests: Int = 0, var fixes: Int = 0, val said: ArrayList<String> = ArrayList())

    private val start = LocalDate.of(2026, 12, 21) // a Monday

    private inner class Phone(var week: WatchWeek, val marks: Map<LocalDate, DayMark>, val locate: Boolean, val lateMin: Int?, val widget: Boolean = false) {
        val days = HashMap<LocalDate, Day>()
        var now: LocalDateTime = start.atStartOfDay()
        var state = AlertState(start)
        var health = Health()
        var synced: LocalDateTime? = null
        var today: TodayOverride? = null

        fun day(date: LocalDate = now.toLocalDate()) = days.getOrPut(date) { Day() }

        fun engine() = Kit.engine(week, today, marks, health = health, locate = locate)

        fun plan() = engine().alarms(now, ms(now), state, synced, widget)

        /** Sleeps until [end], waking up for every alarm. */
        fun sleepUntil(end: LocalDateTime) {
            while (true) {
                val plan = plan()
                val next = listOfNotNull(plan.leave, plan.check, plan.day, plan.reminder).minOrNull()
                if (next == null || next >= end) break
                assertTrue("time goes on: $next after $now", next >= now)
                // Android is never early and always a little late.
                now = next.plusNanos(40_000_000)
                day().wakes.add(fmt(minutesOf(next.toLocalDate(), next)))
                if (next == plan.day) {
                    synced = now
                    day().requests++
                }
                if (next == plan.leave || next == plan.check) wake()
            }
            now = end
        }

        private fun wake() {
            val spoken = engine().speak(now, state)
            state = spoken.state
            day().said.addAll(spoken.alerts.map { it.title })
            val (ask, asked) = engine().ask(now, ms(now), state)
            // The state goes through its file every time, as on the phone.
            state = AlertState.parse(asked.toJson(), now.toLocalDate())
            day().requests += ask.requests
            if (ask.place != null) day().fixes++
            val live = ask.trains.associate { it.tripId to if (lateMin == null) LiveReport(null, 0, "error") else LiveReport(lateMin, ms(now), "ok") }
            if (live.isNotEmpty()) health = health.after(now.toLocalDate(), live.values)
            // Far away from every station.
            val heard = engine().hear(now, ms(now), state, ask, Answers(live, LineInfo(4, 4), Fix(19.1, 73.0, 20.0)))
            state = heard.state
            day().said.addAll(heard.alerts.map { it.title })
        }

        /** He taps "I'm leaving", picks a train and puts the phone away. */
        fun goHome(date: LocalDate) {
            sleepUntil(date.atTime(18, 1))
            week = week.copy(days = listOf(Kit.evening(date)))
            state = engine().looked(now, state)
        }
    }

    private val leave = start.plusDays(2)
    private val christmas = start.plusDays(4)
    private val evenings = listOf(start, start.plusDays(3), start.plusDays(7))
    private val off = listOf(leave, christmas) + listOf(5L, 6L, 12L, 13L).map { start.plusDays(it) }

    private fun twoWeeks(locate: Boolean, late: Int?, widget: Boolean = false): Phone {
        val phone = Phone(Kit.week, mapOf(leave to DayMark("leave"), christmas to DayMark("holiday")), locate, late, widget)
        for (i in 0L..13L) {
            val date = start.plusDays(i)
            if (date in evenings) phone.goHome(date)
        }
        phone.sleepUntil(start.plusDays(14).atStartOfDay())
        return phone
    }

    @Test
    fun fourteenDaysWithExactWakeUps() {
        val morning = listOf("6:02", "7:05", "7:10", "7:15", "7:18", "7:21", "7:23", "7:28", "7:33", "7:36", "7:39", "7:43")
        val evening = listOf("6:06", "6:11", "6:14", "6:17", "6:19", "6:25", "6:28", "6:31", "6:34")
        for (widget in listOf(false, true)) {
            val phone = twoWeeks(locate = false, late = 0, widget = widget)
            for (i in 0L..13L) {
                val date = start.plusDays(i)
                val day = phone.day(date)
                if (date in off) {
                    assertEquals("$date sleeps", emptyList<String>(), day.wakes)
                    assertEquals("$date asks nothing", 0, day.requests)
                    continue
                }
                val home = date in evenings
                assertEquals("$date", if (home) morning + evening else morning, day.wakes)
                // Timetable 1; first look: news, his train and 3 trains of the Thane line; then one train at a time.
                assertEquals("$date", if (home) 20 else 13, day.requests)
                assertEquals("no location", 0, day.fixes)
                assertEquals(listOf("Leave home now", "Last call for the 7:23"), day.said)
            }
        }
    }

    /** "Get down" costs one look and one alarm, the question after it one more. Nothing else, and nothing on a day off. */
    @Test
    fun gettingDownCostsThreeWakeUps() {
        val base = listOf("6:02", "7:05", "7:10", "7:15", "7:18", "7:21", "7:23", "7:28", "7:33", "7:36", "7:39", "7:43")
        val down = Kit.morning.copy(down = Down("DIGH"), ask = true)
        val phone = Phone(Kit.week.copy(routine = down), mapOf(leave to DayMark("leave")), false, 0, widget = true)
        phone.sleepUntil(start.plusDays(7).atStartOfDay())
        for (i in 0L..6L) {
            val date = start.plusDays(i)
            val day = phone.day(date)
            if (date == leave || i > 4) {
                assertEquals("$date sleeps", emptyList<String>(), day.wakes)
                assertEquals("$date asks nothing", 0, day.requests)
                continue
            }
            assertEquals("$date", base + listOf("8:23", "8:29", "8:33"), day.wakes)
            assertEquals("one request more", 14, day.requests)
            assertEquals(listOf("Leave home now", "Last call for the 7:23", "Get down: Digha Gaon is next", "Was it easy to get down?"), day.said)
        }
        // A late train: everything moves with it.
        val late = Phone(Kit.week.copy(routine = down), emptyMap(), false, 4)
        late.sleepUntil(start.plusDays(1).atStartOfDay())
        assertEquals(listOf("8:27", "8:33", "8:37"), late.day(start).wakes.takeLast(3))
        // No internet all day: by the timetable.
        val offline = Phone(Kit.week.copy(routine = down), emptyMap(), false, null)
        offline.sleepUntil(start.plusDays(1).atStartOfDay())
        assertEquals(listOf("8:23", "8:29", "8:33"), offline.day(start).wakes.takeLast(3))
    }

    @Test
    fun theLocationCostsOneMoreWakeUp() {
        val phone = twoWeeks(locate = true, late = 0)
        assertEquals("never without his setting", 0, phone.days.values.sumOf { it.fixes })
        val on = Phone(Kit.week.copy(location = "always"), emptyMap(), true, 0)
        on.sleepUntil(start.plusDays(7).atStartOfDay())
        for (i in 0L..4L) {
            assertEquals(listOf("7:43", "7:47"), on.day(start.plusDays(i)).wakes.takeLast(2))
            assertEquals(13, on.day(start.plusDays(i)).wakes.size)
            assertEquals("one look per train", 2, on.day(start.plusDays(i)).fixes)
        }
        for (i in 5L..6L) assertEquals(0, on.day(start.plusDays(i)).wakes.size)
        val refused = Phone(Kit.week.copy(location = "always"), emptyMap(), false, 0)
        refused.sleepUntil(start.plusDays(1).atStartOfDay())
        assertEquals("Android does not allow it", 12, refused.day(start).wakes.size)
    }

    @Test
    fun lateTrainsAndABrokenSiteStayWithinLimits() {
        for (late in listOf(9, 45, 90, null)) {
            val phone = twoWeeks(locate = true, late = late)
            for (i in 0L..13L) {
                val day = phone.day(start.plusDays(i))
                if (start.plusDays(i) in off) assertEquals(0, day.wakes.size) else assertTrue("$late min late: ${day.wakes}", day.wakes.size in 12..60)
                assertTrue("the same minute never twice: ${day.wakes}", day.wakes.zipWithNext().none { it.first == it.second })
            }
        }
    }

    @Test
    fun switchedOffForTodayNothingIsLeft() {
        val phone = Phone(Kit.week, emptyMap(), true, 0)
        phone.sleepUntil(start.atTime(7, 12))
        phone.today = TodayOverride(start, false)
        val plan = phone.plan()
        val tomorrow = start.plusDays(1).atStartOfDay()
        for (at in listOf(plan.leave, plan.check, plan.day)) assertTrue("$at", at!! >= tomorrow)
        assertEquals("no widget, no midnight", null, plan.widget)
        phone.sleepUntil(tomorrow)
        assertEquals(listOf("6:02", "7:05", "7:10"), phone.day(start).wakes)
    }

    @Test
    fun aLongHolidayHasNoAlarmsAtAll() {
        val marks = (0L..12L).associate { start.plusDays(it) to DayMark("leave") }
        val plan = Kit.engine(marks = marks).alarms(start.atTime(6, 0), 0L, AlertState(start), null, false)
        assertEquals(AlarmPlan(null, null, null, null, null), plan)
        val widget = Kit.engine(marks = marks).alarms(start.atTime(6, 0), 0L, AlertState(start), null, true)
        assertEquals("only the quiet midnight for the widget", AlarmPlan(null, null, null, null, start.plusDays(1).atTime(0, 0, 5)), widget)
    }

    @Test
    fun withoutStepAndAlertsTheAppHardlyWakes() {
        val silent = Phone(Kit.week.copy(alerts = false, lockStep = false), emptyMap(), false, 0)
        silent.sleepUntil(start.plusDays(7).atStartOfDay())
        assertEquals("only the timetable", listOf("6:02"), silent.day(start).wakes)
        val step = Phone(Kit.week.copy(alerts = false), emptyMap(), false, 0)
        step.sleepUntil(start.plusDays(1).atStartOfDay())
        assertEquals("only the lock screen, no network", listOf("6:02", "7:10", "7:23", "7:28", "7:43"), step.day(start).wakes)
        assertEquals(1, step.day(start).requests)
        assertEquals(emptyList<String>(), step.day(start).said)
        val alerts = Phone(Kit.week.copy(lockStep = false, lastCallMin = 0), emptyMap(), false, 0)
        alerts.sleepUntil(start.plusDays(1).atStartOfDay())
        assertEquals(listOf("6:02", "7:05", "7:10", "7:15", "7:18", "7:21", "7:33", "7:36", "7:39", "7:42"), alerts.day(start).wakes)
    }
}
