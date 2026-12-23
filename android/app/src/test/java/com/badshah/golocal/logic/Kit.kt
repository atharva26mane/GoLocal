package com.badshah.golocal.logic

import com.badshah.golocal.logic.TimetableTest.Companion.seed
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneOffset

/** His usual week, with the trains of the hand-collected timetable. */
internal object Kit {
    val wed: LocalDate = LocalDate.of(2026, 12, 23)
    val table = seed()

    fun at(h: Int, m: Int, s: Int = 0, date: LocalDate = wed): LocalDateTime = date.atTime(h, m, s)

    fun ms(t: LocalDateTime) = t.minusMinutes(330).toInstant(ZoneOffset.UTC).toEpochMilli()

    private fun leg(from: String, to: String, dep: Int, start: Int, end: String, near: List<TrainRef> = emptyList()): WatchLeg {
        val t = table.trips.first { it.goes(from, to) && it.stop(from)!!.time == dep }
        return WatchLeg(t.id, t.line, from, to, dep, t.stop(to)!!.let { it.arrival ?: it.time }, start, start == dep, end, near)
    }

    val near = listOf(TrainRef("H1", "harbour", 340), TrainRef("H2", "harbour", 352), TrainRef("H3", "harbour", 372), TrainRef("H4", "harbour", 500))
    val sample = listOf(TrainRef("T1", "trans"), TrainRef("T2", "trans"), TrainRef("T3", "trans"))
    val first = leg("KLMG", "PNVL", 443, 362, "PNVL", near)
    val main = leg("PNVL", "DIGH", 463, 463, "TNA")
    val home1 = leg("DIGH", "TNA", 1099, 1060, "TNA")
    val home2 = leg("TNA", "KLMG", 1114, 1114, "PNVL")

    val morning = WatchDay(
        null, true, "office", listOf(first, main), NextTrain(452, "PNVL"), sample, leaveAt = 430, windowFrom = 425, windowUntil = 570,
    )

    fun evening(date: LocalDate, tap: Int = 1081) =
        WatchDay(date, true, "home", listOf(home1, home2), null, sample, null, windowFrom = tap, windowUntil = tap + 150)

    val week = WatchWeek(emptyList(), morning)

    fun engine(
        week: WatchWeek = this.week, today: TodayOverride? = null, marks: Map<LocalDate, DayMark> = emptyMap(), tt: Timetable? = table,
        health: Health = Health(), reminder: Reminder? = null, locate: Boolean = false,
    ) = WatchEngine(week, marks, today, tt, reminder, health, locate)

    fun WatchEngine.plan(now: LocalDateTime, s: AlertState = AlertState(now.toLocalDate()), synced: LocalDateTime? = null, widget: Boolean = false) =
        alarms(now, ms(now), s, synced, widget)

    fun live(vararg delays: Pair<String, Int?>, now: LocalDateTime): Map<String, LiveReport> =
        delays.associate { (id, d) -> id to if (d == null) LiveReport(null, 0, "no-report") else LiveReport(d, ms(now), "ok") }

    /** One round with these answers, whatever was asked. */
    fun WatchEngine.round(now: LocalDateTime, s: AlertState, vararg delays: Pair<WatchLeg, Int?>, line: LineInfo? = null): WatchEngine.Outcome {
        val answers = Answers(live(*delays.map { it.first.tripId to it.second }.toTypedArray(), now = now), line)
        return hear(now, ms(now), s, Ask(line != null, emptyList(), emptyList(), null), answers)
    }

    fun words(o: WatchEngine.Outcome) = o.alerts.map { it.title + " / " + it.text }
}
