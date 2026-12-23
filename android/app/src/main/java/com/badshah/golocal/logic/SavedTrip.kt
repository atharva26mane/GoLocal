package com.badshah.golocal.logic

import java.time.LocalDate

/**
 * The trip that the web part saved in `session`. When he switches the day off or on with the widget while the app is
 * closed, the web part would not know about it and would later save a trip that he never took.
 */
object SavedTrip {
    const val KEY = "session"

    /** The new text for `session` after the switch at [minute] of [today], or null when nothing changes. */
    fun switched(session: String?, today: LocalDate, minute: Int, on: Boolean): String? {
        val trip = Json.obj(session) ?: return null
        if (trip.text("date") != today.toString() || trip.flag("done") == true) return null
        val marked = trip.flag("off") == true
        if (!on) return if (marked) null else Json.write(trip + ("off" to true))
        // On again before the end: only a slip of the finger. Later: the mark stays, and the web part drops the trip.
        val end = trip.map("option")?.whole("reachPlace")
        return if (marked && end != null && minute < end) Json.write(trip - "off") else null
    }
}
