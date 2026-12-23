package com.badshah.golocal.logic

import java.time.OffsetDateTime
import java.time.format.DateTimeParseException

/** One answer of the live address. [updatedAt] is also there when the report is too old to use. [delay] is null when there is nothing to use. Same rules as parseLive in live.ts. */
data class LiveReport(val delay: Int?, val updatedAt: Long, val reason: String) {
    /** The site was asked and knows nothing about this train. Our own trouble (offline, refused) is no sign of anything. */
    val silent: Boolean get() = delay == null && reason in SILENT

    companion object {
        const val MAX_AGE_MS = 5 * 60_000L
        private val SILENT = setOf("no-report", "not-available", "stale")

        /** A clock that is a little wrong makes a report look as if it came from the future. */
        private const val MAX_AHEAD_MS = MAX_AGE_MS + 60_000L

        /** More than this is a broken report, not a late train. */
        private const val MAX_DELAY = 300
        private val NO_REPORT = Regex("no real-?time report", RegexOption.IGNORE_CASE)
        private val NOT_AVAILABLE = Regex("live update is unavailable", RegexOption.IGNORE_CASE)

        fun parse(tripId: String, status: Int, body: String, nowMs: Long): LiveReport {
            if (status == 0) return none("offline")
            if (status == 401 || status == 403) return none("blocked")
            if (status == 429) return none("error")
            val o = Json.obj(body)
            // The site answers "nothing to tell" with a message and sometimes an error status. That is not a refusal,
            // and it must not silence the alerts for hours.
            val message = o?.text("message").orEmpty()
            if (NO_REPORT.containsMatchIn(message)) return none("no-report")
            if (NOT_AVAILABLE.containsMatchIn(message)) return none("not-available")
            if (status == 400) return none("blocked")
            val trains = o?.list("trains")
            if (o == null || status !in 200..299 || trains == null) return none("error")
            val train = trains.mapNotNull { Json.asMap(it) }.firstOrNull { Trip.idText(it["id"]) == tripId } ?: return none("no-report")
            val updated = millis(o.text("updatedAt")) ?: return none("stale")
            if (nowMs - updated > MAX_AGE_MS || updated - nowMs > MAX_AHEAD_MS) return LiveReport(null, updated, "stale")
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
