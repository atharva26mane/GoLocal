package com.badshah.golocal.logic

import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.OffsetDateTime
import java.time.format.DateTimeParseException

const val HOME_STATION = "KLMG"

data class WatchLeg(val tripId: String, val line: String, val from: String, val to: String, val dep: Int, val arr: Int)

/** The trains to look after while the app is closed. The web part writes it (WatchPlan in types.ts). */
data class WatchPlan(
    val dir: String,
    val date: LocalDate?,
    val legs: List<WatchLeg>,
    val changeMin: Int,
    val lateAlertMin: Int,
    val leaveLeadMin: Int,
    val alerts: Boolean,
    val vibrate: Boolean,
) {
    companion object {
        fun parse(json: String?): WatchPlan? {
            val o = Json.obj(json) ?: return null
            // A date that cannot be read must not turn an evening trip into the every-day plan.
            val dateText = o["date"]
            val date = parseDate(dateText as? String)
            if (dateText != null && date == null) return null
            val legs = o.list("legs")?.map { item ->
                val l = Json.asMap(item) ?: return null
                WatchLeg(
                    Trip.idText(l["tripId"]) ?: return null, l.text("line") ?: return null,
                    l.text("from") ?: return null, l.text("to") ?: return null,
                    l.whole("dep") ?: return null, l.whole("arr") ?: return null,
                )
            } ?: return null
            if (legs.size > 4) return null
            return WatchPlan(
                o.text("dir") ?: return null, date, legs,
                (o.whole("changeMin") ?: 5).coerceIn(0, 60),
                (o.whole("lateAlertMin") ?: 5).coerceIn(1, 60),
                (o.whole("leaveLeadMin") ?: 13).coerceIn(0, 180),
                o.flag("alerts") != false, o.flag("vibrate") != false,
            )
        }
    }
}

/** The next leave-home alert with all its words, so that it can ring without the app's files. [until]: the train leaves. */
data class NextLeave(val at: LocalDateTime, val until: LocalDateTime, val alert: Alert, val vibrate: Boolean)

data class Alert(val kind: Kind, val title: String, val text: String, /** main or choose */ val screen: String, val slot: Int) {
    enum class Kind { LEAVE, LATE, UPDATE }
}

/** One train of the plan on one date, with the times of the stored timetable. */
data class LegToday(
    val tripId: String,
    val line: String,
    val from: String,
    val to: String,
    val dep: Int,
    val arr: Int,
    val platform: Int?,
    val runs: Boolean,
)

/** One answer of the live address. [delay] is null when there is nothing to use. Same rules as parseLive in live.ts. */
data class LiveReport(val delay: Int?, val updatedAt: Long, val reason: String) {
    companion object {
        const val MAX_AGE_MS = 5 * 60_000L

        /** A clock that is a little wrong makes a report look as if it came from the future. */
        private const val MAX_AHEAD_MS = MAX_AGE_MS + 60_000L

        /** More than this is a broken report, not a late train. */
        private const val MAX_DELAY = 300
        private val NOTHING_TO_TELL = Regex("no real-?time report|live update is unavailable", RegexOption.IGNORE_CASE)

        fun parse(tripId: String, status: Int, body: String, nowMs: Long): LiveReport {
            if (status == 0) return none("offline")
            if (status == 401 || status == 403) return none("blocked")
            if (status == 429) return none("error")
            val o = Json.obj(body)
            // The site answers "nothing to tell" with a message and sometimes an error status. That is not a refusal,
            // and it must not silence the alerts for hours.
            if (NOTHING_TO_TELL.containsMatchIn(o?.text("message").orEmpty())) return none("no-report")
            if (status == 400) return none("blocked")
            val trains = o?.list("trains")
            if (o == null || status !in 200..299 || trains == null) return none("error")
            val train = trains.mapNotNull { Json.asMap(it) }.firstOrNull { Trip.idText(it["id"]) == tripId } ?: return none("no-report")
            val updated = millis(o.text("updatedAt")) ?: return none("stale")
            if (nowMs - updated > MAX_AGE_MS || updated - nowMs > MAX_AHEAD_MS) return none("stale")
            val delay = minutes(train["delayMinutes"]) ?: return none("no-report")
            return LiveReport(delay.coerceAtLeast(0), updated, "ok")
        }

        private fun minutes(value: Any?): Int? {
            val number = (value as? Number)?.toDouble() ?: (value as? String)?.trim()?.toDoubleOrNull()
            return number?.takeIf { it <= MAX_DELAY && it > -1e6 }?.let { Math.round(it).toInt() }
        }

        private fun none(reason: String) = LiveReport(null, 0L, reason)

        private fun millis(text: String?): Long? = try {
            if (text == null) null else OffsetDateTime.parse(text).toInstant().toEpochMilli()
        } catch (e: DateTimeParseException) {
            null
        }
    }
}

/** What was already said today, so nothing is said twice. */
data class AlertState(
    val date: LocalDate,
    val leaveDone: Boolean = false,
    /** Train -> minutes late in the last alert about it. */
    val told: Map<String, Int> = emptyMap(),
    /** Trains whose last alert said that the change is lost. */
    val toldMissed: Set<String> = emptySet(),
    val seen: Map<String, Seen> = emptyMap(),
    /** The site said no (400, 401, 403): leave it alone until this moment. */
    val quietUntil: Long = 0L,
) {
    data class Seen(val delay: Int, val at: Long)

    fun on(day: LocalDate): AlertState = if (day == date) this else AlertState(day, quietUntil = quietUntil)

    fun toJson(): String = Json.write(
        linkedMapOf(
            "date" to date.toString(),
            "leaveDone" to leaveDone,
            "told" to told,
            "toldMissed" to toldMissed.toList(),
            "seen" to seen.mapValues { linkedMapOf("delay" to it.value.delay, "at" to it.value.at) },
            "quietUntil" to quietUntil,
        ),
    )

    companion object {
        fun parse(json: String?, today: LocalDate): AlertState {
            val o = Json.obj(json) ?: return AlertState(today)
            val date = parseDate(o.text("date")) ?: return AlertState(today)
            val told = HashMap<String, Int>()
            o.map("told")?.forEach { (k, v) -> wholeNumber(v)?.let { told[k] = it } }
            val seen = HashMap<String, Seen>()
            o.map("seen")?.forEach { (k, v) ->
                val s = Json.asMap(v)
                val delay = s?.whole("delay")
                if (delay != null) seen[k] = Seen(delay, s.long("at") ?: 0L)
            }
            return AlertState(
                date, o.flag("leaveDone") == true, told,
                o.list("toldMissed")?.filterIsInstance<String>()?.toSet() ?: emptySet(), seen, o.long("quietUntil") ?: 0L,
            ).on(today)
        }
    }
}

/**
 * Decides when the phone must wake up and what it must say. No clock, no network and no Android inside.
 *
 * [trip] is the plan of one date (an evening trip, or a morning he changed). It wins on its date; on every other day
 * the usual [morning] counts again.
 */
class WatchEngine(
    private val morning: WatchPlan?,
    private val trip: WatchPlan?,
    private val override: TodayOverride?,
    private val timetable: Timetable?,
) {
    class Outcome(val state: AlertState, val alerts: List<Alert>)

    /** Null when there is nothing to do on that date: schedule off, alerts off, or no trains (he is still choosing). */
    fun planFor(date: LocalDate): WatchPlan? {
        if (!isScheduleOn(date, override)) return null
        val plan = if (trip != null && trip.date == date) trip else morning
        return plan?.takeIf { it.alerts && it.legs.isNotEmpty() }
    }

    fun legsFor(plan: WatchPlan, date: LocalDate): List<LegToday> = plan.legs.map { leg ->
        val day = weekday(date)
        val found = timetable?.find(leg.tripId, leg.line, leg.from, leg.to, leg.dep, day)
        val from = found?.stop(leg.from)
        val to = found?.stops?.lastOrNull { it.code == leg.to }
        LegToday(
            found?.id ?: leg.tripId, found?.line ?: leg.line, leg.from, leg.to,
            from?.time ?: leg.dep, to?.let { it.arrival ?: it.time } ?: leg.arr, from?.platform,
            if (found == null) timetable == null else day in found.days && !found.isHidden(day),
        )
    }

    // ---- leave home ----

    private fun leaveMinute(plan: WatchPlan, legs: List<LegToday>): Int? =
        if (plan.dir == "office" && legs.first().from == HOME_STATION) legs.first().dep - plan.leaveLeadMin else null

    /** The next moment for the leave-home alert. [now] itself when it was due only minutes ago and did not ring. */
    fun nextLeave(now: LocalDateTime, state: AlertState): LocalDateTime? {
        for (date in days(now)) {
            val plan = planFor(date) ?: continue
            if (state.on(date).leaveDone) continue
            val legs = legsFor(plan, date)
            val at = atMinute(date, leaveMinute(plan, legs) ?: continue)
            if (at > now) return at
            // Only when leave() will really speak then, or the alarm would ring again and again.
            if (Duration.between(at, now) <= LEAVE_GRACE && now < atMinute(date, legs.first().dep)) return now
        }
        return null
    }

    fun nextLeaveAlert(now: LocalDateTime, state: AlertState): NextLeave? {
        val at = nextLeave(now, state) ?: return null
        val date = at.toLocalDate()
        val plan = planFor(date) ?: return null
        val legs = legsFor(plan, date)
        return NextLeave(at, atMinute(date, legs.first().dep), leaveAlert(legs), plan.vibrate)
    }

    /** Never send him off to a change that leads nowhere: any train of the plan that does not run is named. */
    private fun leaveAlert(legs: List<LegToday>): Alert = leaveAlert(legs.firstOrNull { !it.runs } ?: legs.first())

    /** Called when the alarm rings, and after a restart of the phone. Silent when it is not the time. */
    fun leave(now: LocalDateTime, before: AlertState): Outcome {
        val date = now.toLocalDate()
        val state = before.on(date)
        val plan = planFor(date) ?: return Outcome(state, emptyList())
        val legs = legsFor(plan, date)
        val minute = leaveMinute(plan, legs)
        if (minute == null || state.leaveDone) return Outcome(state, emptyList())
        val first = legs.first()
        if (now.plusSeconds(30) < atMinute(date, minute) || now >= atMinute(date, first.dep)) return Outcome(state, emptyList())
        return Outcome(state.copy(leaveDone = true), listOf(leaveAlert(legs)))
    }

    // ---- late trains ----

    /** Every [CHECK_EVERY] minutes from [CHECK_FROM] minutes before the first train until the last one has left. */
    fun nextCheck(now: LocalDateTime, state: AlertState, nowMs: Long): LocalDateTime? {
        val quiet = state.quietUntil - nowMs
        val from = if (quiet > 0) now.plus(Duration.ofMillis(quiet)) else now
        for (date in days(from)) {
            val plan = planFor(date) ?: continue
            val legs = legsFor(plan, date).filter { it.runs }
            val start = atMinute(date, (legs.minOfOrNull { it.dep } ?: continue) - CHECK_FROM)
            if (from < start) return start
            val rounds = Duration.between(start, from).seconds / (CHECK_EVERY * 60L) + 1
            val at = start.plusMinutes(rounds * CHECK_EVERY)
            val today = state.on(date)
            if (legs.any { at < leaves(it, date, today) }) return at
        }
        return null
    }

    /** The trains to ask about now: those of the plan that have not left yet. */
    fun targets(now: LocalDateTime, before: AlertState): List<LegToday> {
        val date = now.toLocalDate()
        val plan = planFor(date) ?: return emptyList()
        val legs = legsFor(plan, date).filter { it.runs }
        val first = legs.minOfOrNull { it.dep } ?: return emptyList()
        if (now.plusSeconds(30) < atMinute(date, first - CHECK_FROM)) return emptyList()
        val state = before.on(date)
        return legs.filter { now < leaves(it, date, state) }.distinctBy { it.tripId }.take(MAX_LIVE)
    }

    fun late(now: LocalDateTime, nowMs: Long, before: AlertState, live: Map<String, LiveReport>): Outcome {
        val date = now.toLocalDate()
        var state = before.on(date)
        if (live.values.any { it.reason == "blocked" }) state = state.copy(quietUntil = nowMs + QUIET_MS)
        val plan = planFor(date) ?: return Outcome(state, emptyList())
        val legs = legsFor(plan, date)
        val asked = targets(now, state).map { it.tripId }.toSet()

        val seen = HashMap(state.seen)
        for ((id, report) in live) if (report.delay != null) seen[id] = AlertState.Seen(report.delay, report.updatedAt)
        state = state.copy(seen = seen)

        val alerts = ArrayList<Alert>()
        val told = HashMap(state.told)
        val missed = HashSet(state.toldMissed)
        legs.forEachIndexed { i, leg ->
            val delay = live[leg.tripId]?.delay
            if (!leg.runs || leg.tripId !in asked || delay == null || delay < plan.lateAlertMin) return@forEachIndexed
            val next = legs.getOrNull(i + 1)?.takeIf { it.runs }
            val nextDelay = next?.let { n -> seen[n.tripId]?.takeIf { Math.abs(nowMs - it.at) <= LiveReport.MAX_AGE_MS }?.delay } ?: 0
            val lost = next != null && leg.arr + delay + plan.changeMin > next.dep + nextDelay
            val last = told[leg.tripId]
            // Also speak when the change is lost now but the last alert still said "you catch it".
            if (last != null && delay < last + GROWS_BY && !(lost && leg.tripId !in missed)) return@forEachIndexed
            told[leg.tripId] = delay
            if (lost) missed.add(leg.tripId) else missed.remove(leg.tripId)
            alerts.add(lateAlert(i, leg, delay, next, lost))
        }
        return Outcome(state.copy(told = told, toldMissed = missed), alerts)
    }

    private fun leaves(leg: LegToday, date: LocalDate, state: AlertState): LocalDateTime =
        atMinute(date, leg.dep + (state.seen[leg.tripId]?.delay ?: 0).coerceAtMost(MAX_WAIT))

    private fun days(now: LocalDateTime): List<LocalDate> = (0L..8L).map { now.toLocalDate().plusDays(it) }

    companion object {
        const val CHECK_FROM = 18
        const val CHECK_EVERY = 3L
        const val GROWS_BY = 3
        const val MAX_LIVE = 4
        private const val MAX_WAIT = 90
        private const val QUIET_MS = 4 * 60 * 60_000L
        private val LEAVE_GRACE: Duration = Duration.ofMinutes(3)

        fun leaveAlert(first: LegToday): Alert {
            val text = if (first.runs) {
                val platform = if (first.platform != null) ", platform ${first.platform}" else ""
                "Catch the ${fmt(first.dep)} to ${stationName(first.to)}$platform."
            } else {
                "Your ${fmt(first.dep)} does not run today. Open GoLocal to see today's plan."
            }
            return Alert(Alert.Kind.LEAVE, "Leave home now", text, "main", 0)
        }

        fun lateAlert(slot: Int, leg: LegToday, delay: Int, next: LegToday?, lost: Boolean): Alert {
            val text = when {
                next == null -> "You reach ${stationName(leg.to)} at ${fmt(leg.arr + delay)}."
                lost -> "You would miss the ${fmt(next.dep)}. Tap to choose another way."
                else -> "You still catch the ${fmt(next.dep)} at ${stationName(leg.to)}."
            }
            return Alert(Alert.Kind.LATE, "Your ${fmt(leg.dep)} is $delay min late", text, if (lost) "choose" else "main", slot)
        }
    }
}
