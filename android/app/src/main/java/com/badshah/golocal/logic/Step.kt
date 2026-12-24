package com.badshah.golocal.logic

/** What he does now: one word and one colour, the same as in the app. */
enum class Step(val word: String, val color: Int, val ink: Int) {
    LEAVE("LEAVE", 0xFFFFD21F.toInt(), 0xFF1A1400.toInt()),
    WAIT("WAIT", 0xFF1238E8.toInt(), 0xFFFFFFFF.toInt()),
    SWITCH("SWITCH", 0xFFFF7A1A.toInt(), 0xFF230B00.toInt()),
    STAY("STAY", 0xFF2FD07C.toInt(), 0xFF04260F.toInt()),
    DOWN("GET DOWN", 0xFFD4083C.toInt(), 0xFFFFFFFF.toInt()),
}

/** His way as a bar: the trains and the changes between them, in minutes. [at]: where this step begins. */
data class Way(val parts: List<Part>, val at: Int) {
    data class Part(val minutes: Int, val color: Int)

    /** The places where one part ends and the next begins. */
    val changes: List<Int> get() = parts.dropLast(1).runningFold(0) { sum, part -> sum + part.minutes }.drop(1)

    companion object {
        private val TRAINS = listOf(0xFFFF7A1A.toInt(), 0xFF1238E8.toInt())
        private const val CHANGE = 0xFFFFD21F.toInt()

        /** [at]: the minute at which this step begins. */
        fun of(legs: List<LegToday>, at: Int): Way {
            val parts = ArrayList<Part>()
            var end = legs.first().dep
            for ((i, leg) in legs.withIndex()) {
                if (leg.dep > end) parts.add(Part(leg.dep - end, CHANGE))
                parts.add(Part(maxOf(1, leg.arr - leg.dep), TRAINS[i % TRAINS.size]))
                end = leg.arr
            }
            return Way(parts, (at - legs.first().dep).coerceIn(0, parts.sumOf { it.minutes }))
        }
    }
}

/** The one silent notification on the lock screen, and the widget during a trip: what he does now. */
data class StepNote(
    /** office or home. Swiped away counts for the whole trip in this direction. */
    val dir: String,
    val step: Step,
    val title: String,
    val text: String,
    /** The one line below the big word on the widget. */
    val brief: String,
    /** For the small chip of Android 16: "7:23". Null: Android shows the minutes that are left there. */
    val short: String?,
    /** The clock on it counts down to this minute. */
    val until: Int,
    /** Android takes the notification away at this minute, without waking the app. */
    val end: Int,
    /** The one answer of this step. */
    val button: Button?,
    /** While he waits: the train of the button "Missed it". */
    val missed: String?,
    /** Where a tap goes: main or choose. */
    val screen: String = "main",
    val way: Way? = null,
) {
    /** Two notes with the same key look the same. The way is not in it: it only moves on together with the step. */
    val key: String get() = listOf(dir, title, text, brief, until, end, button?.what, missed, screen).joinToString("|")

    companion object {
        /** Where the train goes, as written on it. */
        internal fun towards(leg: LegToday) = stationName(leg.terminus ?: leg.to)

        /** While he waits for a train. [home]: he has not left home yet. */
        fun waiting(dir: String, legs: List<LegToday>, i: Int, delays: List<Int?>, end: Int, home: Boolean): StepNote {
            val leg = legs[i]
            val delay = delays[i]
            val dep = leg.dep + (delay ?: 0)
            // "On time" only when somebody said so.
            val how = when {
                delay == null -> if (i == 0) "Timetable only" else null
                delay == 0 -> "On time"
                else -> "$delay min late"
            }
            val platform = leg.platform?.let { "platform $it" }
            val way = Way.of(legs, if (i == 0) leg.dep else legs[i - 1].arr)
            fun note(step: Step, title: String, text: String, brief: String, button: Button) =
                StepNote(dir, step, title, listOfNotNull(text, how).joinToString(". "), brief, fmt(dep), dep, end, button, leg.tripId, way = way)
            val first = "To ${towards(leg)}, " + (platform ?: "from ${stationName(leg.from)}")
            if (home) return note(Step.LEAVE, "LEAVE for the ${fmt(dep)}", first, "Now, for the ${fmt(dep)}", Button("I left", Tap.LEFT))
            val on = Button("I got on", Tap.ON, leg.tripId)
            if (i == 0) return note(Step.WAIT, "WAIT ${fmt(dep)}", first, listOfNotNull(fmt(dep), platform).joinToString(", "), on)
            return note(
                Step.SWITCH, "SWITCH ${fmt(dep)}", "${stationName(leg.from)}: ${towards(leg)} train, " + (platform ?: "look at the indicator"),
                listOfNotNull("${towards(leg)} ${fmt(dep)}", platform).joinToString(", "), on,
            )
        }

        /** In the train. [place]: when he is at the office or at home. [seated]: he has told that he has a seat. */
        fun riding(dir: String, legs: List<LegToday>, i: Int, delays: List<Int?>, lost: Boolean, place: Int, end: Int, seated: Boolean): StepNote {
            val leg = legs[i]
            val delay = delays[i]
            val arr = leg.arr + (delay ?: 0)
            val next = legs.getOrNull(i + 1)
            val to = stationName(leg.to)
            val text = when {
                next == null -> {
                    val goal = if (dir == WatchDay.HOME) "Home" else "Office"
                    "Until $to. $goal ${fmt(place)}" + if (delay != null && delay > 0) ". $delay min late" else ""
                }
                lost -> "You would miss the ${fmt(next.dep)}. Tap to choose another way."
                else -> "Until $to. Then switch to the ${fmt(next.dep + (delays[i + 1] ?: 0))}"
            }
            // The first train is short, and its seats are not what the app learns from.
            val button = if (next == null && !seated) Button("I got a seat", Tap.SEAT, leg.tripId) else null
            return StepNote(
                dir, Step.STAY, "STAY ${fmt(arr)}", text, "$to ${fmt(arr)}", fmt(arr), arr, end, button, null, if (lost) "choose" else "main", Way.of(legs, leg.dep),
            )
        }

        /** The title names the minute. "2 min" would be wrong one minute later, and the clock beside it counts by itself. */
        fun down(dir: String, legs: List<LegToday>, arr: Int, lead: Int, end: Int): StepNote {
            val leg = legs.last()
            val text = "${stationName(leg.to)} is next"
            return StepNote(
                dir, Step.DOWN, "GET DOWN ${fmt(arr)}", "$text. Go to the door", text, null, arr, end, Button("I got down", Tap.OFF, leg.tripId), null,
                way = Way.of(legs, leg.arr - lead),
            )
        }
    }
}

sealed class StepChange {
    object Keep : StepChange()

    object Remove : StepChange()

    class Show(val note: StepNote) : StepChange()
}
