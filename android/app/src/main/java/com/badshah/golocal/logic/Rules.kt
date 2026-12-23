package com.badshah.golocal.logic

/** Trains he cannot use with a second class pass. The same rules as isHidden in rules.ts. */
private val NON_AC = Regex("non[\\s-]*a\\.?c\\.?", RegexOption.IGNORE_CASE)
private val AC = Regex("\\bA\\.?C\\b")
private val LADIES = Regex("ladies\\s*(?:spl|special)", RegexOption.IGNORE_CASE)
private val OPEN_ON = Regex("(?:general|non[\\s-]*a\\.?c\\.?)\\s+(?:on|for)\\s+([^.;()]*)", RegexOption.IGNORE_CASE)
private val NON_AC_ON = Regex("non[\\s-]*a\\.?c\\.?\\s+(?:on|for)", RegexOption.IGNORE_CASE)
private val DAY_NAMES = listOf("sun", "mon", "tue", "wed", "thu", "fri", "sat")

/** "Not on Sunday and Holidays", "Except public holidays" */
private val NOT_ON_HOLIDAY = Regex("\\b(?:not|except|no\\s+service|excluding)\\b[^.;,()]*\\bholidays?\\b", RegexOption.IGNORE_CASE)
private val HOLIDAY = Regex("\\bholidays?\\b")
private val NOT = Regex("\\b(?:not|except)\\b")

/** The weekday counts, and on a public holiday also what the note says. Same as runsOn in rules.ts. */
fun Trip.runsOn(day: Int, holiday: Boolean = false): Boolean = day in days && !(holiday && note != null && NOT_ON_HOLIDAY.containsMatchIn(note))

/** AC trains and ladies specials, except on the days the note names ("General on Sunday"). [day]: 0 = Sunday. */
fun Trip.isHidden(day: Int, holiday: Boolean = false): Boolean {
    val about = note.orEmpty()
    val text = "$type ; $about"
    val special = AC.containsMatchIn(NON_AC.replace(text, "")) || LADIES.containsMatchIn(text) || NON_AC_ON.containsMatchIn(about)
    return special && !openOn(about, day, holiday)
}

private fun openOn(note: String, day: Int, holiday: Boolean): Boolean {
    val days = OPEN_ON.find(note)?.groupValues?.get(1)?.lowercase() ?: return false
    if (holiday && HOLIDAY.containsMatchIn(days) && !NOT.containsMatchIn(days)) return true
    if ("weekend" in days && (day == 0 || day == 6)) return true
    return Regex("\\b" + DAY_NAMES[day]).containsMatchIn(days)
}
