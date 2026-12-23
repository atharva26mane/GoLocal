package com.badshah.golocal.logic

import java.time.LocalDate
import java.time.temporal.ChronoUnit

/**
 * Is the live status itself broken? Same rules as health.ts: a day is bad when three rounds were tried and none gave a
 * usable report. A phone without internet says nothing about the site.
 */
data class Health(
    val lastOkDay: LocalDate? = null,
    val badDays: List<LocalDate> = emptyList(),
    val day: LocalDate? = null,
    val tried: Int = 0,
    val ok: Int = 0,
) {
    fun after(date: LocalDate, results: Collection<LiveReport>): Health {
        val h = clean(date)
        val answers = results.filter { it.reason != "offline" }
        if (answers.isEmpty()) return h
        val tries = h.tried + 1
        val good = h.ok + if (answers.any { it.delay != null }) 1 else 0
        if (good > 0) return Health(date, emptyList(), date, tries, good)
        val bad = if (tries >= MIN_ROUNDS && date !in h.badDays) (h.badDays + date).takeLast(KEEP) else h.badDays
        return Health(h.lastOkDay, bad, date, tries, 0)
    }

    /** The first of at least two bad days in a row, or null when all is well or we do not know. */
    fun brokenSince(date: LocalDate): LocalDate? {
        val bad = clean(date).badDays
        val last = bad.lastOrNull() ?: return null
        if (ChronoUnit.DAYS.between(last, date) > MAX_GAP) return null
        var i = bad.size - 1
        while (i > 0 && ChronoUnit.DAYS.between(bad[i - 1], bad[i]) <= MAX_GAP) i--
        return if (bad.size - i < MIN_DAYS) null else bad[i]
    }

    /** Days after [date] come from a wrong clock. */
    private fun clean(date: LocalDate): Health {
        val lastOk = lastOkDay?.takeIf { it <= date }
        val bad = badDays.filter { it <= date && (lastOk == null || it > lastOk) }.distinct().sorted().takeLast(KEEP)
        return if (day == date) Health(lastOk, bad, day, tried.coerceAtLeast(0), ok.coerceAtLeast(0)) else Health(lastOk, bad)
    }

    fun toJson(): String {
        val out = linkedMapOf<String, Any?>("lastOkDay" to lastOkDay?.toString(), "badDays" to badDays.map { it.toString() })
        if (day != null) {
            out["day"] = day.toString()
            out["tried"] = tried
            out["ok"] = ok
        }
        return Json.write(out)
    }

    companion object {
        const val KEY = "health"
        const val SENTENCE = "Live status is not working."
        private const val MIN_ROUNDS = 3
        private const val MIN_DAYS = 2
        private const val MAX_GAP = 7L
        private const val KEEP = 14

        fun parse(json: String?): Health {
            val o = Json.obj(json) ?: return Health()
            return Health(
                parseDate(o.text("lastOkDay")), o.list("badDays").orEmpty().mapNotNull { parseDate(it as? String) },
                parseDate(o.text("day")), o.whole("tried") ?: 0, o.whole("ok") ?: 0,
            )
        }
    }
}
