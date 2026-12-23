package com.badshah.golocal.logic

/** Every time Android started the closed app, for Settings > Battery. */
data class Wake(val at: Long, val why: String, val net: Int, val ms: Long) {
    companion object {
        const val KEY = "wakes"
        const val LEAVE = "leave"
        const val LAST_CALL = "last-call"
        const val CHECK = "check"
        const val STEP = "step"
        const val PLACE = "place"
        const val DAY = "day"
        const val REMINDER = "reminder"
        const val BOOT = "boot"
        private const val KEEP = 60

        /** The new text of the log, newest first. */
        fun add(json: String?, wake: Wake): String {
            val old = try {
                if (json.isNullOrBlank()) null else Json.parse(json) as? List<*>
            } catch (e: JsonException) {
                null
            }
            val mine = linkedMapOf("at" to wake.at, "why" to wake.why, "net" to wake.net, "ms" to wake.ms)
            return Json.write((listOf<Any?>(mine) + old.orEmpty()).take(KEEP))
        }
    }
}
