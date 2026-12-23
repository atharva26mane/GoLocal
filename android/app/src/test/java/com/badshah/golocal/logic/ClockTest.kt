package com.badshah.golocal.logic

import java.time.LocalDate
import java.time.LocalDateTime
import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ClockTest {
    private val wed = LocalDate.of(2026, 12, 23)
    private val sat = LocalDate.of(2026, 12, 26)
    private val sun = LocalDate.of(2026, 12, 27)

    @Test
    fun timesLookTheSameInEveryLanguage() {
        val old = Locale.getDefault()
        try {
            Locale.setDefault(Locale.forLanguageTag("mr-IN-u-nu-deva"))
            assertEquals("7:23", fmt(443))
            assertEquals("12:05", fmt(5))
            assertEquals("12:00", fmt(720))
            assertEquals("6:34", fmt(18 * 60 + 34))
            assertEquals("12:10", fmt(1450))
        } finally {
            Locale.setDefault(old)
        }
    }

    @Test
    fun weekdaysCountFromSunday() {
        assertEquals(0, weekday(sun))
        assertEquals(3, weekday(wed))
        assertEquals(6, weekday(sat))
        assertEquals("Wednesday", weekdayName(wed))
    }

    @Test
    fun scheduleFollowsTheWeekUnlessChangedForThatDay() {
        assertTrue(isScheduleOn(wed, null))
        assertFalse(isScheduleOn(sat, null))
        assertFalse(isScheduleOn(sun, null))
        assertFalse(isScheduleOn(wed, TodayOverride(wed, false)))
        assertTrue(isScheduleOn(sat, TodayOverride(sat, true)))
        assertTrue(isScheduleOn(wed, TodayOverride(wed.minusDays(1), false)))
        assertFalse(isScheduleOn(sun, TodayOverride(sat, true)))
    }

    @Test
    fun marksAreReadCarefully() {
        val marks = DayMark.parseAll("{\"2026-12-23\":{\"kind\":\"leave\"},\"2026-12-26\":{\"kind\":\"work\",\"officeBy\":510},\"2026-12-24\":{\"kind\":\"x\"},\"soon\":{\"kind\":\"leave\"},\"2026-12-28\":null}")
        assertEquals(mapOf(wed to DayMark("leave"), sat to DayMark("work")), marks)
        assertFalse(isScheduleOn(wed, null, marks))
        assertTrue(isScheduleOn(sat, null, marks))
        assertTrue("today's switch wins", isScheduleOn(wed, TodayOverride(wed, true), marks))
        for (bad in listOf(null, "", "null", "[]", "{")) assertTrue(DayMark.parseAll(bad).isEmpty())
    }

    @Test
    fun overrideIsReadCarefully() {
        assertEquals(TodayOverride(wed, false), TodayOverride.parse("{\"date\":\"2026-12-23\",\"mode\":\"off\"}"))
        assertEquals(TodayOverride(wed, true), TodayOverride.parse(TodayOverride(wed, true).toJson()))
        for (bad in listOf(null, "", "null", "{}", "{\"date\":\"23/12\",\"mode\":\"on\"}", "{\"date\":\"2026-12-23\",\"mode\":\"x\"}")) {
            assertNull(TodayOverride.parse(bad))
        }
    }

    @Test
    fun widgetWords() {
        fun words(date: LocalDate, o: TodayOverride?) = WidgetText.of(date, o).let { listOf(it.on, it.title, it.sub) }
        assertEquals(listOf(true, "Schedule on", "Wednesday"), words(wed, null))
        assertEquals(listOf(false, "Leave today", "No alerts"), words(wed, TodayOverride(wed, false)))
        assertEquals(listOf(false, "Start today's schedule", "Saturday, off by itself"), words(sat, null))
        assertEquals(listOf(true, "Schedule on", "Saturday"), words(sat, TodayOverride(sat, true)))
        fun marked(date: LocalDate, kind: String, o: TodayOverride? = null, name: String? = null) =
            WidgetText.of(date, o, mapOf(date to DayMark(kind)), name).let { listOf(it.on, it.title, it.sub) }
        assertEquals(listOf(false, "Leave today", "No alerts"), marked(wed, "leave"))
        assertEquals(listOf(false, "Holiday", "Christmas"), marked(wed, "holiday", name = "Christmas"))
        assertEquals(listOf(false, "Holiday", "No alerts"), marked(wed, "holiday"))
        assertEquals(listOf(true, "Schedule on", "Saturday"), marked(sat, "work"))
        assertEquals("the switch of today wins", listOf(true, "Schedule on", "Wednesday"), marked(wed, "holiday", TodayOverride(wed, true)))
        assertEquals(listOf(false, "Leave today", "No alerts"), marked(wed, "work", TodayOverride(wed, false)))
    }

    @Test
    fun updateDayStartsAtSix() {
        fun t(day: Int, h: Int, m: Int) = LocalDateTime.of(2026, 12, day, h, m)
        assertTrue(SyncDue.isDue(null, t(23, 7, 0)))
        assertTrue(SyncDue.isDue(t(22, 23, 0), t(23, 6, 0)))
        assertFalse(SyncDue.isDue(t(22, 23, 0), t(23, 5, 59)))
        assertFalse(SyncDue.isDue(t(23, 6, 1), t(23, 22, 0)))
        assertTrue(SyncDue.isDue(t(22, 5, 0), t(23, 5, 0)))
        assertTrue("a wrong clock must not block updates for ever", SyncDue.isDue(t(28, 6, 0), t(23, 7, 0)))
        fun next(now: LocalDateTime, lastOk: LocalDateTime? = null, on: (LocalDate) -> Boolean = { !isWeekend(it) }) = SyncDue.nextMorning(now, lastOk, on)
        assertEquals(t(23, 6, 2), next(t(23, 5, 0)))
        assertEquals(t(24, 6, 2), next(t(23, 6, 2)))
        assertEquals("not on the weekend", t(28, 6, 2), next(t(25, 7, 0)))
        assertEquals("never when all days are off", null, next(t(23, 5, 0)) { false })
        assertEquals("he opened the app at 6:01", t(24, 6, 2), next(t(23, 6, 1), t(23, 6, 1)))
        assertEquals("yesterday's update does not count", t(23, 6, 2), next(t(23, 5, 0), t(22, 7, 0)))
        assertEquals(LocalDateTime.of(2026, 12, 24, 0, 0, 5), SyncDue.nextMidnight(t(23, 23, 59)))
    }

    @Test
    fun minutesOfTheDay() {
        assertEquals(443, minutesOf(wed, LocalDateTime.of(2026, 12, 23, 7, 23, 59)))
        assertEquals(1450, minutesOf(wed, LocalDateTime.of(2026, 12, 24, 0, 10)))
        assertEquals(-1, minutesOf(wed, LocalDateTime.of(2026, 12, 22, 23, 59, 30)))
        assertEquals(LocalDateTime.of(2026, 12, 24, 0, 10), atMinute(wed, 1450))
    }
}
