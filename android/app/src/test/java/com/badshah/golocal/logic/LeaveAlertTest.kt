package com.badshah.golocal.logic

import com.badshah.golocal.logic.TimetableTest.Companion.seed
import com.badshah.golocal.logic.TimetableTest.Companion.table
import com.badshah.golocal.logic.TimetableTest.Companion.trip
import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class LeaveAlertTest {
    private val wed = LocalDate.of(2026, 12, 23)
    private val thu = wed.plusDays(1)
    private val seed = seed()

    private fun leg(from: String, to: String, dep: Int): WatchLeg {
        val t = seed.trips.first { it.goes(from, to) && it.stop(from)!!.time == dep }
        return WatchLeg(t.id, t.line, from, to, dep, t.stop(to)!!.time)
    }

    private val morning = WatchPlan("office", null, listOf(leg("KLMG", "PNVL", 443), leg("PNVL", "DIGH", 463)), 5, 5, 13, alerts = true, vibrate = false)

    /** Kept outside the app's files, for a phone that restarted at night and is still locked at 7:10. */
    @Test
    fun theNextAlertIsReadyWithAllItsWords() {
        fun next(usual: WatchPlan? = morning, today: TodayOverride? = null, tt: Timetable? = seed) =
            WatchEngine(usual, null, today, tt).nextLeaveAlert(wed.atTime(22, 0), AlertState(wed, leaveDone = true))
        val n = next()!!
        assertEquals(thu.atTime(7, 10), n.at)
        assertEquals("not after the train", thu.atTime(7, 23), n.until)
        assertEquals("Leave home now / Catch the 7:23 to Panvel, platform 1.", n.alert.title + " / " + n.alert.text)
        assertFalse(n.vibrate)
        assertEquals("leave on that day", thu.plusDays(1).atTime(7, 10), next(today = TodayOverride(thu, false))!!.at)
        assertNull(next(usual = morning.copy(alerts = false)))
        // The same words as the normal alarm, also when the second train is gone.
        val gone = Timetable("web", "x", null, seed.trips.filter { !(it.goes("PNVL", "DIGH") && it.stop("PNVL")!!.time == 463) })
        val e = WatchEngine(morning, null, null, gone)
        assertEquals(e.leave(thu.atTime(7, 10), AlertState(thu)).alerts.single(), next(tt = gone)!!.alert)
        assertEquals("Your 7:43 does not run today. Open GoLocal to see today's plan.", next(tt = gone)!!.alert.text)
    }

    @Test
    fun aTrainThatWentAwayIsToldOnce() {
        val legs = listOf(WatchLeg("A", "trans", "KLMG", "DIGH", 443, 500), WatchLeg("B", "trans", "KLMG", "DIGH", 463, 520))
        val monday = table(trip("A", 443), trip("B", 463))
        val tuesday = table(trip("A", 443))
        assertEquals(1, TimetableDiff.of(monday, tuesday, legs).size)
        assertEquals("the same again on Wednesday", emptyList<TrainChange>(), TimetableDiff.of(tuesday, table(trip("A", 443)), legs))
    }
}
