package com.badshah.golocal.logic

/** Trains he cannot use with a second class pass. The same rules as isHidden in rules.ts. */
private val NON_AC = Regex("non[\\s-]*a\\.?c\\.?", RegexOption.IGNORE_CASE)
private val AC = Regex("\\bA\\.?C\\b")
private val LADIES = Regex("ladies\\s*(?:spl|special)", RegexOption.IGNORE_CASE)
private val OPEN_ON = Regex("(?:general|non[\\s-]*a\\.?c\\.?)\\s+(?:on|for)\\s+([^.;()]*)", RegexOption.IGNORE_CASE)
private val NON_AC_ON = Regex("non[\\s-]*a\\.?c\\.?\\s+(?:on|for)", RegexOption.IGNORE_CASE)
private val DAY_NAMES = listOf("sun", "mon", "tue", "wed", "thu", "fri", "sat")

/** AC trains and ladies specials, except on the days the note names ("General on Sunday"). [day]: 0 = Sunday. */
fun Trip.isHidden(day: Int): Boolean {
    val about = note.orEmpty()
    val text = "$type ; $about"
    val special = AC.containsMatchIn(NON_AC.replace(text, "")) || LADIES.containsMatchIn(text) || NON_AC_ON.containsMatchIn(about)
    return special && !openOn(about, day)
}

private fun openOn(note: String, day: Int): Boolean {
    val days = OPEN_ON.find(note)?.groupValues?.get(1)?.lowercase() ?: return false
    if ("weekend" in days && (day == 0 || day == 6)) return true
    return Regex("\\b" + DAY_NAMES[day]).containsMatchIn(days)
}
