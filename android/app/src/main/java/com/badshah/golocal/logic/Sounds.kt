package com.badshah.golocal.logic

/** How one alert calls him (Sound in types.ts). */
enum class Sound(val id: String) {
    RING("ring"),
    VIBRATE("vibrate"),
    SILENT("silent"),
    ;

    companion object {
        fun of(id: String?): Sound? = entries.firstOrNull { it.id == id }
    }
}

/**
 * [sound] null: the plan in the store is older than the choice "ring, vibrate or silent". Then the alert sounds as it
 * always did, until the app is opened once. An update that came in at night must not make the 7:10 silent.
 */
data class Voice(val sound: Sound?, val vibrate: Boolean = true)

object Sounds {
    const val LEAVE = "leave"
    const val BOARD = "board"
    const val BAG = "bag"
    const val DOWN = "down"
    const val LATE = "late"
    const val ASK = "ask"
    val IDS = listOf(LEAVE, BOARD, BAG, DOWN, LATE, ASK)

    /** Null when there is no choice in it at all. */
    fun parse(value: Any?): Map<String, Sound>? {
        val o = Json.asMap(value) ?: return null
        val out = LinkedHashMap<String, Sound>()
        for (id in IDS) Sound.of(o.text(id))?.let { out[id] = it }
        return out.takeIf { it.isNotEmpty() }
    }

    fun voice(sounds: Map<String, Sound>?, vibrate: Boolean, id: String?): Voice = Voice(
        when (id) {
            null -> null
            // These are new, so there is no old way for them.
            DOWN, BAG -> sounds?.get(id) ?: Sound.RING
            ASK -> sounds?.get(id) ?: Sound.SILENT
            else -> if (sounds == null) null else sounds[id] ?: Sound.VIBRATE
        },
        vibrate,
    )

    /** Waits and buzzes in turn, in milliseconds. The first wait is the pause when a ringing alert starts again. */
    fun pattern(id: String): LongArray = when (id) {
        DOWN -> longArrayOf(300, 800, 250, 800, 250, 800)
        BAG -> longArrayOf(300, 200, 150, 200, 500, 200, 150, 200)
        BOARD -> longArrayOf(300, 200, 150, 200, 150, 800)
        LATE -> longArrayOf(300, 200, 150, 200)
        LEAVE -> longArrayOf(300, 800, 250, 200)
        else -> longArrayOf(300, 200)
    }
}
