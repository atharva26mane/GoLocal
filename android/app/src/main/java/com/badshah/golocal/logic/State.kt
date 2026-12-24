package com.badshah.golocal.logic

import java.time.LocalDate

/** [screen]: main, choose or line. [tripId]: the train it is about, for the buttons. */
data class Alert(val kind: Kind, val title: String, val text: String, val screen: String, val slot: Int, val tripId: String? = null) {
    enum class Kind { LEAVE, LATE, UPDATE, LINE, SIGN, PLACE, REMINDER, BOARD }
}

/** What was already done and said today, so that nothing is done or said twice. */
data class AlertState(
    val date: LocalDate,
    val leaveDone: Boolean = false,
    val lastCallDone: Boolean = false,
    /** He pressed "Left home" or opened the app: no last call. */
    val answered: Boolean = false,
    /** The train for which "Look at the board" was said. */
    val boardDone: String? = null,
    /** Minute of the last look at the live site. */
    val lastCheck: Int? = null,
    /** How often the news were asked for, and whether they came. */
    val lineTries: Int = 0,
    val lineDone: Boolean = false,
    /** "Harbour line 12 min late", for the leave alert. */
    val lineWords: String? = null,
    /** Train -> minutes late in the last alert about it. */
    val told: Map<String, Int> = emptyMap(),
    /** Trains whose last alert said that the change is lost. */
    val toldMissed: Set<String> = emptySet(),
    val seen: Map<String, Seen> = emptyMap(),
    /** Trains without a report in the last round. */
    val silent: Set<String> = emptySet(),
    /** "No sign of your 7:23" was said for these. */
    val toldSign: Set<String> = emptySet(),
    /** Trains whose place check is done. */
    val placeDone: Set<String> = emptySet(),
    /** Station of the last question "Did you miss it?". */
    val placeAsked: String? = null,
    /** He stayed near the station: nothing more for this plan (its key). */
    val asleep: String? = null,
    /** Direction of the trip for which he swiped the lock-screen step away. */
    val stepGone: String? = null,
    /** The step that is shown now, as text. */
    val stepShown: String? = null,
    /** The site said no (400, 401, 403): leave it alone until this moment. */
    val quietUntil: Long = 0L,
    /** "Live status is not working" was said about the trouble that began on this day. */
    val healthSaid: LocalDate? = null,
) {
    data class Seen(val delay: Int, val at: Long)

    fun on(day: LocalDate): AlertState = if (day == date) this else AlertState(day, quietUntil = quietUntil, healthSaid = healthSaid)

    fun toJson(): String = Json.write(
        linkedMapOf(
            "date" to date.toString(), "leaveDone" to leaveDone, "lastCallDone" to lastCallDone, "answered" to answered, "boardDone" to boardDone,
            "lastCheck" to lastCheck, "lineTries" to lineTries, "lineDone" to lineDone, "lineWords" to lineWords,
            "told" to told, "toldMissed" to toldMissed.toList(),
            "seen" to seen.mapValues { linkedMapOf("delay" to it.value.delay, "at" to it.value.at) },
            "silent" to silent.toList(), "toldSign" to toldSign.toList(), "placeDone" to placeDone.toList(),
            "placeAsked" to placeAsked, "asleep" to asleep, "stepGone" to stepGone, "stepShown" to stepShown,
            "quietUntil" to quietUntil, "healthSaid" to healthSaid?.toString(),
        ),
    )

    companion object {
        fun parse(json: String?, today: LocalDate): AlertState {
            val o = Json.obj(json) ?: return AlertState(today)
            val date = parseDate(o.text("date")) ?: return AlertState(today)
            fun words(key: String): Set<String> = o.list(key)?.filterIsInstance<String>()?.toSet() ?: emptySet()
            val told = HashMap<String, Int>()
            o.map("told")?.forEach { (k, v) -> wholeNumber(v)?.let { told[k] = it } }
            val seen = HashMap<String, Seen>()
            o.map("seen")?.forEach { (k, v) ->
                val s = Json.asMap(v)
                val delay = s?.whole("delay")
                if (delay != null) seen[k] = Seen(delay, s.long("at") ?: 0L)
            }
            return AlertState(
                date, o.flag("leaveDone") == true, o.flag("lastCallDone") == true, o.flag("answered") == true, o.text("boardDone"),
                o.whole("lastCheck"), o.whole("lineTries") ?: 0, o.flag("lineDone") == true, o.text("lineWords"),
                told, words("toldMissed"), seen, words("silent"), words("toldSign"), words("placeDone"),
                o.text("placeAsked"), o.text("asleep"), o.text("stepGone"), o.text("stepShown"),
                o.long("quietUntil") ?: 0L, parseDate(o.text("healthSaid")),
            ).on(today)
        }
    }
}
