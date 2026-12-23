package com.badshah.golocal.logic

import java.io.IOException
import java.io.Reader
import java.time.Instant
import java.time.format.DateTimeParseException

data class Stop(val code: String, val time: Int, val arrival: Int?, val platform: Int?, val side: String?)

data class Trip(
    val id: String,
    val line: String,
    val type: String,
    val direction: String,
    val stops: List<Stop>,
    val days: List<Int>,
    val note: String?,
    val partial: Boolean,
) {
    fun stop(code: String): Stop? = stops.firstOrNull { it.code == code }

    /** True when it calls at [from] and later at [to]. */
    fun goes(from: String, to: String): Boolean {
        val a = stops.indexOfFirst { it.code == from }
        return a >= 0 && stops.indexOfLast { it.code == to } > a
    }

    fun toMap(): JsonMap {
        val out = linkedMapOf<String, Any?>("id" to id, "line" to line, "type" to type, "direction" to direction)
        out["stops"] = stops.map { s ->
            val row = mutableListOf<Any?>(s.code, s.time, s.arrival, s.platform, s.side)
            while (row.size > 2 && row.last() == null) row.removeAt(row.size - 1)
            row
        }
        out["days"] = days
        if (note != null) out["note"] = note
        if (partial) out["partial"] = true
        return out
    }

    companion object {
        /** Null when the record is not usable: wrong shape, or times that are not 0..1800 and going up. Same rules as readTrip in timetable.ts. */
        fun of(value: Any?): Trip? {
            val o = Json.asMap(value) ?: return null
            val id = idText(o["id"]) ?: return null
            val line = o.text("line") ?: return null
            val direction = o.text("direction")?.takeIf { it == "up" || it == "down" } ?: return null
            val stops = ArrayList<Stop>()
            var last = -1
            for (row in o.list("stops") ?: return null) {
                val r = row as? List<*> ?: return null
                val code = (r.getOrNull(0) as? String)?.takeIf { it.isNotEmpty() } ?: return null
                val time = wholeNumber(r.getOrNull(1)) ?: return null
                if (time <= last || time > MAX_TIME) return null
                // An arrival that does not fit between the stations around it is dropped, the departure is what counts.
                val arrival = wholeNumber(r.getOrNull(2))?.takeIf { it <= time && it > last }
                val side = (r.getOrNull(4) as? String)?.takeIf { it == "LEFT" || it == "RIGHT" }
                stops.add(Stop(code, time, arrival, platform(r.getOrNull(3)), side))
                last = time
            }
            if (stops.size < 2) return null
            val days = o.list("days").orEmpty().mapNotNull { wholeNumber(it) }.filter { it in 0..6 }.distinct().sorted()
            if (days.isEmpty()) return null
            return Trip(
                id, line, o.text("type")?.takeIf { it.isNotEmpty() } ?: "Slow", direction, stops, days,
                o.text("note")?.trim()?.takeIf { it.isNotEmpty() }, o.flag("partial") == true,
            )
        }

        /** 3 or "3". "10A" is not a number: the web part then shows the platforms where the train can come. */
        private fun platform(value: Any?): Int? =
            wholeNumber(value) ?: (value as? String)?.takeIf { text -> text.isNotEmpty() && text.all { it in '0'..'9' } }?.toIntOrNull()

        fun idText(value: Any?): String? = when (value) {
            is String -> value.takeIf { it.isNotBlank() }
            is Long -> value.toString()
            else -> null
        }

        private const val MAX_TIME = 1800
    }
}

class BadTimetable(message: String) : IOException(message)

class Timetable(val source: String, val fetchedAt: String, val etag: String?, val trips: List<Trip>) {
    private val byId: Map<String, List<Trip>> = trips.groupBy { it.id }

    /**
     * His train: the one with the same number, else one of the same line that leaves the same station at the same
     * minute and goes to the same place. Railways hand out new numbers now and then, so a train with the old number
     * at a very different time is not his train.
     */
    fun find(id: String, line: String, from: String, to: String, dep: Int, day: Int? = null): Trip? {
        val same = byId[id].orEmpty().filter { t ->
            t.goes(from, to) && Math.abs((t.stop(from)?.time ?: NEVER) - dep) <= MAX_MOVE
        }
        if (same.isNotEmpty()) return same.firstOrNull { day == null || day in it.days } ?: same.first()
        val twins = trips.filter { it.line == line && it.goes(from, to) && it.stop(from)?.time == dep }
        return twins.firstOrNull { day == null || day in it.days } ?: twins.firstOrNull()
    }

    fun toJson(): String {
        val out = linkedMapOf<String, Any?>("v" to 1, "source" to source, "fetchedAt" to fetchedAt)
        if (etag != null) out["etag"] = etag
        out["trips"] = trips.map { it.toMap() }
        return Json.write(out)
    }

    companion object {
        private const val MAX_MOVE = 30
        private const val NEVER = 100_000

        /** The stored file (or the bundled seed). Null when it is missing or broken. */
        fun parse(json: String?): Timetable? {
            val o = Json.obj(json) ?: return null
            val trips = o.list("trips")?.mapNotNull { Trip.of(it) } ?: return null
            if (trips.isEmpty()) return null
            return Timetable(o.text("source") ?: "seed", o.text("fetchedAt") ?: "", o.text("etag"), trips)
        }

        /** True when the timetable shipped with a new app version is newer than the stored one. */
        fun isNewer(shipped: Timetable, stored: Timetable?): Boolean {
            if (stored == null) return true
            val a = instant(shipped.fetchedAt) ?: return false
            val b = instant(stored.fetchedAt) ?: return true
            return a.isAfter(b)
        }

        private fun instant(text: String): Instant? = try {
            Instant.parse(text)
        } catch (e: DateTimeParseException) {
            null
        }
    }
}

/** Cuts the all-Mumbai file down to the trains he can use, and refuses a file that looks wrong. */
object TimetableFilter {
    private val LINES = setOf("trans", "harbour")
    private val PLACES = setOf("KLMG", "PNVL", "NEU", "DIGH", "TNA")

    private class Need(val from: String, val to: String, val count: Int)

    private val NEEDS = listOf(
        Need("KLMG", "DIGH", 20), Need("DIGH", "KLMG", 20), Need("KLMG", "PNVL", 60),
        Need("KLMG", "NEU", 60), Need("DIGH", "TNA", 40),
    )

    /** Reads the list one train at a time, so the 5 MB file never sits in memory as a whole. */
    fun read(input: Reader, fetchedAt: String, etag: String?): Timetable {
        val kept = ArrayList<Trip>()
        val numbers = HashMap<String, MutableList<Trip>>()
        // The same number twice is fine only for different days.
        fun doubled(trip: Trip) = numbers[trip.id].orEmpty().any { other -> other.days.any { it in trip.days } }
        var ours = 0
        var broken = 0
        try {
            JsonIn(input).forEachItem { item ->
                val line = Json.asMap(item)?.text("line")
                if (line != null && line in LINES) {
                    ours++
                    val trip = Trip.of(item)
                    if (trip == null) {
                        broken++
                    } else if (trip.stops.count { it.code in PLACES } >= 2 && !doubled(trip)) {
                        kept.add(trip)
                        numbers.getOrPut(trip.id) { ArrayList() }.add(trip)
                    }
                }
            }
        } catch (e: JsonException) {
            throw BadTimetable(e.message ?: "Bad JSON")
        }
        // Odd records are left out. Many odd records mean that the format changed: keep the old timetable then.
        if (broken * 4 > ours) throw BadTimetable("$broken of $ours trains could not be read")
        for (need in NEEDS) {
            val count = kept.count { it.goes(need.from, need.to) }
            if (count < need.count) {
                throw BadTimetable("Only $count trains ${need.from} to ${need.to}, at least ${need.count} expected")
            }
        }
        return Timetable("web", fetchedAt, etag, kept)
    }
}

/** One of his usual trains moved ([newDep] is null when it is gone). Same shape as diffTimetable in the web part. */
data class TrainChange(val tripId: String, val from: String, val oldDep: Int, val newDep: Int?) {
    fun toMap(): JsonMap = linkedMapOf("tripId" to tripId, "from" to from, "oldDep" to oldDep, "newDep" to newDep)
}

object TimetableDiff {
    fun of(old: Timetable, new: Timetable, legs: List<WatchLeg>): List<TrainChange> = legs.distinctBy { it.tripId + it.from }.mapNotNull { leg ->
        // Not in the old one either: he was told when it went away. Without this he would hear it again every morning.
        val oldDep = old.find(leg.tripId, leg.line, leg.from, leg.to, leg.dep)?.stop(leg.from)?.time ?: return@mapNotNull null
        val newDep = new.find(leg.tripId, leg.line, leg.from, leg.to, oldDep)?.stop(leg.from)?.time
        if (newDep == oldDep) null else TrainChange(leg.tripId, leg.from, oldDep, newDep)
    }

    fun alert(changes: List<TrainChange>): Alert? {
        if (changes.isEmpty()) return null
        val moved = changes.filter { it.newDep != null }.map { "Your ${fmt(it.oldDep)} is now ${fmt(it.newDep ?: 0)}." }
        val gone = changes.filter { it.newDep == null }.map { "Your ${fmt(it.oldDep)} is not in the timetable now." }
        val end = if (gone.isEmpty()) emptyList() else listOf("Open GoLocal to see today's plan.")
        return Alert(Alert.Kind.UPDATE, "Timetable changed", (moved + gone + end).joinToString(" "), "main", 0)
    }
}
