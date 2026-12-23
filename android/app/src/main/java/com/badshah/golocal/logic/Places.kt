package com.badshah.golocal.logic

import java.time.LocalDate

/** One position. It lives only as long as the question "is he still at the station?" and is never written anywhere. */
class Fix(val lat: Double, val lng: Double, val accuracy: Double?)

/** The result of one look: at which station, and whether he had left it. No coordinates. */
data class PlaceCheck(
    val date: LocalDate,
    val tripId: String,
    val station: String,
    val result: String,
    val at: Int,
    val answer: String? = null,
) {
    fun toMap(): JsonMap {
        val out = linkedMapOf<String, Any?>("date" to date.toString(), "tripId" to tripId, "station" to station, "result" to result, "at" to at)
        if (answer != null) out["answer"] = answer
        return out
    }
}

/** Same rules as places.ts. */
object Places {
    const val KEY = "places"
    const val LEFT = "left"
    const val STILL = "still"
    const val UNKNOWN = "unknown"
    const val ON = "on"
    const val MISSED = "missed"
    private const val KEEP = 40
    private const val NEAR_M = 900.0
    private const val FAR_M = 1500.0
    private const val MAX_ACCURACY_M = 800.0

    /** OpenStreetMap */
    private val POSITIONS = mapOf(
        "KLMG" to (19.00735 to 73.09528), "PNVL" to (18.98917 to 73.12122), "NEU" to (19.03414 to 73.01968),
        "DIGH" to (19.18031 to 72.99427), "TNA" to (19.18461 to 72.97103),
    )

    fun metres(a: Pair<Double, Double>, b: Pair<Double, Double>): Double {
        val lat = Math.toRadians(b.first - a.first)
        val lng = Math.toRadians(b.second - a.second)
        val sinLat = Math.sin(lat / 2)
        val sinLng = Math.sin(lng / 2)
        val h = sinLat * sinLat + Math.cos(Math.toRadians(a.first)) * Math.cos(Math.toRadians(b.first)) * sinLng * sinLng
        return 2 * 6_371_000.0 * Math.asin(Math.min(1.0, Math.sqrt(h)))
    }

    /** When in doubt "unknown", so he is not asked for nothing. */
    fun judge(fix: Fix?, station: String): String {
        val place = POSITIONS[station]
        if (place == null || fix == null || fix.accuracy == null || fix.accuracy > MAX_ACCURACY_M) return UNKNOWN
        val far = metres(fix.lat to fix.lng, place)
        return if (far <= NEAR_M) STILL else if (far > FAR_M) LEFT else UNKNOWN
    }

    /**
     * The station where he still is, for leg [index] of his trip. "Left Panvel" proves nothing when he never left
     * Khandeshwar, so the stations before it count too.
     */
    fun stillAt(fix: Fix?, stations: List<String>, index: Int): String? = (index downTo 0).map { stations[it] }.firstOrNull { judge(fix, it) == STILL }

    fun parse(json: String?): List<PlaceCheck> {
        val list = try {
            if (json.isNullOrBlank()) null else Json.parse(json) as? List<*>
        } catch (e: JsonException) {
            null
        }
        return list.orEmpty().mapNotNull { item ->
            val o = Json.asMap(item)
            val date = parseDate(o?.text("date"))
            val trip = Trip.idText(o?.get("tripId"))
            val station = o?.text("station")
            val result = o?.text("result")
            if (o == null || date == null || trip == null || station == null || result == null) null
            else PlaceCheck(date, trip, station, result, o.whole("at") ?: 0, o.text("answer"))
        }
    }

    fun write(list: List<PlaceCheck>): String = Json.write(list.take(KEEP).map { it.toMap() })

    /** Newest first. */
    fun add(json: String?, check: PlaceCheck): String =
        write(listOf(check) + parse(json).filterNot { it.date == check.date && it.tripId == check.tripId && it.station == check.station })

    /** "I'm on it" or "Missed it". Null when there is no such question. */
    fun answered(json: String?, date: LocalDate, tripId: String, answer: String): String? {
        val list = parse(json)
        if (list.none { it.date == date && it.tripId == tripId }) return null
        return write(list.map { if (it.date == date && it.tripId == tripId) it.copy(answer = answer) else it })
    }
}
