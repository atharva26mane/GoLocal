package com.badshah.golocal.logic

/** The `sync` file, shown on the Settings screen: when the timetable was last updated and what changed for him. */
data class SyncLog(
    /** Milliseconds since 1970, like every "...At" in the live data. */
    val lastOkAt: Long? = null,
    val lastTryAt: Long? = null,
    val etag: String? = null,
    /** Newest first. Each one is {tripId, from, oldDep, newDep, at}. */
    val changes: List<JsonMap> = emptyList(),
    val error: String? = null,
) {
    fun ok(at: Long, etag: String?, found: List<TrainChange>): SyncLog =
        SyncLog(at, at, etag, (found.map { it.toMap() + ("at" to at) } + changes).take(KEEP), null)

    fun failed(at: Long, why: String): SyncLog = copy(lastTryAt = at, error = why)

    fun toJson(): String = Json.write(
        linkedMapOf("lastOkAt" to lastOkAt, "lastTryAt" to lastTryAt, "etag" to etag, "changes" to changes, "error" to error),
    )

    companion object {
        private const val KEEP = 20

        fun parse(json: String?): SyncLog {
            val o = Json.obj(json) ?: return SyncLog()
            return SyncLog(
                o.long("lastOkAt"), o.long("lastTryAt"), o.text("etag"),
                o.list("changes")?.mapNotNull { Json.asMap(it) } ?: emptyList(), o.text("error"),
            )
        }
    }
}
