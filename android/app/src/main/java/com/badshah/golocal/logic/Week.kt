package com.badshah.golocal.logic

import java.time.LocalDate

/** A train of the same line and direction close to his. They tell "no sign of your train" from "no reports at all". */
data class TrainRef(val tripId: String, val line: String, val runStart: Int? = null)

data class WatchLeg(
    val tripId: String, val line: String, val from: String, val to: String, val dep: Int, val arr: Int,
    /** The minute this train starts its run, null when not known. */
    val runStart: Int? = null,
    val startsHere: Boolean = false,
    val terminus: String? = null,
    val near: List<TrainRef> = emptyList(),
) {
    companion object {
        fun parse(value: Any?): WatchLeg? {
            val l = Json.asMap(value) ?: return null
            return WatchLeg(
                Trip.idText(l["tripId"]) ?: return null, l.text("line") ?: return null,
                l.text("from") ?: return null, l.text("to") ?: return null,
                l.whole("dep") ?: return null, l.whole("arr") ?: return null,
                l.whole("runStart"), l.flag("startsHere") == true, l.text("terminus"), trains(l["near"]),
            )
        }

        fun trains(value: Any?): List<TrainRef> = (value as? List<*>).orEmpty().mapNotNull { item ->
            val t = Json.asMap(item)
            val id = Trip.idText(t?.get("tripId"))
            val line = t?.text("line")
            if (t == null || id == null || line == null) null else TrainRef(id, line, t.whole("runStart"))
        }
    }
}

/** What to do when the first train is missed: "or take the 7:32". */
data class NextTrain(val dep: Int, val to: String)

/** Where he gets down at the end, and the words for "Could not". */
data class Down(val station: String, val bag: Boolean = false, val stuck: String? = null)

/**
 * A train he leaves for another one, where no board has to be read. [stuck]: when he can not get out. [stay]: when the next
 * train is lost and this one goes there too, at [stayArr] by the timetable.
 */
data class Hop(val tripId: String, val stuck: String? = null, val stay: String? = null, val stayArr: Int? = null)

/** One day as the web part planned it (WatchDay in types.ts). [date] null: the usual morning. */
data class WatchDay(
    val date: LocalDate?,
    val on: Boolean,
    val dir: String,
    val legs: List<WatchLeg>,
    val next: NextTrain? = null,
    /** Trains of the Thane line that run at the first look, to judge that line. */
    val sample: List<TrainRef> = emptyList(),
    val leaveAt: Int? = null,
    val windowFrom: Int,
    val windowUntil: Int,
    /** Extra sentences for the leave alert. */
    val extra: List<String> = emptyList(),
    /** The public holiday on this date. */
    val holiday: String? = null,
    /** Where his first train can go when it comes in. Null: nothing to ask there. */
    val board: String? = null,
    /** Null: no "Get down" on this day. */
    val down: Down? = null,
    val hops: List<Hop> = emptyList(),
    /** Minutes that are enough for the change of this plan. Null: as in the settings. */
    val gap: Int? = null,
    /** The train in which his bag lies on the rack. */
    val bag: String? = null,
    /** Ask once after the trip how getting down was. */
    val ask: Boolean = false,
    /** What he said in the app on this trip. Null: the web part did not tell. */
    val said: Set<String>? = null,
) {
    companion object {
        /** Null when something is wrong with it. A day with a wrong date must never become the usual morning. */
        fun parse(value: Any?): WatchDay? {
            val o = Json.asMap(value) ?: return null
            val date = parseDate(o.text("date"))
            if (o["date"] != null && date == null) return null
            val dir = o.text("dir")?.takeIf { it == OFFICE || it == HOME } ?: return null
            val legs = o.list("legs")?.map { WatchLeg.parse(it) ?: return null } ?: return null
            if (legs.size > MAX_LEGS) return null
            val first = legs.firstOrNull()?.dep ?: 0
            val from = o.whole("windowFrom") ?: (first - WatchWeek.WAKE_BEFORE)
            val next = o.map("next")
            val nextDep = next?.whole("dep")
            return WatchDay(
                date, o.flag("on") != false, dir, legs,
                if (nextDep == null) null else NextTrain(nextDep, next.text("to") ?: ""),
                WatchLeg.trains(o["sample"]).take(MAX_SAMPLE), o.whole("leaveAt"),
                from, o.whole("windowUntil")?.takeIf { it > from } ?: (from + WatchWeek.LONGEST_TRIP),
                o.list("extra").orEmpty().filterIsInstance<String>().filter { it.isNotBlank() }.take(MAX_EXTRA),
                o.text("holiday")?.takeIf { it.isNotBlank() },
                o.text("board")?.takeIf { it.isNotBlank() }?.take(MAX_BOARD),
                down(o, legs), hops(o), o.whole("gap")?.coerceIn(0, 60), Trip.idText(o["bag"]), o.flag("ask") == true, o.list("said")?.filterIsInstance<String>()?.toSet(),
            )
        }

        private fun hops(o: JsonMap): List<Hop> = o.list("hops").orEmpty().mapNotNull { item ->
            val h = Json.asMap(item)
            val id = Trip.idText(h?.get("tripId"))
            if (h == null || id == null) null else Hop(id, words(h, "stuck"), words(h, "stay"), h.whole("stayArr"))
        }

        private fun words(o: JsonMap, key: String): String? = o.text(key)?.takeIf { it.isNotBlank() }?.take(MAX_BOARD)

        /** A plan that is older than "Get down" does not know the word. His last station is known all the same. */
        private fun down(o: JsonMap, legs: List<WatchLeg>): Down? {
            if (!o.containsKey("down")) return downOf(legs)
            val d = o.map("down") ?: return null
            return Down(d.text("station") ?: return null, d.flag("bag") == true, d.text("stuck")?.takeIf { it.isNotBlank() }?.take(MAX_BOARD))
        }

        internal fun downOf(legs: List<WatchLeg>): Down? = legs.lastOrNull()?.let { Down(it.to) }

        const val OFFICE = "office"
        const val HOME = "home"
        private const val MAX_LEGS = 4
        private const val MAX_SAMPLE = 3
        private const val MAX_EXTRA = 6
        private const val MAX_BOARD = 400
    }
}

/** Everything the phone needs to know while the app is closed (WatchWeek in types.ts). The web part writes it. */
data class WatchWeek(
    val days: List<WatchDay>,
    val routine: WatchDay,
    val changeMin: Int = 5,
    val lateAlertMin: Int = 5,
    val lastCallMin: Int = 5,
    val alerts: Boolean = true,
    val vibrate: Boolean = true,
    val lockStep: Boolean = true,
    val location: String = "off",
    val walkOffice: Int = 10,
    val walkHome: Int = 5,
    /** Null: the plan is older than this choice, see [Voice]. */
    val sounds: Map<String, Sound>? = null,
    /** So many minutes before his station "Get down" calls him. */
    val downOffice: Int = DOWN_LEAD,
    val downHome: Int = DOWN_LEAD,
) {
    fun voice(kind: Alert.Kind): Voice = Sounds.voice(sounds, vibrate, kind.sound)

    companion object {
        const val WAKE_BEFORE = 18
        const val LONGEST_TRIP = 150
        const val MORNING_UNTIL = 570
        const val DOWN_LEAD = 2
        private const val LEAD = 13

        fun parse(json: String?): WatchWeek? {
            val o = Json.obj(json) ?: return null
            if (o.whole("v") != 2) return null
            val routine = WatchDay.parse(o["routine"]) ?: return null
            // One day that cannot be read does not spoil the others.
            val days = o.list("days").orEmpty().mapNotNull { WatchDay.parse(it) }.filter { it.date != null }
            val walk = o.map("walkEndMin")
            val lead = o.map("downLead")
            return WatchWeek(
                days, routine.copy(date = null),
                (o.whole("changeMin") ?: 5).coerceIn(0, 60), (o.whole("lateAlertMin") ?: 5).coerceIn(1, 60),
                (o.whole("lastCallMin") ?: 5).coerceIn(0, 60), o.flag("alerts") != false, o.flag("vibrate") != false,
                o.flag("lockStep") != false, o.text("location") ?: "off",
                (walk?.whole("office") ?: 10).coerceIn(0, 180), (walk?.whole("home") ?: 5).coerceIn(0, 180),
                Sounds.parse(o["sounds"]), (lead?.whole("office") ?: DOWN_LEAD).coerceIn(1, 15), (lead?.whole("home") ?: DOWN_LEAD).coerceIn(1, 15),
            )
        }

        /** The files of version 1: the usual morning, and perhaps the trip of one date. */
        fun fromV1(morning: String?, trip: String?): WatchWeek? {
            val usual = Json.obj(morning)
            val routine = usual?.let { v1Day(it, false) } ?: return null
            val today = Json.obj(trip)?.let { v1Day(it, true) }?.takeIf { it.date != null }
            return WatchWeek(
                listOfNotNull(today), routine,
                (usual.whole("changeMin") ?: 5).coerceIn(0, 60), (usual.whole("lateAlertMin") ?: 5).coerceIn(1, 60),
                alerts = usual.flag("alerts") != false, vibrate = usual.flag("vibrate") != false,
            )
        }

        private fun v1Day(o: JsonMap, dated: Boolean): WatchDay? {
            val dir = o.text("dir")?.takeIf { it == WatchDay.OFFICE || it == WatchDay.HOME } ?: return null
            val date = parseDate(o.text("date"))
            if ((date != null) != dated) return null
            val legs = o.list("legs")?.map { WatchLeg.parse(it) ?: return null } ?: return null
            if (!dated && legs.isEmpty()) return null
            val first = legs.firstOrNull() ?: return WatchDay(date, true, dir, legs, windowFrom = 0, windowUntil = LONGEST_TRIP)
            val from = first.dep - WAKE_BEFORE
            val office = dir == WatchDay.OFFICE
            val lead = (o.whole("leaveLeadMin") ?: LEAD).coerceIn(0, 180)
            return WatchDay(
                date, true, dir, legs, leaveAt = if (office && first.from == HOME_STATION) first.dep - lead else null,
                windowFrom = from, windowUntil = if (office) maxOf(MORNING_UNTIL, from) else from + LONGEST_TRIP,
                down = WatchDay.downOf(legs),
            )
        }

        /** The 7:23 and the 7:43. Used until the web part has run for the first time. */
        fun default(table: Timetable?): WatchWeek {
            fun leg(id: String, line: String, from: String, to: String, dep: Int, arr: Int): WatchLeg {
                val trip = table?.find(id, line, from, to, dep)
                val end = trip?.stops?.lastOrNull { it.code == to }
                return WatchLeg(trip?.id ?: id, line, from, to, trip?.stop(from)?.time ?: dep, end?.let { it.arrival ?: it.time } ?: arr)
            }
            val legs = listOf(leg("98029", "harbour", HOME_STATION, "PNVL", 443, 448), leg("99018", "trans", "PNVL", "DIGH", 463, 511))
            val first = legs.first().dep
            return WatchWeek(
                emptyList(),
                WatchDay(null, true, WatchDay.OFFICE, legs, leaveAt = first - LEAD, windowFrom = first - WAKE_BEFORE, windowUntil = MORNING_UNTIL, down = WatchDay.downOf(legs)),
            )
        }
    }
}

/** "Remind me at 6:01" for one row of the list on the Leaving office screen. Only for its date. */
data class Reminder(val date: LocalDate, val at: Int, val leaveBy: Int, val seatDep: Int, val home: Int) {
    val alert: Alert
        get() = Alert(Alert.Kind.REMINDER, "Leave office by ${fmt(leaveBy)}", "For the ${fmt(seatDep)} seat train. Home ${fmt(home)}.", "main", 0)

    companion object {
        const val KEY = "remind"

        fun parse(json: String?): Reminder? {
            val o = Json.obj(json) ?: return null
            return Reminder(
                parseDate(o.text("date")) ?: return null, o.whole("at") ?: return null, o.whole("leaveBy") ?: return null,
                o.whole("seatDep") ?: return null, o.whole("home") ?: return null,
            )
        }
    }
}

/** The plan in the store. It outlives broken texts, and also the files that version 1 left behind. */
object Watches {
    const val WEEK = "week"
    const val DAYS = "days"

    /** The name of the web part of version 1. Accepted, and stored as [WEEK]. */
    const val OLD = "watch"
    private const val OLD_MORNING = "watch_morning"
    private const val OLD_TRIP = "watch_trip"

    /** Broken text changes nothing. An empty text ends the trip of today and keeps the usual morning. */
    fun save(store: KvStore, json: String) {
        if (json.isBlank() || json == "null") {
            Json.obj(store.get(WEEK))?.let { store.set(WEEK, Json.write(it + ("days" to emptyList<Any>()))) }
            store.remove(OLD_TRIP)
            return
        }
        val new = WatchWeek.parse(json) ?: return
        val old = if (new.routine.legs.isEmpty()) usual(store) else null
        // A week without a usual morning must not make the phone silent tomorrow.
        store.set(WEEK, if (old == null) json else Json.write(Json.obj(json).orEmpty() + ("routine" to old)))
        for (key in listOf(OLD, OLD_MORNING, OLD_TRIP)) store.remove(key)
    }

    private fun usual(store: KvStore): JsonMap? =
        Json.obj(store.get(WEEK))?.map("routine")?.takeIf { WatchDay.parse(it)?.legs.orEmpty().isNotEmpty() }

    fun week(store: KvStore, table: Timetable? = Timetable.parse(store.get("timetable"))): WatchWeek =
        WatchWeek.parse(store.get(WEEK))?.let { if (it.routine.legs.isEmpty()) it.copy(routine = WatchWeek.default(table).routine) else it }
            ?: WatchWeek.fromV1(store.get(OLD_MORNING), store.get(OLD_TRIP))
            ?: WatchWeek.default(table)

    /** The web part has told how each alert should call him. */
    fun hasSounds(store: KvStore): Boolean = WatchWeek.parse(store.get(WEEK))?.sounds != null

    fun marks(store: KvStore): Map<LocalDate, DayMark> = DayMark.parseAll(store.get(DAYS))

    fun override(store: KvStore): TodayOverride? = TodayOverride.parse(store.get("today"))

    fun engine(store: KvStore, mayLocate: Boolean = false, table: Timetable? = Timetable.parse(store.get("timetable"))): WatchEngine {
        return WatchEngine(week(store, table), marks(store), override(store), table, Reminder.parse(store.get(Reminder.KEY)), Health.parse(store.get(Health.KEY)), mayLocate)
    }
}
