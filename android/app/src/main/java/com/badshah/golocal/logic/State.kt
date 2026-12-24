package com.badshah.golocal.logic

import java.time.LocalDate

/** One button of an alert, of the lock-screen step or of the widget. [what]: an answer (see [Tap]) or one of the words below. */
data class Button(val words: String, val what: String, val tripId: String? = null) {
    companion object {
        /** Switches today off. */
        const val NOT_TODAY = "not-today"

        /** Opens the app, because that needs a new plan. */
        const val MISSED = "missed"

        /** The answer to "Did you miss it?". */
        const val ON_IT = "on-it"
    }
}

/** [screen]: the place in the app that a tap opens, see [SCREENS]. [tripId]: the train it is about. */
data class Alert(
    val kind: Kind, val title: String, val text: String, val screen: String, val slot: Int, val tripId: String? = null,
    val buttons: List<Button> = emptyList(),
) {
    /** [sound]: the name of its choice "ring, vibrate or silent". Null: news about the timetable, never loud. */
    enum class Kind(val sound: String?) {
        BAG(Sounds.BAG), HOP(Sounds.DOWN),
        LEAVE(Sounds.LEAVE), LATE(Sounds.LATE), UPDATE(null), LINE(Sounds.LATE), SIGN(Sounds.LATE), PLACE(Sounds.LATE),
        REMINDER(Sounds.LEAVE), BOARD(Sounds.BOARD), DOWN(Sounds.DOWN), ASK(Sounds.ASK),
    }

    /** For the alarm that ends the ringing, which must show the same alert again. */
    fun toJson(): String = Json.write(
        linkedMapOf(
            "kind" to kind.name, "title" to title, "text" to text, "screen" to screen, "slot" to slot, "tripId" to tripId,
            "buttons" to buttons.map { linkedMapOf("words" to it.words, "what" to it.what, "tripId" to it.tripId) },
        ),
    )

    companion object {
        val SCREENS = setOf("main", "choose", "line", "more-map", "more-trains", "downs", "settings", "settings-alerts")

        fun parse(json: String?): Alert? {
            val o = Json.obj(json) ?: return null
            val buttons = o.list("buttons").orEmpty().mapNotNull { item ->
                val b = Json.asMap(item)
                val words = b?.text("words")
                val what = b?.text("what")
                if (words == null || what == null) null else Button(words, what, b.text("tripId"))
            }
            return Alert(
                Kind.entries.firstOrNull { it.name == o.text("kind") } ?: return null, o.text("title") ?: return null, o.text("text") ?: return null,
                o.text("screen") ?: "main", o.whole("slot") ?: 0, o.text("tripId"), buttons,
            )
        }
    }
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
    /**
     * What he said today with a button outside the app, in the words of the web part: "left", "on:98029", "off:99018". Also
     * "seat:", "stuck:" and "out:" (he told how getting down was).
     */
    val said: Set<String> = emptySet(),
    /** The train for which "Get down" was said. */
    val downDone: String? = null,
    /** Trains he leaves on the way for which "Get down" was said. */
    val hopDone: Set<String> = emptySet(),
    /** The train and the station for which "Take your bag" was said. */
    val bagDone: String? = null,
    /** The change on the way did not work out and this train goes there too: he was told to stay in it. */
    val stayed: String? = null,
    /** The train for which "Was it easy to get down?" was asked. */
    val askDone: String? = null,
    /** Minute of the last look at the train just before he gets down, and how many there were. */
    val downLook: Int? = null,
    val downLooks: Int = 0,
    /** The train of these looks. */
    val lookFor: String? = null,
    /** The step that the widget shows now, as text. */
    val widgetShown: String? = null,
) {
    data class Seen(val delay: Int, val at: Long)

    fun on(day: LocalDate): AlertState = if (day == date) this else AlertState(day, quietUntil = quietUntil, healthSaid = healthSaid, widgetShown = widgetShown)

    fun toJson(): String = Json.write(
        linkedMapOf(
            "date" to date.toString(), "leaveDone" to leaveDone, "lastCallDone" to lastCallDone, "answered" to answered, "boardDone" to boardDone,
            "lastCheck" to lastCheck, "lineTries" to lineTries, "lineDone" to lineDone, "lineWords" to lineWords,
            "told" to told, "toldMissed" to toldMissed.toList(),
            "seen" to seen.mapValues { linkedMapOf("delay" to it.value.delay, "at" to it.value.at) },
            "silent" to silent.toList(), "toldSign" to toldSign.toList(), "placeDone" to placeDone.toList(),
            "placeAsked" to placeAsked, "asleep" to asleep, "stepGone" to stepGone, "stepShown" to stepShown,
            "quietUntil" to quietUntil, "healthSaid" to healthSaid?.toString(),
            "said" to said.toList(), "downDone" to downDone, "hopDone" to hopDone.toList(), "bagDone" to bagDone, "stayed" to stayed, "lookFor" to lookFor, "askDone" to askDone, "downLook" to downLook, "downLooks" to downLooks,
            "widgetShown" to widgetShown,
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
                words("said"), o.text("downDone"), words("hopDone"), o.text("bagDone"), o.text("stayed"), o.text("askDone"), o.whole("downLook"), o.whole("downLooks") ?: 0,
                o.text("lookFor"), o.text("widgetShown"),
            ).on(today)
        }
    }
}
