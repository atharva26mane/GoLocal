package com.badshah.golocal.logic

/** The one silent notification on the lock screen: what he does now. */
data class StepNote(
    /** office or home. Swiped away counts for the whole trip in this direction. */
    val dir: String,
    val title: String,
    val text: String,
    /** For the small chip of Android 16: "7:23". */
    val short: String,
    /** The clock on it counts down to this minute. */
    val until: Int,
    /** Android takes the notification away at this minute, without waking the app. */
    val end: Int,
    /** While he waits: the train of the button "Missed it". */
    val missed: String?,
) {
    /** Two notes with the same key look the same. */
    val key: String get() = listOf(dir, title, text, until, end, missed).joinToString("|")

    companion object {
        /** Where the train goes, as written on it. */
        private fun towards(leg: LegToday) = stationName(leg.terminus ?: leg.to)

        fun waiting(dir: String, legs: List<LegToday>, i: Int, delays: List<Int?>, end: Int): StepNote {
            val leg = legs[i]
            val delay = delays[i]
            val dep = leg.dep + (delay ?: 0)
            // "On time" only when somebody said so.
            val how = when {
                delay == null -> if (i == 0) "Timetable only" else null
                delay == 0 -> "On time"
                else -> "$delay min late"
            }
            val end1 = when {
                i > 0 && leg.startsHere -> ", starts at ${stationName(leg.from)}"
                leg.platform != null -> ", platform ${leg.platform}"
                else -> ""
            }
            val where = when {
                i == 0 -> stationName(leg.from)
                leg.platform == null -> "Look at the indicator"
                leg.startsHere -> "Platform ${leg.platform}"
                else -> stationName(leg.from)
            }
            return StepNote(dir, "${fmt(dep)} to ${towards(leg)}$end1", listOfNotNull(where, how).joinToString(". "), fmt(dep), dep, end, leg.tripId)
        }

        /** [place]: when he is at the office or at home. */
        fun riding(dir: String, legs: List<LegToday>, i: Int, delays: List<Int?>, lost: Boolean, place: Int, end: Int): StepNote {
            val leg = legs[i]
            val delay = delays[i]
            val arr = leg.arr + (delay ?: 0)
            val next = legs.getOrNull(i + 1)
            val text = when {
                next == null -> {
                    val goal = if (dir == WatchDay.HOME) "Home" else "Office"
                    "$goal ${fmt(place)}" + if (delay != null && delay > 0) ". $delay min late" else ""
                }
                lost -> "You would miss the ${fmt(next.dep)}. Tap to choose another way."
                else -> "Then ${fmt(next.dep + (delays[i + 1] ?: 0))} to ${towards(next)}, " +
                    if (next.platform == null) "look at the indicator" else "platform ${next.platform}"
            }
            return StepNote(dir, "Get down at ${stationName(leg.to)} ${fmt(arr)}", text, fmt(arr), arr, end, null)
        }
    }
}

sealed class StepChange {
    object Keep : StepChange()

    object Remove : StepChange()

    class Show(val note: StepNote) : StepChange()
}
