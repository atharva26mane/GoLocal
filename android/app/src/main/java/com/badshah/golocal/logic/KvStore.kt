package com.badshah.golocal.logic

import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.nio.file.Files
import java.nio.file.StandardCopyOption

/** One small JSON file per key. A write is complete or did not happen: a new file is written first, then swapped in. */
class KvStore(private val dir: File) {
    @Synchronized
    fun get(key: String): String? {
        val file = file(key) ?: return null
        return try {
            if (file.exists()) file.readText(Charsets.UTF_8) else null
        } catch (e: IOException) {
            null
        }
    }

    /** False when it could not be saved (for example, the phone is full). The old value stays then. */
    @Synchronized
    fun set(key: String, value: String): Boolean {
        val file = file(key) ?: return false
        val draft = File(dir, "$key.new")
        return try {
            Files.createDirectories(dir.toPath())
            FileOutputStream(draft).use {
                it.write(value.toByteArray(Charsets.UTF_8))
                it.flush()
                it.fd.sync()
            }
            Files.move(draft.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
            true
        } catch (e: IOException) {
            draft.delete()
            false
        }
    }

    @Synchronized
    fun remove(key: String) {
        file(key)?.delete()
    }

    private fun file(key: String): File? = if (KEY.matches(key)) File(dir, "$key.json") else null

    private companion object {
        val KEY = Regex("[a-z][a-z0-9_]{0,39}")
    }
}

/**
 * The two watch plans live apart, so an evening trip never wipes the every-day morning plan.
 * `watch` keeps the last text as the web part wrote it.
 */
object Watches {
    const val LAST = "watch"
    const val MORNING = "watch_morning"
    const val TRIP = "watch_trip"
    private val SETTINGS = setOf("changeMin", "lateAlertMin", "leaveLeadMin", "alerts", "vibrate")

    /**
     * A plan with a date is one trip. A plan without a date is the usual morning, and it also means that no trip is
     * going on any more: the web part sends it when the session ends or is cancelled. Broken text changes nothing.
     */
    fun save(store: KvStore, json: String) {
        if (json.isBlank() || json == "null") {
            store.remove(LAST)
            store.remove(TRIP)
            return
        }
        val plan = WatchPlan.parse(json) ?: return
        store.set(LAST, json)
        if (plan.date != null) {
            store.set(TRIP, json)
            carryOver(store, plan, Json.obj(json).orEmpty())
        } else {
            if (plan.legs.isNotEmpty()) store.set(MORNING, json)
            store.remove(TRIP)
        }
    }

    /**
     * During a trip the web part sends only the plan of that trip. A setting that he changes meanwhile (alerts off,
     * leave earlier) must count tomorrow morning too, even if he does not open the app again. And when the app was
     * opened for the first time in the middle of a morning, today's trains are a good plan until the usual one comes.
     */
    private fun carryOver(store: KvStore, plan: WatchPlan, trip: JsonMap) {
        val old = Json.obj(store.get(MORNING))
        val base = old ?: trip.takeIf { plan.dir == "office" && plan.legs.firstOrNull()?.from == HOME_STATION } ?: return
        val new = base + trip.filterKeys { it in SETTINGS } + ("date" to null)
        if (new != old) store.set(MORNING, Json.write(new))
    }

    fun morning(store: KvStore): WatchPlan? = WatchPlan.parse(store.get(MORNING))

    fun engine(store: KvStore): WatchEngine = WatchEngine(
        morning(store),
        WatchPlan.parse(store.get(TRIP)),
        TodayOverride.parse(store.get("today")),
        Timetable.parse(store.get("timetable")),
    )
}
