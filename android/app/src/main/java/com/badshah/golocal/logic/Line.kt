package com.badshah.golocal.logic

import java.io.IOException
import java.io.Reader
import java.text.Normalizer
import java.time.DateTimeException
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.temporal.ChronoUnit

/**
 * How late his lines are. The same rules as news.ts, but only the part that the closed app needs: the lines of the
 * status article and the reports of a few trains of the Thane line. Block notices are read by the web part.
 */
data class LineInfo(
    val harbourUp: Int? = null,
    val harbourDown: Int? = null,
    val thane: Int? = null,
    val stopped: Boolean = false,
    /** Moment of the status, epoch milliseconds. 0: there is none. */
    val at: Long = 0L,
) {
    private val harbour: Int? get() = listOfNotNull(harbourUp, harbourDown).maxOrNull()
    private val worst: Int? get() = listOfNotNull(harbour, thane).maxOrNull()

    val isBad: Boolean get() = stopped || (worst ?: 0) >= BAD
    val isSlow: Boolean get() = !isBad && (worst ?: 0) >= SLOW

    /** [reports]: only those of the sample trains. Fewer than two say nothing. */
    fun withSample(reports: Collection<LiveReport>): LineInfo {
        val late = reports.mapNotNull { it.delay }.sorted()
        if (late.size < 2) return this
        val mid = late.size / 2
        return copy(thane = if (late.size % 2 == 1) late[mid] else Math.round((late[mid - 1] + late[mid]) / 2.0).toInt())
    }

    /** "Harbour line 12 min late, Thane line normal". Null when there is nothing worth saying. */
    fun words(): String? {
        if (!isBad && !isSlow) return null
        val out = ArrayList<String>()
        if (stopped) out.add(STOPPED_WORDS)
        harbour?.let { out.add("Harbour line " + if (it < NORMAL) "normal" else "$it min late") }
        thane?.let { out.add("Thane line " + if (it < NORMAL) "normal" else "about $it min late") }
        return out.joinToString(", ")
    }

    /** One alert before he leaves home. */
    fun alert(): Alert? {
        if (!isBad) return null
        val h = harbour ?: -1
        val t = thane ?: -1
        val title = when {
            stopped -> STOPPED_WORDS
            h >= t -> "Harbour line is $h min late"
            else -> "Thane line is about $t min late"
        }
        return Alert(Alert.Kind.LINE, title, "Leave as planned or look for another way. Tap to see.", "line", 0)
    }

    companion object {
        const val URL = SafeHttp.SITE + "/api/news?city=mumbai"
        private const val SLOW = 10
        private const val BAD = 20
        private const val NORMAL = 5
        private const val STOPPED_WORDS = "Trains may not be running on your line"
        private const val MAX_LATE = 300
        private const val MAX_AGE_MS = 60 * 60_000L
        private const val AHEAD_MS = 10 * 60_000L
        private const val MAX_TEXT = 20_000
        private val KEEP = setOf("title", "content", "date")
        private val INDIA: ZoneOffset = ZoneOffset.ofHoursMinutes(5, 30)

        private fun regex(text: String) = Regex(text, RegexOption.IGNORE_CASE)

        private val STATUS_TITLE = regex("\\blocals?\\b.{0,20}\\bstatus\\b")

        /**
         * Reads the news one article at a time. Of each article only title, text and date are kept, and of the whole
         * answer (up to 400 KB, with web pages and pictures in it) only the newest usable status.
         * Null when the answer is not the news at all.
         */
        fun read(input: Reader, nowMs: Long, date: LocalDate): LineInfo? {
            var best = LineInfo()
            try {
                JsonIn(input).forEachItemOf("articles", KEEP) { article ->
                    val title = plain(article["title"]).replace('\n', ' ')
                    if (STATUS_TITLE.containsMatchIn(title)) {
                        val at = statusTime(title, articleDate(article["date"]), nowMs, date)
                        if (at != null && nowMs - at <= MAX_AGE_MS && at - nowMs <= AHEAD_MS && at > best.at) {
                            best = readLines(plain(article["content"])).copy(at = at)
                        }
                    }
                }
            } catch (e: IOException) {
                return null
            }
            return best
        }

        // ---- text ----

        private val ENTITY = regex("&(?:#(\\d{1,6})|#x([0-9a-f]{1,5})|([a-z]{2,6}));")
        private val ENTITIES = mapOf(
            "nbsp" to " ", "amp" to "&", "lt" to "<", "gt" to ">", "quot" to "\"", "apos" to "'", "ndash" to "-", "mdash" to "-",
            "rsquo" to "'", "lsquo" to "'",
        )
        private val NEW_LINE = regex("<(?:br|/p|/div|/li|/h\\d|/tr)\\b[^<>]{0,300}>")
        private val TAG = regex("</?[a-z][^<>]{0,1000}>")
        private val HIDDEN = Regex("[\\u200B-\\u200F\\u2060\\uFEFF\\u00AD]")
        private val DASH = Regex("[\\u2010-\\u2015\\u2212]")
        private val AM_PM = regex("\\b([ap])\\.\\s?m\\b\\.?")
        private val SPACES = Regex("[\\t\\r\\f \\u00A0]+")
        private val LINE_END = Regex(" ?\\n[ \\n]*")

        /** Bold Unicode letters become normal ones, HTML goes. */
        internal fun plain(value: Any?): String {
            val text = (value as? String)?.take(MAX_TEXT) ?: return ""
            return Normalizer.normalize(text, Normalizer.Form.NFKC)
                .replace(ENTITY) { m -> entity(m) }
                .replace(NEW_LINE, "\n").replace(TAG, " ").replace(HIDDEN, "").replace(DASH, "-")
                .replace(AM_PM) { it.groupValues[1] + "m" }
                .replace(SPACES, " ").replace(LINE_END, "\n").trim()
        }

        private fun entity(m: MatchResult): String {
            val name = m.groupValues[3]
            if (name.isNotEmpty()) return ENTITIES[name.lowercase()] ?: m.value
            val code = if (m.groupValues[1].isNotEmpty()) m.groupValues[1].toInt() else m.groupValues[2].toInt(16)
            return if (code > 31 && code < 0x110000) String(Character.toChars(code)) else " "
        }

        // ---- when ----

        private const val MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?"
        private val MONTHS = listOf("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")
        private val ISO = Regex("(?<!\\d)(20\\d\\d)-(\\d\\d)-(\\d\\d)(?!\\d)")
        private val NUMERIC = Regex("(?<![\\d.:/\\-])(\\d{1,2})([./\\-])(\\d{1,2})\\2(20\\d\\d|\\d\\d)(?![\\d:])")
        private val DAY_MONTH = regex("(?<![\\d.:])(\\d{1,2})(?:st|nd|rd|th)?(?: of)?[ \\-]?($MONTH)\\b[.,]?(?:[ \\-]?(20\\d\\d))?")
        private val MONTH_DAY = regex("\\b($MONTH)\\b\\.? (\\d{1,2})(?:st|nd|rd|th)?(?![\\d.:])(?:,? (20\\d\\d))?")
        private val TIME = regex("(\\d{1,2})[:.](\\d{2})\\s*([ap]m)?")
        private val YEAR_FIRST = Regex("^(\\d{4})-(\\d{1,2})-(\\d{1,2})(?!\\d)")
        private val DAY_FIRST = Regex("^(\\d{1,2})[\\-/.](\\d{1,2})[\\-/.](\\d{4})(?!\\d)")

        private fun make(year: String, month: String, day: String): LocalDate? = make(year.toInt(), month.toInt(), day.toInt())

        private fun make(year: Int, month: Int, day: Int): LocalDate? = try {
            LocalDate.of(year, month, day)
        } catch (e: DateTimeException) {
            null
        }

        /** "2026-12-23" or "23-12-2026" */
        private fun articleDate(value: Any?): LocalDate? {
            val text = (value as? String)?.trim() ?: return null
            YEAR_FIRST.find(text)?.groupValues?.let { return make(it[1], it[2], it[3]) }
            DAY_FIRST.find(text)?.groupValues?.let { return make(it[3], it[2], it[1]) }
            return null
        }

        private fun month(name: String) = MONTHS.indexOf(name.take(3).lowercase()) + 1

        /** The year is often left out: the nearest one. */
        private fun near(month: Int, day: Int, year: String, ref: LocalDate): LocalDate? =
            if (year.isNotEmpty()) make(year.toInt(), month, day)
            else (-1..1).mapNotNull { make(ref.year + it, month, day) }.minByOrNull { Math.abs(ChronoUnit.DAYS.between(ref, it)) }

        /** The one day a title names. Null when it names none, or several. */
        private fun dayIn(title: String, ref: LocalDate): LocalDate? {
            val found = ArrayList<Pair<IntRange, LocalDate?>>()
            fun add(m: MatchResult, day: LocalDate?) {
                if (found.none { it.first.first <= m.range.last && m.range.first <= it.first.last }) found.add(m.range to day)
            }
            for (m in ISO.findAll(title)) add(m, make(m.groupValues[1], m.groupValues[2], m.groupValues[3]))
            for (m in NUMERIC.findAll(title)) add(m, make(m.groupValues[4].let { if (it.length == 2) "20$it" else it }, m.groupValues[3], m.groupValues[1]))
            for (m in DAY_MONTH.findAll(title)) add(m, near(month(m.groupValues[2]), m.groupValues[1].toInt(), m.groupValues[3], ref))
            for (m in MONTH_DAY.findAll(title)) add(m, near(month(m.groupValues[1]), m.groupValues[2].toInt(), m.groupValues[3], ref))
            return found.singleOrNull()?.second
        }

        /** "Mumbai Local Status: 23 Dec, 12:27 PM" -> that moment. Null when it is not from today. */
        private fun statusTime(title: String, article: LocalDate?, nowMs: Long, date: LocalDate): Long? {
            val today = Instant.ofEpochMilli(nowMs).atOffset(INDIA).toLocalDate()
            val time = TIME.find(title)?.groupValues ?: return null
            val day = dayIn(title, article ?: today) ?: return null
            if (day != date && day != today) return null
            if (article != null && Math.abs(ChronoUnit.DAYS.between(article, day)) > 1) return null
            var hour = time[1].toInt()
            val minute = time[2].toInt()
            val half = time[3].lowercase()
            if (minute > 59 || hour > 23 || (half.isNotEmpty() && hour !in 1..12)) return null
            if (half.isNotEmpty()) hour = hour % 12 + if (half == "pm") 12 else 0
            return day.atTime(hour, minute).toInstant(INDIA).toEpochMilli()
        }

        // ---- how late ----

        private val STOPPED = regex("\\b(?:stopped|suspended|cancell?ed|halted|not (?:running|operating|available)|no (?:trains?|services?|locals?)|standstill|closed|shut)\\b")
        private val RESUMED = regex("\\b(?:resum\\w+|restored|normali[sz]ed|cleared|back (?:to normal|on track))\\b")
        private val SLOW_PART = regex("\\bslow\\b(.*)$")
        private val SAYS_SOMETHING = regex("\\d|time|normal")
        private val DURATION = regex("(-\\s?)?(?:(\\d{1,2}) ?(?:h|hrs?|hours?)\\b ?(?:and )?)?(?:(\\d{1,4}) ?(?:m|mins?|minutes?)\\b)?")
        private val EARLY = regex("^\\s*(?:early|before)\\b")
        private val NEGATED = regex("\\bnot\\b|\\babnormal")
        private val ON_TIME = regex("\\bon[ \\-]?time\\b|\\bnormal(?:ly)?\\b|\\bright time\\b|\\bno delays?\\b|\\bregular\\b|\\bas per (?:schedule|time ?table)\\b")

        /** "Fast 7min, Slow 16min late" -> 16: only slow trains go on his lines. Null: the text says nothing. */
        private fun lateness(text: String): Int? {
            val slow = SLOW_PART.find(text)?.groupValues?.get(1)
            val t = if (!slow.isNullOrEmpty() && SAYS_SOMETHING.containsMatchIn(slow)) slow else text
            var most: Int? = null
            for (m in DURATION.findAll(t)) {
                val hours = m.groupValues[2]
                val minutes = m.groupValues[3]
                if (hours.isEmpty() && minutes.isEmpty()) continue
                val minus = m.groupValues[1].isNotEmpty() && !(m.range.first > 0 && t[m.range.first - 1] in '0'..'9')
                val early = minus || EARLY.containsMatchIn(t.substring(m.range.last + 1))
                val n = if (early) 0 else (hours.toIntOrNull() ?: 0) * 60 + (minutes.toIntOrNull() ?: 0)
                if (n <= MAX_LATE) most = maxOf(most ?: 0, n)
            }
            if (most != null) return most
            return if (!NEGATED.containsMatchIn(t) && ON_TIME.containsMatchIn(t)) 0 else null
        }

        private const val PLACE = "csmt|cstm|cst|panvel|thane|vashi|nerul|belapur|kalyan|chg|ccg|churchgate|virar|goregaon|andheri|bandra|kurla|wadala|vadala|karjat|kasara|khopoli|uran|borivali|dahanu|dadar"
        private val ROUTE = regex("\\b($PLACE)\\b ?(?:-+>?|>|\\u2192|/|to) ?\\b($PLACE)\\b|\\b(trans[ \\-]?harbou?r|harbou?r)(?: line)?\\b")
        private val NAVI = setOf("panvel", "vashi", "nerul", "belapur")

        private fun readLines(text: String): LineInfo {
            var info = LineInfo()
            for (line in text.split('\n', '|', ';')) {
                val hits = ROUTE.findAll(line).toList()
                hits.forEachIndexed { i, m ->
                    val value = line.substring(m.range.last + 1, hits.getOrNull(i + 1)?.range?.first ?: line.length)
                    val (a, b, name) = m.groupValues.drop(1).map { it.lowercase() }
                    val up = name.startsWith("h") || (a == "panvel" && b.startsWith("cs"))
                    val down = name.startsWith("h") || (a.startsWith("cs") && b == "panvel")
                    val thane = name.startsWith("t") || (a == "thane" && b in NAVI) || (a in NAVI && b == "thane")
                    if (!up && !down && !thane) return@forEachIndexed
                    if (STOPPED.containsMatchIn(value) && !RESUMED.containsMatchIn(value)) info = info.copy(stopped = true)
                    val late = lateness(value) ?: return@forEachIndexed
                    if (up) info = info.copy(harbourUp = maxOf(info.harbourUp ?: 0, late))
                    if (down) info = info.copy(harbourDown = maxOf(info.harbourDown ?: 0, late))
                    if (thane) info = info.copy(thane = maxOf(info.thane ?: 0, late))
                }
            }
            return info
        }
    }
}
