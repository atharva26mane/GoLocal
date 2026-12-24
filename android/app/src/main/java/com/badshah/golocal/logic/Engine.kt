package com.badshah.golocal.logic

import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime

const val HOME_STATION = "KLMG"

/** The next leave-home alert with all its words, so that it can ring without the app's files. [until]: the train leaves. */
data class NextLeave(val at: LocalDateTime, val until: LocalDateTime, val alert: Alert, val vibrate: Boolean)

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
    val runStart: Int? = null,
    val startsHere: Boolean = false,
    val terminus: String? = null,
    val near: List<TrainRef> = emptyList(),
)

/** One date with its trains. The app sleeps before [from] and after [until]. */
class DayPlan(val date: LocalDate, val day: WatchDay, val legs: List<LegToday>, val from: Int, val until: Int, val leaveAt: Int?) {
    val key: String = day.dir + ":" + legs.joinToString("+") { it.tripId }
}

/** Everything one wake-up asks the outside world, all at the same time. [place]: the leg for a look at the place. */
class Ask(val line: Boolean, val trains: List<TrainRef>, val sample: List<TrainRef>, val place: Int?) {
    val requests: Int get() = trains.size + if (line) 1 else 0
    val isNothing: Boolean get() = requests == 0 && place == null
}

/** [line]: null when the news could not be read. [fix]: null when there is no position. */
class Answers(val live: Map<String, LiveReport>, val line: LineInfo? = null, val fix: Fix? = null)

/** When the phone must start the app. Null: that alarm is cancelled. */
data class AlarmPlan(
    /** The leave alert or the last call. */
    val leave: LocalDateTime?,
    /** The next look at the trains, the place or the lock-screen step. */
    val check: LocalDateTime?,
    /** 6:02, the timetable of the day. */
    val day: LocalDateTime?,
    val reminder: LocalDateTime?,
    /** Midnight, only for the widget. Does not wake the phone. */
    val widget: LocalDateTime?,
) {
    fun toJson(): String = Json.write(
        linkedMapOf(
            "leave" to leave?.toString(), "check" to check?.toString(), "day" to day?.toString(),
            "reminder" to reminder?.toString(), "widget" to widget?.toString(),
        ),
    )
}

/**
 * Decides when the phone must wake up, what it asks, and what it says. No clock, no network and no Android inside.
 *
 * The app sleeps except inside the window of a day that is on. A window is a list of moments: the leave alert, the last
 * call, the departures and arrivals (lock-screen step), a look at the place, and looks at the live site every 5 minutes
 * or every 3 minutes shortly before a train leaves. Moments that fall together share one wake-up.
 */
class WatchEngine(
    private val week: WatchWeek,
    private val marks: Map<LocalDate, DayMark> = emptyMap(),
    private val override: TodayOverride? = null,
    private val timetable: Timetable? = null,
    private val reminder: Reminder? = null,
    private val health: Health = Health(),
    /** Android allows a look at the place while the app is closed. */
    private val mayLocate: Boolean = false,
) {
    class Outcome(val state: AlertState, val alerts: List<Alert>, val place: PlaceCheck? = null)

    val vibrate: Boolean get() = week.vibrate
    val alerts: Boolean get() = week.alerts
    val routine: WatchDay get() = week.routine

    /** The "on" inside the week is not used: it comes from the same two files, and may be older than a tap on the widget. */
    fun isOn(date: LocalDate): Boolean = isScheduleOn(date, override, marks)

    fun holidayName(date: LocalDate): String? = week.days.firstOrNull { it.date == date }?.holiday

    /** Null when the app sleeps on that date: schedule off, nothing to say, or no trains (he is choosing, or already there). */
    fun planFor(date: LocalDate): DayPlan? {
        if (!isOn(date) || !(week.alerts || week.lockStep)) return null
        val day = week.days.firstOrNull { it.date == date } ?: week.routine
        if (day.legs.isEmpty()) return null
        val legs = legsFor(day, date)
        // A new timetable moves the window and the alert together with the train.
        val shift = legs.first().dep - day.legs.first().dep
        val leaveAt = day.leaveAt?.plus(shift)
        val from = if (leaveAt == null) day.windowFrom else minOf(day.windowFrom + shift, leaveAt)
        return DayPlan(date, day, legs, from, day.windowUntil, leaveAt)
    }

    fun legsFor(day: WatchDay, date: LocalDate): List<LegToday> = day.legs.map { leg ->
        val weekday = weekday(date)
        val holiday = day.holiday != null
        val found = timetable?.find(leg.tripId, leg.line, leg.from, leg.to, leg.dep, weekday)
        val from = found?.stop(leg.from)
        val to = found?.stops?.lastOrNull { it.code == leg.to }
        val whole = found?.takeIf { !it.partial }
        val dep = from?.time ?: leg.dep
        LegToday(
            found?.id ?: leg.tripId, found?.line ?: leg.line, leg.from, leg.to,
            dep, to?.let { it.arrival ?: it.time } ?: leg.arr, from?.platform,
            if (found == null) timetable == null else found.runsOn(weekday, holiday) && !found.isHidden(weekday, holiday),
            whole?.stops?.first()?.time ?: leg.runStart?.plus(dep - leg.dep),
            if (whole != null) whole.stops.first().code == leg.from else leg.startsHere,
            whole?.stops?.last()?.code ?: leg.terminus, leg.near,
        )
    }

    // ---- times ----

    private fun late(leg: LegToday, s: AlertState): Int = (s.seen[leg.tripId]?.delay ?: 0).coerceAtMost(MAX_WAIT)

    private fun leaves(leg: LegToday, s: AlertState): Int = leg.dep + late(leg, s)

    private fun arrives(leg: LegToday, s: AlertState): Int = leg.arr + late(leg, s)

    private fun lastLeaves(p: DayPlan, s: AlertState): Int = p.legs.filter { it.runs }.maxOfOrNull { leaves(it, s) } ?: -1

    // ---- looks at the live site ----

    /** Trains to ask about: not left yet, and on their way or about to start. A train that starts later has no report. */
    private fun askable(p: DayPlan, s: AlertState, t: Int): List<LegToday> =
        p.legs.filter { it.runs && t < leaves(it, s) && (it.runStart == null || t >= it.runStart - ASK_BEFORE_START) }
            .distinctBy { it.tripId }.take(MAX_LIVE)

    private fun every(p: DayPlan, s: AlertState, t: Int): Int =
        if (p.legs.any { it.runs && leaves(it, s) - t in 1..CLOSE }) EVERY_CLOSE else EVERY

    /** The last look of this window. Null: there was none yet. */
    private fun lastCheck(p: DayPlan, s: AlertState): Int? = s.lastCheck?.takeIf { it >= p.from }

    private fun wantsLine(p: DayPlan, s: AlertState, t: Int): Boolean =
        p.leaveAt != null && !s.lineDone && !s.answered && s.lineTries < LINE_TRIES && t < leaves(p.legs.first(), s)

    private fun worthLooking(p: DayPlan, s: AlertState, t: Int): Boolean =
        week.alerts && t >= p.from && t <= p.until && t < lastLeaves(p, s) && (askable(p, s, t).isNotEmpty() || wantsLine(p, s, t))

    /** The first minute after [passed] at which a look is due and has something to ask. */
    private fun nextCheck(p: DayPlan, s: AlertState, passed: Int): Int? {
        val last = lastCheck(p, s)
        val due = if (last == null) p.from else last + every(p, s, last)
        return (maxOf(due, passed + 1)..minOf(p.until, lastLeaves(p, s) - 1)).firstOrNull { worthLooking(p, s, it) }
    }

    /** One minute early is fine, so that a look can share the wake-up of a departure. */
    private fun checkDue(p: DayPlan, s: AlertState, t: Int): Boolean {
        val last = lastCheck(p, s)
        return worthLooking(p, s, t) && (last == null || t - last >= every(p, s, last) - 1)
    }

    // ---- moments of a window ----

    private class Moment(val at: Int, val loud: Boolean)

    private fun showsStep(p: DayPlan, s: AlertState): Boolean =
        week.lockStep && s.stepGone != p.day.dir && s.asleep != p.key && p.legs.all { it.runs }

    private fun lastCallAt(p: DayPlan, s: AlertState): Int? {
        val first = p.legs.first()
        val off = !week.alerts || week.lastCallMin <= 0 || p.day.next == null || !first.runs || s.answered || s.lastCallDone
        return if (off || p.leaveAt == null) null else (p.leaveAt + week.lastCallMin).takeIf { it < leaves(first, s) }
    }

    /** One minute before his first train comes in: where does it go now? */
    private fun boardAt(p: DayPlan, s: AlertState): Int? {
        val first = p.legs.first()
        val off = !week.alerts || p.day.board == null || p.legs.size < 2 || p.legs.any { !it.runs } || s.boardDone == first.tripId || s.asleep == p.key
        return if (off) null else (arrives(first, s) - 1).takeIf { it < leaves(p.legs[1], s) }
    }

    /** Departures and arrivals. The end of the last ride needs no wake-up: Android takes the notification away by itself. */
    private fun stepMoments(p: DayPlan, s: AlertState): List<Int> =
        if (!showsStep(p, s)) emptyList()
        else p.legs.flatMapIndexed { i, leg -> if (i < p.legs.size - 1) listOf(leaves(leg, s), arrives(leg, s)) else listOf(leaves(leg, s)) }

    private fun placeAt(p: DayPlan, s: AlertState, i: Int): Int? {
        val leg = p.legs[i]
        val off = week.location != "always" || !mayLocate || !leg.runs || leg.tripId in s.placeDone || s.asleep == p.key
        return if (off) null else leaves(leg, s) + PLACE_AFTER
    }

    private fun moments(p: DayPlan, s: AlertState): List<Moment> {
        val out = ArrayList<Moment>()
        if (p.leaveAt != null && !s.leaveDone) out.add(Moment(p.leaveAt, week.alerts))
        lastCallAt(p, s)?.let { out.add(Moment(it, true)) }
        boardAt(p, s)?.let { out.add(Moment(it, true)) }
        val steps = stepMoments(p, s)
        steps.forEach { out.add(Moment(it, false)) }
        for (i in p.legs.indices) {
            val at = placeAt(p, s, i) ?: continue
            out.add(Moment(if (at + 1 in steps) at + 1 else at, false))
        }
        return out.filter { it.at <= p.until }
    }

    /** Works out all alarms. Days that are off have none. */
    fun alarms(now: LocalDateTime, nowMs: Long, state: AlertState, lastSync: LocalDateTime?, hasWidget: Boolean): AlarmPlan {
        var leave: LocalDateTime? = null
        var check: LocalDateTime? = null
        val quiet = state.quietUntil - nowMs
        for (i in 0L..SyncDue.LOOK_AHEAD) {
            if (leave != null && check != null) break
            val date = now.toLocalDate().plusDays(i)
            val p = planFor(date) ?: continue
            val s = state.on(date)
            val passed = if (i == 0L) minutesOf(date, now) else -1
            val rested = if (quiet > 0) minutesOf(date, now.plus(Duration.ofMillis(quiet))) else passed
            val coming = moments(p, s).filter { it.at > passed }
            val loud = coming.filter { it.loud }.minOfOrNull { it.at }
            if (leave == null) leave = if (i == 0L && missedLeave(p, s, now)) now else loud?.let { atMinute(date, it) }
            if (check == null) {
                // A look within a minute of another moment shares its wake-up.
                val look = nextCheck(p, s, maxOf(passed, rested))?.takeIf { t -> coming.none { it.at == t || it.at == t + 1 } }
                val other = coming.filter { !it.loud && it.at != loud }.minOfOrNull { it.at }
                check = listOfNotNull(look, other).minOrNull()?.let { atMinute(date, it) }
            }
        }
        return AlarmPlan(
            leave, check, SyncDue.nextMorning(now, lastSync) { isOn(it) }, reminderAt(now), if (hasWidget) SyncDue.nextMidnight(now) else null,
        )
    }

    // ---- leave home ----

    /** It was due only minutes ago and did not ring. */
    private fun missedLeave(p: DayPlan, s: AlertState, now: LocalDateTime): Boolean {
        if (p.leaveAt == null || s.leaveDone || !week.alerts) return false
        val at = atMinute(p.date, p.leaveAt)
        return at <= now && Duration.between(at, now) <= LEAVE_GRACE && now < atMinute(p.date, p.legs.first().dep)
    }

    fun nextLeaveAlert(now: LocalDateTime, state: AlertState): NextLeave? {
        if (!week.alerts) return null
        for (i in 0L..SyncDue.LOOK_AHEAD) {
            val date = now.toLocalDate().plusDays(i)
            val p = planFor(date) ?: continue
            val s = state.on(date)
            val at = p.leaveAt?.let { atMinute(date, it) } ?: continue
            if (!s.leaveDone && (at > now || missedLeave(p, s, now))) {
                return NextLeave(if (at > now) at else now, atMinute(date, p.legs.first().dep), leaveAlert(p, s).first, week.vibrate)
            }
        }
        return null
    }

    /** The alert, and the day since which the live status is broken when the text says so. */
    private fun leaveAlert(p: DayPlan, s: AlertState): Pair<Alert, LocalDate?> {
        // Never send him off to a change that leads nowhere: any train of the plan that does not run is named.
        val base = leaveAlert(p.legs.firstOrNull { !it.runs } ?: p.legs.first())
        val since = health.brokenSince(p.date)
        val new = since != null && since != s.healthSaid
        // The web part may have put the same sentence into the plan. It is said once per trouble.
        val extra = p.day.extra.filter { it != Health.SENTENCE } + if (new) listOf(Health.SENTENCE) else emptyList()
        val text = (listOf(base.text) + listOfNotNull(s.lineWords?.let { "$it." }) + extra).distinct().joinToString(" ")
        return base.copy(text = text, tripId = p.legs.first().tripId) to since.takeIf { new }
    }

    /** "Leave home now" and the last call. Called at every wake-up and after a restart. Silent when it is not the time. */
    fun speak(now: LocalDateTime, before: AlertState): Outcome {
        val date = now.toLocalDate()
        val s = before.on(date)
        val silence = Outcome(s, emptyList())
        val p = planFor(date) ?: return silence
        val soon = now.plusSeconds(30)
        val first = p.legs.first()
        val board = boardAt(p, s)
        if (board != null && soon >= atMinute(date, board) && now < atMinute(date, leaves(p.legs[1], s))) {
            // He is in the train, so the leave alerts are over.
            val at = stationName(first.to)
            return Outcome(s.copy(boardDone = first.tripId, leaveDone = true, lastCallDone = true), listOf(Alert(Alert.Kind.BOARD, "$at: read the board", p.day.board.orEmpty(), "main", 0, first.tripId)))
        }
        val leaveAt = p.leaveAt
        if (!week.alerts || leaveAt == null) return silence
        if (!s.leaveDone) {
            if (soon < atMinute(date, leaveAt) || now >= atMinute(date, first.dep)) return silence
            val (alert, since) = leaveAlert(p, s)
            return Outcome(s.copy(leaveDone = true, healthSaid = since ?: s.healthSaid), listOf(alert))
        }
        val last = lastCallAt(p, s)
        val next = p.day.next
        if (last == null || next == null || soon < atMinute(date, last) || now >= atMinute(date, leaves(first, s))) return silence
        val text = "Leave now, or take the ${fmt(next.dep)}."
        return Outcome(s.copy(lastCallDone = true), listOf(Alert(Alert.Kind.LEAVE, "Last call for the ${fmt(first.dep)}", text, "main", 0, first.tripId)))
    }

    /** No trip now and none that begins within the next [QUIET_BEFORE] minutes. */
    fun isQuiet(now: LocalDateTime): Boolean {
        val soon = now.plusMinutes(QUIET_BEFORE.toLong())
        return listOf(now.toLocalDate(), soon.toLocalDate()).distinct().all { date ->
            val p = planFor(date) ?: return@all true
            minutesOf(date, soon) < p.from || minutesOf(date, now) > p.until
        }
    }

    private fun inWindow(now: LocalDateTime): Boolean = planFor(now.toLocalDate())?.let { minutesOf(it.date, now) in it.from..it.until } == true

    /** "Left home", or the app was opened during the window. */
    fun answered(now: LocalDateTime, before: AlertState): AlertState = before.on(now.toLocalDate()).let { if (inWindow(now)) it.copy(answered = true) else it }

    /** He looks at the app: the page asks the site by itself, so the next look of the phone comes a while after it is closed. */
    fun looked(now: LocalDateTime, before: AlertState): AlertState = before.on(now.toLocalDate()).let {
        if (inWindow(now)) it.copy(lastCheck = minutesOf(now.toLocalDate(), now), lineDone = true) else it
    }

    // ---- one wake-up ----

    /** What to ask now. The new state already counts it as asked. */
    fun ask(now: LocalDateTime, nowMs: Long, before: AlertState): Pair<Ask, AlertState> {
        val s = before.on(now.toLocalDate())
        val p = planFor(now.toLocalDate()) ?: return Ask(false, emptyList(), emptyList(), null) to s
        val t = minutesOf(p.date, now)
        val place = p.legs.indices.lastOrNull { i -> placeAt(p, s, i)?.let { t >= it && t <= minOf(it + PLACE_GRACE, p.until) } == true }
        if (nowMs < s.quietUntil || !checkDue(p, s, t)) return Ask(false, emptyList(), emptyList(), place) to s
        val line = wantsLine(p, s, t)
        val mine = askable(p, s, t)
        // Only after a round without a report of his own train, so that one wake-up is one round.
        val near = mine.filter { it.tripId in s.silent && mayMissSign(it, s, t, nowMs) }.flatMap { nearRunning(it, t) }
        val sample = if (line) p.day.sample else emptyList()
        val trains = (mine.map { TrainRef(it.tripId, it.line) } + near + sample).distinctBy { it.tripId }
        return Ask(line, trains, sample, place) to s.copy(lastCheck = t, lineTries = if (line) s.lineTries + 1 else s.lineTries)
    }

    /** What the answers mean. [places]: the looks that are already stored. */
    fun hear(now: LocalDateTime, nowMs: Long, before: AlertState, ask: Ask, answers: Answers, places: List<PlaceCheck> = emptyList()): Outcome {
        val date = now.toLocalDate()
        var s = before.on(date)
        val live = answers.live
        if (live.values.any { it.reason == "blocked" }) s = s.copy(quietUntil = nowMs + QUIET_MS)
        // Read again: he may have switched the day off or picked other trains while the network was busy.
        val p = planFor(date) ?: return Outcome(s, emptyList())
        val t = minutesOf(date, now)
        val out = ArrayList<Alert>()

        if (ask.line && answers.line != null) {
            val line = answers.line.withSample(ask.sample.mapNotNull { live[it.tripId] })
            s = s.copy(lineDone = true, lineWords = if (line.isSlow) line.words() else null)
            if (!s.answered && t < leaves(p.legs.first(), s)) line.alert()?.let { out.add(it) }
        }

        // Which trains have not left yet is judged by what was known before these answers.
        val waiting = p.legs.map { it.runs && t < leaves(it, s) }
        val seen = HashMap(s.seen)
        for ((id, report) in live) if (report.delay != null) seen[id] = AlertState.Seen(report.delay, report.updatedAt)
        val silent = p.legs.map { it.tripId }.filter { id -> live[id]?.silent ?: (id in s.silent) }.toSet()
        s = s.copy(seen = seen, silent = silent)
        if (week.alerts) {
            s = lateTrains(p, s, nowMs, live, waiting, out)
            s = noSign(p, s, t, nowMs, live, waiting, out)
        }
        return look(p, s, t, ask.place, answers.fix, places, out)
    }

    private fun lateTrains(p: DayPlan, s: AlertState, nowMs: Long, live: Map<String, LiveReport>, waiting: List<Boolean>, out: MutableList<Alert>): AlertState {
        val told = HashMap(s.told)
        val missed = HashSet(s.toldMissed)
        p.legs.forEachIndexed { i, leg ->
            val delay = live[leg.tripId]?.delay
            if (!waiting[i] || delay == null || delay < week.lateAlertMin) return@forEachIndexed
            val next = p.legs.getOrNull(i + 1)?.takeIf { it.runs }
            val lost = next != null && isLost(leg, delay, next, s, nowMs)
            val last = told[leg.tripId]
            // Also speak when the change is lost now but the last alert still said "you catch it".
            if (last != null && delay < last + GROWS_BY && !(lost && leg.tripId !in missed)) return@forEachIndexed
            told[leg.tripId] = delay
            if (lost) missed.add(leg.tripId) else missed.remove(leg.tripId)
            out.add(lateAlert(i, leg, delay, next, lost))
        }
        return s.copy(told = told, toldMissed = missed)
    }

    /** The change does not hold. Only a fresh report can say that the next train is late too. */
    private fun isLost(leg: LegToday, delay: Int, next: LegToday, s: AlertState, nowMs: Long): Boolean {
        val nextDelay = s.seen[next.tripId]?.takeIf { Math.abs(nowMs - it.at) <= LiveReport.MAX_AGE_MS }?.delay ?: 0
        return leg.arr + delay + week.changeMin > next.dep + nextDelay
    }

    // ---- no sign of the train ----

    private fun nearRunning(leg: LegToday, t: Int): List<TrainRef> = leg.near.filter { it.runStart != null && t - it.runStart >= STARTED }.take(MAX_NEAR)

    /** His train should be on the way for some minutes, nobody saw it lately, and it comes soon. */
    private fun mayMissSign(leg: LegToday, s: AlertState, t: Int, nowMs: Long): Boolean {
        val start = leg.runStart ?: return false
        val seenLately = s.seen[leg.tripId]?.let { nowMs - it.at <= SEEN_MS } == true
        return !seenLately && leg.tripId !in s.toldSign && !leg.startsHere && t - start >= STARTED && t >= leg.dep - SIGN_FROM &&
            nearRunning(leg, t).size >= MIN_REPORTS
    }

    private fun noSign(p: DayPlan, s: AlertState, t: Int, nowMs: Long, live: Map<String, LiveReport>, waiting: List<Boolean>, out: MutableList<Alert>): AlertState {
        val i = waiting.indexOf(true)
        val leg = p.legs.getOrNull(i) ?: return s
        val own = live[leg.tripId]
        // An old report is still a sign: such a train is on its way, only its reports are slow.
        if (own == null || !own.silent || nowMs - own.updatedAt <= SEEN_MS || !mayMissSign(leg, s, t, nowMs)) return s
        if (nearRunning(leg, t).count { live[it.tripId]?.delay != null } < MIN_REPORTS) return s
        val next = p.day.next?.takeIf { i == 0 }
        val text = "Look at the indicator." + if (next != null) " Next: ${fmt(next.dep)}." else ""
        out.add(Alert(Alert.Kind.SIGN, "No sign of your ${fmt(leg.dep)}", text, "main", 0, leg.tripId))
        return s.copy(toldSign = s.toldSign + leg.tripId)
    }

    // ---- the place ----

    private fun look(p: DayPlan, before: AlertState, t: Int, i: Int?, fix: Fix?, places: List<PlaceCheck>, out: MutableList<Alert>): Outcome {
        val leg = i?.let { p.legs.getOrNull(it) }
        if (leg == null || leg.tripId in before.placeDone) return Outcome(before, out)
        var s = before.copy(placeDone = before.placeDone + leg.tripId)
        val near = Places.stillAt(fix, p.legs.map { it.from }, i)
        if (near != null) {
            // One question per station.
            if (s.placeAsked != near) {
                out.add(Alert(Alert.Kind.PLACE, "Did you miss the ${fmt(leg.dep)}?", "You still seem to be near ${stationName(near)}.", "main", 0, leg.tripId))
                s = s.copy(placeAsked = near)
            }
            val saysOn = places.any { it.date == p.date && it.answer == Places.ON && p.legs.any { l -> l.tripId == it.tripId } }
            if (i == p.legs.size - 1 && !saysOn) s = s.copy(asleep = p.key)
        }
        return Outcome(s, out, PlaceCheck(p.date, leg.tripId, leg.from, if (near != null) Places.STILL else Places.judge(fix, leg.from), t))
    }

    /** "I'm on it": the trip goes on. */
    fun onIt(state: AlertState): AlertState = state.copy(asleep = null)

    // ---- lock-screen step ----

    /** What the lock screen shows now, or null. */
    fun step(now: LocalDateTime, nowMs: Long, state: AlertState): StepNote? {
        val date = now.toLocalDate()
        val s = state.on(date)
        val p = planFor(date) ?: return null
        val t = minutesOf(date, now)
        val end = arrives(p.legs.last(), s) + 1
        if (!showsStep(p, s) || t >= end || t > p.until || (t < (p.leaveAt ?: p.from) && !s.leaveDone)) return null
        val delays = p.legs.map { s.seen[it.tripId]?.delay?.coerceAtMost(MAX_WAIT) }
        val place = end - 1 + if (p.day.dir == WatchDay.HOME) week.walkHome else week.walkOffice
        for ((i, leg) in p.legs.withIndex()) {
            // The next train left before this one arrived: he needs a new plan, and only he can choose it.
            if (i > 0 && t >= leaves(leg, s) && leaves(leg, s) < arrives(p.legs[i - 1], s)) return null
            if (t < leaves(leg, s)) return StepNote.waiting(p.day.dir, p.legs, i, delays, end)
            val next = p.legs.getOrNull(i + 1)
            if (next == null || t < arrives(leg, s)) {
                val lost = next != null && isLost(leg, delays[i] ?: 0, next, s, nowMs)
                return StepNote.riding(p.day.dir, p.legs, i, delays, lost, place, end)
            }
        }
        return null
    }

    /**
     * What to do with the notification. [showing]: it is on the screen now. When it was put there for this trip and is
     * gone, he has swiped it away, and it stays away.
     */
    fun stepChange(now: LocalDateTime, nowMs: Long, before: AlertState, showing: Boolean): Pair<StepChange, AlertState> {
        val s = before.on(now.toLocalDate())
        val note = step(now, nowMs, s) ?: return StepChange.Remove to s.copy(stepShown = null)
        if (!showing && s.stepShown?.startsWith(note.dir + "|") == true) return StepChange.Remove to s.copy(stepGone = note.dir, stepShown = null)
        if (note.key == s.stepShown) return StepChange.Keep to s
        return StepChange.Show(note) to s.copy(stepShown = note.key)
    }

    // ---- reminder ----

    private fun reminderAt(now: LocalDateTime): LocalDateTime? {
        val at = reminder?.let { atMinute(it.date, it.at) } ?: return null
        return if (at > now) at else if (reminderDue(now) != null) now else null
    }

    /** The alert, when it is the time for it. */
    fun reminderDue(now: LocalDateTime): Alert? {
        val r = reminder ?: return null
        return if (now.plusSeconds(30) >= atMinute(r.date, r.at) && now < atMinute(r.date, r.leaveBy)) r.alert else null
    }

    companion object {
        private const val EVERY = 5
        private const val QUIET_BEFORE = 45
        private const val EVERY_CLOSE = 3
        private const val CLOSE = 10
        private const val ASK_BEFORE_START = 10
        private const val LINE_TRIES = 2
        private const val GROWS_BY = 3
        private const val MAX_LIVE = 4
        private const val MAX_WAIT = 90
        private const val QUIET_MS = 4 * 60 * 60_000L
        private const val STARTED = 6
        private const val SIGN_FROM = 15
        private const val SEEN_MS = 25 * 60_000L
        private const val MAX_NEAR = 4
        private const val MIN_REPORTS = 2
        private const val PLACE_AFTER = 4
        private const val PLACE_GRACE = 10
        private val LEAVE_GRACE: Duration = Duration.ofMinutes(3)

        fun leaveAlert(first: LegToday): Alert {
            val text = if (first.runs) {
                val platform = if (first.platform != null) ", platform ${first.platform}" else ""
                "Catch the ${fmt(first.dep)} to ${stationName(first.to)}$platform."
            } else {
                "Your ${fmt(first.dep)} does not run today. Open GoLocal to see today's plan."
            }
            return Alert(Alert.Kind.LEAVE, "Leave home now", text, "main", 0, first.tripId)
        }

        fun lateAlert(slot: Int, leg: LegToday, delay: Int, next: LegToday?, lost: Boolean): Alert {
            val text = when {
                next == null -> "You reach ${stationName(leg.to)} at ${fmt(leg.arr + delay)}."
                lost -> "You would miss the ${fmt(next.dep)}. Tap to choose another way."
                else -> "You still catch the ${fmt(next.dep)} at ${stationName(leg.to)}."
            }
            return Alert(Alert.Kind.LATE, "Your ${fmt(leg.dep)} is $delay min late", text, if (lost) "choose" else "main", slot, leg.tripId)
        }
    }
}
