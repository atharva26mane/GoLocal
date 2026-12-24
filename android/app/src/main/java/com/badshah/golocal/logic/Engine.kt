package com.badshah.golocal.logic

import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime

const val HOME_STATION = "KLMG"

/** The next leave-home alert with all its words, so that it can ring without the app's files. [until]: the train leaves. */
data class NextLeave(val at: LocalDateTime, val until: LocalDateTime, val alert: Alert, val voice: Voice)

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
class DayPlan(
    val date: LocalDate, val day: WatchDay, val legs: List<LegToday>, val from: Int, val until: Int, val leaveAt: Int?,
    /** The change on the way did not work out, so this is the train that he wanted to leave, to its end. */
    val stays: Boolean = false,
) {
    val key: String = day.dir + ":" + legs.joinToString("+") { it.tripId }
}

/** Everything one wake-up asks the outside world, all at the same time. [place]: the leg for a look at the place. */
class Ask(val line: Boolean, val trains: List<TrainRef>, val sample: List<TrainRef>, val place: Int?) {
    val requests: Int get() = trains.size + if (line) 1 else 0
    val isNothing: Boolean get() = requests == 0 && place == null
}

/** [line]: null when the news could not be read. [fix]: null when there is no position. */
class Answers(val live: Map<String, LiveReport>, val line: LineInfo? = null, val fix: Fix? = null)

/** What takes the place of a pressed alert. [stays]: he needs to read it, so it does not vanish after a moment. */
data class Reply(val title: String, val text: String = "", val stays: Boolean = false)

/** When the phone must start the app. Null: that alarm is cancelled. */
data class AlarmPlan(
    /** The leave alert or the last call. */
    val leave: LocalDateTime?,
    /** The next look at the trains, the place or the lock-screen step. */
    val check: LocalDateTime?,
    /** 6:02, the timetable of the day. */
    val day: LocalDateTime?,
    val reminder: LocalDateTime?,
    /** Only for the widget: midnight, or a step that no other alarm brings. Does not wake the phone. */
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
 * or every 3 minutes shortly before a train leaves. Moments that fall together share one wake-up. In the last train
 * there are at most three more: one look at the train, "Get down", and the question how it was.
 *
 * What he said with a button counts more than the clock, but only when it is further on.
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

    fun voice(kind: Alert.Kind): Voice = week.voice(kind)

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

    /** The plan as it is now: after a change that did not work out he goes on in the train that he sits in. */
    private fun planNow(date: LocalDate, s: AlertState): DayPlan? {
        val p = planFor(date) ?: return null
        val first = p.legs.first()
        val hop = p.day.hops.firstOrNull { it.tripId == first.tripId } ?: return p
        val words = said(p, s)
        val stays = s.stayed == first.tripId || "stuck:${first.tripId}" in words
        if (hop.stayArr == null || p.legs.size < 2 || !stays || "off:${first.tripId}" in words || "on:${p.legs[1].tripId}" in words) return p
        val leg = first.copy(to = p.legs.last().to, arr = hop.stayArr + first.dep - p.day.legs.first().dep)
        return DayPlan(date, p.day.copy(hops = emptyList(), board = null, down = p.day.down?.copy(bag = p.day.bag == leg.tripId)), listOf(leg), p.from, p.until, p.leaveAt, stays = true)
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

    // ---- what he said ----

    private fun said(p: DayPlan, s: AlertState): Set<String> {
        val all = if (p.day.said == null) s.said else s.said + p.day.said
        // "Could not" at the change means here that he is still in it.
        return if (p.stays) all - "stuck:${p.legs.first().tripId}" else all
    }

    private fun outOf(leg: LegToday, words: Set<String>): Boolean = "off:${leg.tripId}" in words || "stuck:${leg.tripId}" in words

    /** The last train that he has left again. -1: none that we know of. */
    private fun lastOut(p: DayPlan, words: Set<String>): Int = p.legs.indexOfLast { outOf(it, words) }

    /** The last train that he is in or was in. -1: he did not say. */
    private fun lastOn(p: DayPlan, words: Set<String>): Int = p.legs.indexOfLast { "on:${it.tripId}" in words || "seat:${it.tripId}" in words || outOf(it, words) }

    /** He is out of the last train, or could not get out of it. In both cases these trains are over. */
    private fun isOver(p: DayPlan, words: Set<String>): Boolean = "there" in words || lastOut(p, words) == p.legs.size - 1

    private fun hasLeft(p: DayPlan, words: Set<String>): Boolean = "left" in words || words.any { it.startsWith("at:") } || lastOn(p, words) >= 0

    // ---- looks at the live site ----

    /** Trains to ask about: not left yet, and on their way or about to start. A train that starts later has no report. */
    private fun askable(p: DayPlan, s: AlertState, t: Int): List<LegToday> =
        p.legs.drop(maxOf(0, lastOn(p, said(p, s)))).filter { it.runs && t < leaves(it, s) && (it.runStart == null || t >= it.runStart - ASK_BEFORE_START) }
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

    // ---- get down ----

    private fun wantsDown(p: DayPlan, s: AlertState): Boolean =
        week.alerts && p.day.down != null && p.legs.all { it.runs } && s.downDone != p.legs.last().tripId && s.asleep != p.key && !isOver(p, said(p, s))

    private fun downLead(p: DayPlan): Int = if (p.day.dir == WatchDay.HOME) week.downHome else week.downOffice

    /** Some minutes before he is there. On a ride that is shorter than that, just after it began. */
    private fun downAt(p: DayPlan, s: AlertState, leg: LegToday = p.legs.last()): Int {
        val arr = arrives(leg, s)
        return maxOf(arr - downLead(p), minOf(leaves(leg, s) + 1, arr - 1))
    }

    /** Still ahead of him or his train now, and nothing speaks against an alert about it. */
    private fun isAhead(p: DayPlan, s: AlertState, i: Int): Boolean {
        val words = said(p, s)
        return week.alerts && p.legs.all { it.runs } && s.asleep != p.key && !isOver(p, words) && i > lastOut(p, words) && i >= lastOn(p, words)
    }

    /** "Get down" at a change where no board has to be read. */
    private fun hopOf(p: DayPlan, s: AlertState, i: Int): Hop? {
        val leg = p.legs[i]
        if (i == p.legs.size - 1 || leg.tripId in s.hopDone || !isAhead(p, s, i)) return null
        return p.day.hops.firstOrNull { it.tripId == leg.tripId }
    }

    /** The train with his bag on the rack, when it still has to be said. */
    private fun bagLeg(p: DayPlan, s: AlertState): Int? {
        val i = p.legs.indexOfFirst { it.tripId == p.day.bag }
        return i.takeIf { it >= 0 && s.bagDone != bagKey(p.legs[it]) && "bag:${p.day.bag}" !in said(p, s) && isAhead(p, s, it) }
    }

    /** With the station: when he stays in the train after all, it is said again before the last one. */
    private fun bagKey(leg: LegToday): String = "${leg.tripId} ${leg.to}"

    /** From when to when "Take your bag" makes sense. "Get down" says it too, so it must be clearly before that. */
    private fun bagTimes(p: DayPlan, s: AlertState): IntRange? {
        val i = bagLeg(p, s) ?: return null
        val leg = p.legs[i]
        val arr = arrives(leg, s)
        val at = maxOf(arr - BAG_LEAD, leaves(leg, s) + 1)
        val calls = if (i == p.legs.size - 1) p.day.down != null else p.day.hops.any { it.tripId == leg.tripId }
        val end = if (calls) downAt(p, s, leg) else arr - 1
        return (at until end).takeIf { !it.isEmpty() }
    }

    private fun bagIsUp(p: DayPlan, s: AlertState, leg: LegToday): Boolean = p.day.bag == leg.tripId && "bag:${leg.tripId}" !in said(p, s)

    /**
     * One look at his train shortly before, so that the alert comes at the right minute. When the train turned out to be
     * much later, one more. Without internet the last known delay counts.
     */
    private fun downLookAt(p: DayPlan, s: AlertState, i: Int): Int? {
        val leg = p.legs[i]
        val wanted = if (i == p.legs.size - 1) wantsDown(p, s) else hopOf(p, s, i) != null
        val again = s.lookFor == null || s.lookFor == leg.tripId
        if (!wanted || (again && s.downLooks >= DOWN_LOOKS)) return null
        val at = arrives(leg, s) - maxOf(DOWN_LOOK, downLead(p) + 3)
        return at.takeIf { it > leaves(leg, s) && (!again || s.downLook == null || it >= s.downLook + EVERY) }
    }

    private fun downLookAts(p: DayPlan, s: AlertState): List<Int> = p.legs.indices.mapNotNull { downLookAt(p, s, it) }

    /** The train to look at now. */
    private fun downLookDue(p: DayPlan, s: AlertState, t: Int): LegToday? =
        p.legs.indices.firstOrNull { i -> downLookAt(p, s, i)?.let { t >= it && t < downAt(p, s, p.legs[i]) } == true }?.let { p.legs[it] }

    /** "Was it easy to get down?" Not when he has already told it. */
    private fun askAt(p: DayPlan, s: AlertState): Int? {
        val last = p.legs.last()
        val words = said(p, s)
        val off = !week.alerts || !p.day.ask || p.legs.any { !it.runs } || s.askDone == last.tripId || s.asleep == p.key ||
            "stuck:${last.tripId}" in words || "out:${last.tripId}" in words
        return if (off) null else arrives(last, s) + ASK_AFTER
    }

    // ---- moments of a window ----

    private class Moment(val at: Int, val loud: Boolean)

    /** The trip has steps at all. They can be on the lock screen, on the widget, or on both. */
    private fun hasSteps(p: DayPlan, s: AlertState): Boolean = s.asleep != p.key && p.legs.all { it.runs } && !isOver(p, said(p, s))

    private fun showsStep(p: DayPlan, s: AlertState): Boolean = week.lockStep && s.stepGone != p.day.dir && hasSteps(p, s)

    private fun wantsLeave(p: DayPlan, s: AlertState): Boolean = p.leaveAt != null && !s.leaveDone && !hasLeft(p, said(p, s))

    private fun lastCallAt(p: DayPlan, s: AlertState): Int? {
        val first = p.legs.first()
        val off = !week.alerts || week.lastCallMin <= 0 || p.day.next == null || !first.runs || s.answered || s.lastCallDone || hasLeft(p, said(p, s))
        return if (off || p.leaveAt == null) null else (p.leaveAt + week.lastCallMin).takeIf { it < leaves(first, s) }
    }

    /** One minute before his first train comes in: where does it go now? */
    private fun boardAt(p: DayPlan, s: AlertState): Int? {
        val first = p.legs.first()
        val off = !week.alerts || p.day.board == null || p.legs.size < 2 || p.legs.any { !it.runs } || s.boardDone == first.tripId || s.asleep == p.key ||
            said(p, s).let { lastOn(p, it) > 0 || lastOut(p, it) >= 0 }
        return if (off) null else (arrives(first, s) - 1).takeIf { it < leaves(p.legs[1], s) }
    }

    /** Departures and arrivals. The end of the last ride needs no wake-up: Android takes the notification away by itself. */
    private fun stepMoments(p: DayPlan, s: AlertState): List<Int> {
        val words = said(p, s)
        val on = lastOn(p, words)
        val out = lastOut(p, words)
        val end = p.legs.size - 1
        // What he has already said needs no wake-up any more.
        return p.legs.flatMapIndexed { i, leg ->
            listOfNotNull(
                leaves(leg, s).takeIf { i > on },
                if (i == end) downAt(p, s).takeIf { p.day.down != null } else arrives(leg, s).takeIf { i >= on && i > out },
            )
        }
    }

    private fun placeAt(p: DayPlan, s: AlertState, i: Int): Int? {
        val leg = p.legs[i]
        val off = week.location != "always" || !mayLocate || !leg.runs || leg.tripId in s.placeDone || s.asleep == p.key || lastOn(p, said(p, s)) >= i
        return if (off) null else leaves(leg, s) + PLACE_AFTER
    }

    private fun moments(p: DayPlan, s: AlertState): List<Moment> {
        val out = ArrayList<Moment>()
        if (p.leaveAt != null && wantsLeave(p, s)) out.add(Moment(p.leaveAt, week.alerts))
        lastCallAt(p, s)?.let { out.add(Moment(it, true)) }
        boardAt(p, s)?.let { out.add(Moment(it, true)) }
        val steps = if (showsStep(p, s)) stepMoments(p, s) else emptyList()
        steps.forEach { out.add(Moment(it, false)) }
        for (i in p.legs.indices) {
            val at = placeAt(p, s, i) ?: continue
            out.add(Moment(if (at + 1 in steps) at + 1 else at, false))
        }
        out.removeAll { it.at > p.until }
        // These two also after the end of the window: a very late train must not carry him past his station.
        for (i in p.legs.indices) if (hopOf(p, s, i) != null) out.add(Moment(downAt(p, s, p.legs[i]), true))
        bagTimes(p, s)?.let { out.add(Moment(it.first, true)) }
        if (wantsDown(p, s)) out.add(Moment(downAt(p, s), true))
        askAt(p, s)?.let { out.add(Moment(it, false)) }
        return out
    }

    /** The next step that no other alarm brings, and the end of the trip. Null: the widget shows only on and off today. */
    private fun widgetAt(now: LocalDateTime, state: AlertState): LocalDateTime? {
        val date = now.toLocalDate()
        val s = state.on(date)
        val p = planNow(date, s) ?: return null
        if (!hasSteps(p, s)) return null
        val t = minutesOf(date, now)
        val others = moments(p, s).map { it.at }.toSet()
        val start = p.leaveAt ?: p.from
        val times = stepMoments(p, s) + listOf(start, arrives(p.legs.last(), s) + 1) + listOfNotNull(walkUntil(p, s)?.takeIf { it > start })
        return times.filter { it > t && it !in others }.minOrNull()?.let { atMinute(date, it) }
    }

    /** Works out all alarms. Days that are off have none. */
    fun alarms(now: LocalDateTime, nowMs: Long, state: AlertState, lastSync: LocalDateTime?, hasWidget: Boolean): AlarmPlan {
        var leave: LocalDateTime? = null
        var check: LocalDateTime? = null
        val quiet = state.quietUntil - nowMs
        for (i in 0L..SyncDue.LOOK_AHEAD) {
            if (leave != null && check != null) break
            val date = now.toLocalDate().plusDays(i)
            val s = state.on(date)
            val p = planNow(date, s) ?: continue
            val passed = if (i == 0L) minutesOf(date, now) else -1
            val rested = if (quiet > 0) minutesOf(date, now.plus(Duration.ofMillis(quiet))) else passed
            val coming = moments(p, s).filter { it.at > passed }
            val rest = maxOf(passed, rested)
            val loud = coming.filter { it.loud }.minOfOrNull { it.at }
            if (leave == null) leave = if (i == 0L && missedLeave(p, s, now)) now else loud?.let { atMinute(date, it) }
            if (check == null) {
                // A look within a minute of another moment shares its wake-up.
                val look = listOfNotNull(nextCheck(p, s, rest), downLookAts(p, s).filter { it > rest }.minOrNull()).minOrNull()
                    ?.takeIf { t -> coming.none { it.at == t || it.at == t + 1 } }
                val other = coming.filter { !it.loud && it.at != loud }.minOfOrNull { it.at }
                check = listOfNotNull(look, other).minOrNull()?.let { atMinute(date, it) }
            }
        }
        val widget = if (hasWidget) listOfNotNull(widgetAt(now, state), SyncDue.nextMidnight(now)).min() else null
        return AlarmPlan(leave, check, SyncDue.nextMorning(now, lastSync) { isOn(it) }, reminderAt(now), widget)
    }

    // ---- leave home ----

    /** It was due only minutes ago and did not ring. */
    private fun missedLeave(p: DayPlan, s: AlertState, now: LocalDateTime): Boolean {
        if (p.leaveAt == null || !wantsLeave(p, s) || !week.alerts) return false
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
            if (wantsLeave(p, s) && (at > now || missedLeave(p, s, now))) {
                val alert = leaveAlert(p, s).first
                return NextLeave(if (at > now) at else now, atMinute(date, p.legs.first().dep), alert, voice(alert.kind))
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

    /**
     * "Leave home now", the last call, "Read the board", "Get down" and the question after it. Called at every wake-up and
     * after a restart. Silent when it is not the time.
     */
    fun speak(now: LocalDateTime, before: AlertState): Outcome {
        val date = now.toLocalDate()
        val s = before.on(date)
        val silence = Outcome(s, emptyList())
        val p = planNow(date, s) ?: return silence
        val soon = now.plusSeconds(30)
        val first = p.legs.first()
        val board = boardAt(p, s)
        if (board != null && soon >= atMinute(date, board) && now < atMinute(date, leaves(p.legs[1], s))) {
            // He is in the train, so the leave alerts are over.
            return Outcome(s.copy(boardDone = first.tripId, leaveDone = true, lastCallDone = true), listOf(boardAlert(first, p.legs[1], p.day.board.orEmpty())))
        }
        val bag = bagTimes(p, s)
        if (bag != null && soon >= atMinute(date, bag.first) && now < atMinute(date, bag.last + 1)) {
            val leg = p.legs.first { it.tripId == p.day.bag }
            return Outcome(s.copy(bagDone = bagKey(leg), leaveDone = true, lastCallDone = true), listOf(bagAlert(leg, arrives(leg, s) - minutesOf(date, soon))))
        }
        for (i in p.legs.indices) {
            val hop = hopOf(p, s, i) ?: continue
            val leg = p.legs[i]
            if (soon < atMinute(date, downAt(p, s, leg)) || now >= atMinute(date, arrives(leg, s) + DOWN_GRACE)) continue
            val next = p.legs[i + 1]
            val lost = arrives(leg, s) + (p.day.gap ?: 1) > leaves(next, s)
            val done = s.copy(hopDone = s.hopDone + leg.tripId, leaveDone = true, lastCallDone = true)
            if (lost && hop.stay != null) return Outcome(done.copy(stayed = leg.tripId), listOf(stayAlert(leg, next, hop.stay)))
            return Outcome(done, listOf(hopAlert(leg, next, arrives(leg, s) - minutesOf(date, soon), late(next, s), lost, hop.stay != null, bagIsUp(p, s, leg))))
        }
        val last = p.legs.last()
        val arrives = arrives(last, s)
        if (wantsDown(p, s) && soon >= atMinute(date, downAt(p, s)) && now < atMinute(date, arrives + DOWN_GRACE)) {
            val alert = downAlert(last, (p.day.down ?: Down(last.to)).let { it.copy(bag = it.bag && "bag:${last.tripId}" !in said(p, s)) }, arrives - minutesOf(date, soon))
            return Outcome(s.copy(downDone = last.tripId, leaveDone = true, lastCallDone = true), listOf(alert))
        }
        val askAt = askAt(p, s)
        if (askAt != null && soon >= atMinute(date, askAt) && now < atMinute(date, askAt + ASK_GRACE)) {
            return Outcome(s.copy(askDone = last.tripId, leaveDone = true, lastCallDone = true), listOf(askAlert(last)))
        }
        val leaveAt = p.leaveAt
        if (!week.alerts || leaveAt == null) return silence
        if (!s.leaveDone) {
            if (hasLeft(p, said(p, s))) return silence
            if (soon < atMinute(date, leaveAt) || now >= atMinute(date, first.dep)) return silence
            val (alert, since) = leaveAlert(p, s)
            return Outcome(s.copy(leaveDone = true, healthSaid = since ?: s.healthSaid), listOf(alert))
        }
        val call = lastCallAt(p, s)
        val next = p.day.next
        if (call == null || next == null || soon < atMinute(date, call) || now >= atMinute(date, leaves(first, s))) return silence
        val text = "Leave now, or take the ${fmt(next.dep)}."
        return Outcome(s.copy(lastCallDone = true), listOf(Alert(Alert.Kind.LEAVE, "Last call for the ${fmt(first.dep)}", text, "main", 0, first.tripId, LEAVE_BUTTONS)))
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

    /** The page got a report about a train. When it is one of his, the closed app goes on with it. */
    fun pageHeard(now: LocalDateTime, before: AlertState, tripId: String, report: LiveReport): AlertState {
        val s = before.on(now.toLocalDate())
        val mine = planFor(now.toLocalDate())?.legs?.any { it.tripId == tripId } == true
        return if (!mine || report.delay == null) s else s.copy(seen = s.seen + (tripId to AlertState.Seen(report.delay, report.updatedAt)))
    }

    // ---- his buttons ----

    /** He pressed a button outside the app. Nothing he already said is taken back. */
    fun told(now: LocalDateTime, before: AlertState, what: String, tripId: String?): AlertState {
        val s = before.on(now.toLocalDate())
        if (what == Tap.LEFT) return s.copy(said = s.said + "left", answered = true)
        val id = tripId ?: return s
        return when (what) {
            Tap.ON -> s.copy(said = s.said + "on:$id", asleep = null)
            Tap.SEAT -> s.copy(said = s.said + "seat:$id", asleep = null)
            Tap.OFF -> s.copy(said = s.said + "off:$id")
            Tap.STUCK -> s.copy(said = s.said + "stuck:$id")
            Tap.BAG -> s.copy(said = s.said + "bag:$id")
            Tap.EASY, Tap.PUSH -> s.copy(said = s.said + "out:$id")
            // Not his train: he gets out and changes, as planned.
            Tap.ELSEWHERE -> s.copy(said = s.said + "off:$id")
            // It goes on as his second train, so he is in that one already.
            Tap.SAME -> after(now, id)?.let { s.copy(said = s.said + "on:${it.tripId}", asleep = null) } ?: s
            else -> s
        }
    }

    /** The web part knows everything now and has told what counts, also when he took an answer back there. */
    fun handedOver(now: LocalDateTime, before: AlertState): AlertState = before.on(now.toLocalDate()).let { s ->
        if (s.said.isNotEmpty() && planFor(now.toLocalDate())?.day?.said != null) s.copy(said = emptySet()) else s
    }

    /** The trip of this moment is over because he stopped it: like a new day, except for what is about the site and the widget. */
    fun forgotten(now: LocalDateTime, before: AlertState): AlertState = before.on(now.toLocalDate()).let { s ->
        AlertState(s.date, seen = s.seen, quietUntil = s.quietUntil, healthSaid = s.healthSaid, widgetShown = s.widgetShown)
    }

    /**
     * The questions of alerts that the app itself has answered by now, so that a phone that rings in his hand becomes quiet
     * when he taps in the app. One word of [Tap] for each.
     */
    fun settled(now: LocalDateTime, before: AlertState): List<String> {
        val s = before.on(now.toLocalDate())
        // No plan: he is there, or he is choosing another way, or the day is off.
        val p = planNow(now.toLocalDate(), s) ?: return listOf(Tap.LEFT, Tap.SAME, Tap.OFF)
        val words = said(p, s)
        return listOfNotNull(
            Tap.LEFT.takeIf { hasLeft(p, words) },
            Tap.SAME.takeIf { p.day.board == null || lastOn(p, words) > 0 || lastOut(p, words) >= 0 },
            Tap.OFF.takeIf { p.day.down == null || isOver(p, words) },
            Tap.HOP.takeIf { p.day.hops.none { h -> p.legs.indexOfFirst { it.tripId == h.tripId }.let { it > lastOut(p, words) && it >= lastOn(p, words) } } },
            Tap.BAG.takeIf { p.day.bag == null || "bag:${p.day.bag}" in words },
        )
    }

    /** The train he changes to after that one. */
    private fun after(now: LocalDateTime, tripId: String): LegToday? = planFor(now.toLocalDate())?.legs?.let { legs ->
        val i = legs.indexOfFirst { it.tripId == tripId }
        if (i < 0) null else legs.getOrNull(i + 1)
    }

    /** What to show in the place of the alert that he has just answered. */
    fun reply(now: LocalDateTime, what: String, tripId: String?): Reply {
        val day = planFor(now.toLocalDate())?.day
        val next = tripId?.let { after(now, it) }
        return when (what) {
            Tap.OFF -> if (next == null) Reply("Saved") else Reply("Now catch the ${fmt(next.dep)}", platformHint(next, null), true)
            Tap.STUCK -> day?.hops?.firstOrNull { it.tripId == tripId && it.stay != null }?.let { Reply("Stay in this train", it.stay.orEmpty(), true) }
                ?: Reply("Could not get down", day?.hops?.firstOrNull { it.tripId == tripId }?.stuck ?: day?.down?.stuck ?: "Get down at the next station. Open GoLocal for the way back.", true)
            Tap.ELSEWHERE -> if (next == null) Reply("Get down and change", stays = true) else Reply("Get down. Catch the ${fmt(next.dep)}.", platformHint(next, day?.board), true)
            Tap.SAME -> Reply("Saved. Stay in this train.")
            else -> Reply("Saved")
        }
    }

    private fun platformHint(leg: LegToday, board: String?): String {
        val before = board?.let { WAS_ON.find(it) }?.groupValues?.get(1)
        return when {
            leg.platform != null -> "${StepNote.towards(leg)} train, platform ${leg.platform}."
            before != null -> "Last time it was on platform $before. Look at the indicator."
            else -> "Look at the indicator for the ${StepNote.towards(leg)} train."
        }
    }

    // ---- one wake-up ----

    /** What to ask now. The new state already counts it as asked. */
    fun ask(now: LocalDateTime, nowMs: Long, before: AlertState): Pair<Ask, AlertState> {
        val s = before.on(now.toLocalDate())
        val p = planNow(now.toLocalDate(), s) ?: return Ask(false, emptyList(), emptyList(), null) to s
        val t = minutesOf(p.date, now)
        val place = p.legs.indices.lastOrNull { i -> placeAt(p, s, i)?.let { t >= it && t <= minOf(it + PLACE_GRACE, p.until) } == true }
        val due = if (nowMs >= s.quietUntil) downLookDue(p, s, t) else null
        val down = listOfNotNull(due?.let { TrainRef(it.tripId, it.line) })
        val soon = if (due == null) s else s.copy(downLook = t, downLooks = if (s.lookFor == due.tripId) s.downLooks + 1 else 1, lookFor = due.tripId)
        if (nowMs < s.quietUntil || !checkDue(p, s, t)) return Ask(false, down, emptyList(), place) to soon
        val line = wantsLine(p, s, t)
        val mine = askable(p, s, t)
        // Only after a round without a report of his own train, so that one wake-up is one round.
        val near = mine.filter { it.tripId in s.silent && mayMissSign(it, s, t, nowMs) }.flatMap { nearRunning(it, t) }
        val sample = if (line) p.day.sample else emptyList()
        val trains = (mine.map { TrainRef(it.tripId, it.line) } + down + near + sample).distinctBy { it.tripId }
        return Ask(line, trains, sample, place) to soon.copy(lastCheck = t, lineTries = if (line) s.lineTries + 1 else s.lineTries)
    }

    /** What the answers mean. [places]: the looks that are already stored. */
    fun hear(now: LocalDateTime, nowMs: Long, before: AlertState, ask: Ask, answers: Answers, places: List<PlaceCheck> = emptyList()): Outcome {
        val date = now.toLocalDate()
        var s = before.on(date)
        val live = answers.live
        if (live.values.any { it.reason == "blocked" }) s = s.copy(quietUntil = nowMs + QUIET_MS)
        // Read again: he may have switched the day off or picked other trains while the network was busy.
        val p = planNow(date, s) ?: return Outcome(s, emptyList())
        val t = minutesOf(date, now)
        val out = ArrayList<Alert>()

        if (ask.line && answers.line != null) {
            val line = answers.line.withSample(ask.sample.mapNotNull { live[it.tripId] })
            s = s.copy(lineDone = true, lineWords = if (line.isSlow) line.words() else null)
            if (!s.answered && t < leaves(p.legs.first(), s)) line.alert()?.let { out.add(it) }
        }

        // Which trains have not left yet is judged by what was known before these answers.
        // A train he is in is not looked for on the platform any more, and one he has left is over.
        val on = lastOn(p, said(p, s))
        val waiting = p.legs.mapIndexed { i, leg -> i >= on && leg.runs && t < leaves(leg, s) }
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
            val lost = next != null && isLost(p, leg, delay, next, s)
            val last = told[leg.tripId]
            // Also speak when the change is lost now but the last alert still said "you catch it".
            if (last != null && delay < last + GROWS_BY && !(lost && leg.tripId !in missed)) return@forEachIndexed
            told[leg.tripId] = delay
            if (lost) missed.add(leg.tripId) else missed.remove(leg.tripId)
            out.add(lateAlert(i, leg, delay, next, lost))
        }
        return s.copy(told = told, toldMissed = missed)
    }

    /** The change does not hold. The last known delay of the next train counts until there is a newer one. */
    private fun isLost(p: DayPlan, leg: LegToday, delay: Int, next: LegToday, s: AlertState): Boolean =
        leg.arr + delay + (p.day.gap ?: week.changeMin) > next.dep + (s.seen[next.tripId]?.delay ?: 0)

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
        val leg = p.legs.getOrNull(i)?.takeIf { lastOn(p, said(p, s)) < i } ?: return s
        val own = live[leg.tripId]
        // An old report is still a sign: such a train is on its way, only its reports are slow.
        if (own == null || !own.silent || nowMs - own.updatedAt <= SEEN_MS || !mayMissSign(leg, s, t, nowMs)) return s
        if (nearRunning(leg, t).count { live[it.tripId]?.delay != null } < MIN_REPORTS) return s
        val next = p.day.next?.takeIf { i == 0 }
        val text = "Look at the indicator." + if (next != null) " Next: ${fmt(next.dep)}." else ""
        out.add(Alert(Alert.Kind.SIGN, "No sign of your ${fmt(leg.dep)}", text, "more-trains", 0, leg.tripId))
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
                val buttons = listOf(Button("Missed it", Button.MISSED, leg.tripId), Button("I'm on it", Button.ON_IT, leg.tripId))
                out.add(Alert(Alert.Kind.PLACE, "Did you miss the ${fmt(leg.dep)}?", "You still seem to be near ${stationName(near)}.", "main", 0, leg.tripId, buttons))
                s = s.copy(placeAsked = near)
            }
            val saysOn = places.any { it.date == p.date && it.answer == Places.ON && p.legs.any { l -> l.tripId == it.tripId } }
            if (i == p.legs.size - 1 && !saysOn) s = s.copy(asleep = p.key)
        }
        return Outcome(s, out, PlaceCheck(p.date, leg.tripId, leg.from, if (near != null) Places.STILL else Places.judge(fix, leg.from), t))
    }

    /** "I'm on it": the trip goes on. */
    fun onIt(state: AlertState, tripId: String): AlertState = state.copy(asleep = null, said = state.said + "on:$tripId")

    // ---- lock-screen step ----

    /** The train he is in ([riding]) or waits for. */
    private class Spot(val i: Int, val riding: Boolean)

    private fun spot(p: DayPlan, s: AlertState, t: Int): Spot? {
        val words = said(p, s)
        val on = lastOn(p, words)
        val out = lastOut(p, words)
        for ((i, leg) in p.legs.withIndex()) {
            if (i <= out || i < on) continue
            if (i > on) {
                // The next train left before this one arrived: he needs a new plan, and only he can choose it.
                if (i > 0 && i - 1 > out && t >= leaves(leg, s) && leaves(leg, s) < arrives(p.legs[i - 1], s)) return null
                if (t < leaves(leg, s)) return Spot(i, false)
            }
            if (i == p.legs.size - 1 || t < arrives(leg, s)) return Spot(i, true)
        }
        return null
    }

    /** Until here he is on his way to the station, when he has not said that he left. After that the platform counts. */
    private fun walkUntil(p: DayPlan, s: AlertState): Int? =
        if (p.leaveAt == null || hasLeft(p, said(p, s))) null else leaves(p.legs.first(), s) - week.walkHome

    /** What the lock screen shows now, or null. */
    fun step(now: LocalDateTime, nowMs: Long, state: AlertState): StepNote? {
        val p = planNow(now.toLocalDate(), state.on(now.toLocalDate())) ?: return null
        return if (showsStep(p, state.on(p.date))) note(now, nowMs, state) else null
    }

    /** The step of this moment, also when the lock screen does not show it. For the widget. */
    fun note(now: LocalDateTime, nowMs: Long, state: AlertState): StepNote? {
        val date = now.toLocalDate()
        val s = state.on(date)
        val p = planNow(date, s) ?: return null
        val t = minutesOf(date, now)
        val end = arrives(p.legs.last(), s) + 1
        val begun = t >= (p.leaveAt ?: p.from) || s.leaveDone || hasLeft(p, said(p, s))
        if (!hasSteps(p, s) || !begun || t >= end) return null
        val spot = spot(p, s, t) ?: return null
        val dir = p.day.dir
        val delays = p.legs.map { s.seen[it.tripId]?.delay?.coerceAtMost(MAX_WAIT) }
        if (!spot.riding) {
            val home = spot.i == 0 && walkUntil(p, s)?.let { t < it } == true
            return StepNote.waiting(dir, p.legs, spot.i, delays, end, home)
        }
        val leg = p.legs[spot.i]
        if (spot.i == p.legs.size - 1 && p.day.down != null && t >= downAt(p, s)) return StepNote.down(dir, p.legs, end - 1, downLead(p), end)
        val next = p.legs.getOrNull(spot.i + 1)
        val lost = next != null && isLost(p, leg, delays[spot.i] ?: 0, next, s)
        val place = end - 1 + if (dir == WatchDay.HOME) week.walkHome else week.walkOffice
        return StepNote.riding(dir, p.legs, spot.i, delays, lost, place, end, "seat:${leg.tripId}" in said(p, s))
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

    // ---- "Try it" in Settings ----

    /** One alert of each kind, with his usual trains. Its buttons are left out: a try must not become an answer. */
    fun sample(id: String, date: LocalDate): Alert {
        val legs = legsFor(week.routine, date).map { it.copy(runs = true) }
        val first = legs.firstOrNull() ?: return Alert(Alert.Kind.LEAVE, "Leave home now", "This is a test.", TRY, 0)
        val alert = when (id) {
            Sounds.BOARD -> boardAlert(first, legs.last(), week.routine.board ?: "Where does your train go now?")
            Sounds.BAG -> bagAlert(legs.last(), BAG_LEAD)
            Sounds.DOWN -> downAlert(legs.last(), week.routine.down ?: Down(legs.last().to), week.downOffice)
            Sounds.LATE -> lateAlert(0, first, 8, legs.getOrNull(1), false)
            Sounds.ASK -> askAlert(legs.last())
            else -> leaveAlert(first)
        }
        return alert.copy(text = alert.text + " This is a test.", screen = TRY, buttons = emptyList())
    }

    companion object {
        private const val TRY = "settings-alerts"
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

        /** "Remind me 5 min earlier." */
        private const val BAG_LEAD = 5
        private const val DOWN_LOOK = 8
        private const val DOWN_LOOKS = 2
        private const val DOWN_GRACE = 2
        private const val ASK_AFTER = 2
        private const val ASK_GRACE = 30
        private val LEAVE_GRACE: Duration = Duration.ofMinutes(3)
        private val LEAVE_BUTTONS = listOf(Button("I left", Tap.LEFT), Button("Not today", Button.NOT_TODAY))

        /** Written by boardText in board.ts. */
        private val WAS_ON = Regex("was on platform (\\w+)")

        fun leaveAlert(first: LegToday): Alert {
            val text = if (first.runs) {
                val platform = if (first.platform != null) ", platform ${first.platform}" else ""
                "Catch the ${fmt(first.dep)} to ${stationName(first.to)}$platform."
            } else {
                "Your ${fmt(first.dep)} does not run today. Open GoLocal to see today's plan."
            }
            return Alert(Alert.Kind.LEAVE, "Leave home now", text, "main", 0, first.tripId, LEAVE_BUTTONS)
        }

        /** [text]: what the web part knows about the board there. */
        fun boardAlert(first: LegToday, next: LegToday, text: String): Alert = Alert(
            Alert.Kind.BOARD, "${stationName(first.to)}: read the board", text, "main", 0, first.tripId,
            listOf(Button(StepNote.towards(next), Tap.SAME, first.tripId), Button("Something else", Tap.ELSEWHERE, first.tripId)),
        )

        fun downAlert(last: LegToday, down: Down, minutes: Int): Alert = Alert(
            Alert.Kind.DOWN, "Get down: ${stationName(down.station)} is next",
            (if (minutes > 0) "In $minutes min. Go to the door." else "Go to the door now.") + if (down.bag) " Take your bag from the rack." else "",
            "main", 0, last.tripId, listOf(Button("I got down", Tap.OFF, last.tripId), Button("Could not", Tap.STUCK, last.tripId)),
        )

        fun bagAlert(leg: LegToday, minutes: Int): Alert = Alert(
            Alert.Kind.BAG, "Take your bag from the rack", "${stationName(leg.to)} in ${maxOf(1, minutes)} min.", "main", 0, leg.tripId,
            listOf(Button("I have it", Tap.BAG, leg.tripId)),
        )

        /** Where he changes on the way. [stays]: this train goes to his station too. */
        fun hopAlert(leg: LegToday, next: LegToday, minutes: Int, late: Int, lost: Boolean, stays: Boolean, bag: Boolean): Alert {
            val door = if (minutes > 0) "In $minutes min. Go to the door." else "Go to the door now."
            val platform = if (next.platform != null) ", platform ${next.platform}" else ""
            val then = if (lost) " The ${fmt(next.dep)} is gone by then. Tap to choose the next one."
            else " Then the ${fmt(next.dep)} to ${StepNote.towards(next)}$platform" + (if (late > 0) ", $late min late." else ".")
            return Alert(
                Alert.Kind.HOP, "Get down: ${stationName(leg.to)} is next", (if (bag) "Take your bag from the rack. " else "") + door + then, if (lost) "choose" else "main", 0, leg.tripId,
                listOf(Button("I got down", Tap.OFF, leg.tripId), Button(if (stays) "I stay in" else "Could not", Tap.STUCK, leg.tripId)),
            )
        }

        fun stayAlert(leg: LegToday, next: LegToday, text: String): Alert =
            Alert(Alert.Kind.HOP, "Don’t change at ${stationName(leg.to)}", "You can’t catch the ${fmt(next.dep)} any more. $text", "main", 0, leg.tripId)

        fun askAlert(last: LegToday): Alert = Alert(
            Alert.Kind.ASK, "Was it easy to get down?", "${stationName(last.to)}, the ${fmt(last.dep)}. It helps the next time.", "downs", 0, last.tripId,
            listOf(Button("Easy", Tap.EASY, last.tripId), Button("Had to push", Tap.PUSH, last.tripId)),
        )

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
