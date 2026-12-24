package com.badshah.golocal.logic

import java.time.LocalDate

/** One button that he pressed outside the app (Answer in types.ts). [at]: the minute of the day. */
data class Tap(val date: LocalDate, val at: Int, val what: String, val tripId: String? = null) {
    fun toMap(): JsonMap {
        val out = linkedMapOf<String, Any?>("date" to date.toString(), "at" to at, "what" to what)
        if (tripId != null) out["tripId"] = tripId
        return out
    }

    companion object {
        const val LEFT = "left"
        const val ON = "on"
        const val OFF = "off"
        const val STUCK = "stuck"
        const val SAME = "thane"
        const val ELSEWHERE = "elsewhere"
        const val SEAT = "seat"
        const val EASY = "easy"
        const val PUSH = "push"

        /** He has taken his bag from the rack. */
        const val BAG = "bag"

        /** Not a button: he has changed trains, or stayed in, so "Get down" at the change is over. */
        const val HOP = "hop"
        val ALL = setOf(LEFT, ON, OFF, STUCK, SAME, ELSEWHERE, SEAT, EASY, PUSH, BAG)
    }
}

/**
 * The key "answers". Android adds to it, and the page reads it, applies everything and writes an empty list. Between its
 * reading and its writing he can press another button. So an empty list from the page takes away only what the page has
 * really been given. Everything goes through this one object, one at a time.
 */
class TapBox(private val store: KvStore) {
    private var given: List<Any?> = emptyList()

    /** False when it could not be saved, for example because the phone is full. */
    @Synchronized
    fun add(tap: Tap): Boolean {
        val mine = tap.toMap()
        val list = read().filter { Json.asMap(it)?.text("date") == tap.date.toString() }
        // Two fast taps on the same button are one answer.
        val last = Json.asMap(list.lastOrNull())
        if (last != null && last.text("what") == tap.what && last.text("tripId") == tap.tripId) return true
        return store.set(KEY, Json.write((list + mine).takeLast(KEEP)))
    }

    /** What the page gets to read. */
    @Synchronized
    fun give(): String? {
        val text = store.get(KEY)
        given = read(text)
        return text
    }

    /** What the page writes: normally "[]". */
    @Synchronized
    fun put(json: String) {
        val rest = ArrayList(read())
        for (item in given) rest.remove(item)
        given = emptyList()
        store.set(KEY, Json.write(read(json) + rest))
    }

    /** The page has everything. */
    @Synchronized
    fun isEmpty(): Boolean = read().isEmpty()

    private fun read(text: String? = store.get(KEY)): List<Any?> = try {
        if (text.isNullOrBlank()) emptyList() else (Json.parse(text) as? List<*>).orEmpty()
    } catch (e: JsonException) {
        emptyList()
    }

    companion object {
        const val KEY = "answers"
        private const val KEEP = 40
    }
}
