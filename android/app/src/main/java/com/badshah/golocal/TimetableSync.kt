package com.badshah.golocal

import android.content.Context
import android.util.Log
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequest
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.badshah.golocal.logic.BadTimetable
import com.badshah.golocal.logic.Json
import com.badshah.golocal.logic.SafeHttp
import com.badshah.golocal.logic.SyncDue
import com.badshah.golocal.logic.SyncLog
import com.badshah.golocal.logic.Timetable
import com.badshah.golocal.logic.TimetableDiff
import com.badshah.golocal.logic.TimetableFilter
import com.badshah.golocal.logic.TrainChange
import com.badshah.golocal.logic.Watches
import java.io.IOException
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.util.concurrent.TimeUnit

/** Fetches the Mumbai timetable, keeps his trains, and tells him when his usual ones moved. */
internal class TimetableSync(private val context: Context) {
    class Outcome(val ok: Boolean, val updated: Boolean, val changes: List<TrainChange>, val error: String?) {
        fun toJson(): String = Json.write(
            linkedMapOf("ok" to ok, "updated" to updated, "changes" to changes.map { it.toMap() }, "error" to error),
        )
    }

    private val store = Phone.store(context)

    fun isDue(): Boolean = isDue(SyncLog.parse(store.get(Phone.SYNC)))

    private fun isDue(log: SyncLog): Boolean {
        val last = log.lastOkAt?.let { LocalDateTime.ofInstant(Instant.ofEpochMilli(it), ZoneId.systemDefault()) }
        return SyncDue.isDue(last, LocalDateTime.now())
    }

    /** Without [force] it does nothing when today's update (from 6:00) is already here. Never runs twice at a time. */
    fun run(force: Boolean): Outcome {
        synchronized(LOCK) {
            val log = SyncLog.parse(store.get(Phone.SYNC))
            val now = System.currentTimeMillis()
            if (!force) {
                if (!isDue(log)) return Outcome(true, false, emptyList(), null)
                // The app start and WorkManager may both ask within a moment. One failed try is enough then.
                if (log.error != null && now - (log.lastTryAt ?: 0L) in 0..PAUSE_MS) return Outcome(false, false, emptyList(), log.error)
            }
            val outcome = try {
                update(log, now)
            } catch (e: BadTimetable) {
                Log.w(Phone.TAG, "The new timetable was refused: ${e.message}")
                failed(log, now, "data")
            } catch (e: SiteError) {
                Log.w(Phone.TAG, "Timetable: HTTP ${e.status}")
                failed(log, now, "http " + e.status)
            } catch (e: IOException) {
                Log.w(Phone.TAG, "Timetable: ${e.message}")
                failed(log, now, "offline")
            } catch (e: RuntimeException) {
                Log.e(Phone.TAG, "Timetable", e)
                failed(log, now, "error")
            }
            return outcome
        }
    }

    private fun update(log: SyncLog, now: Long): Outcome {
        val old = Timetable.parse(store.get(Phone.TIMETABLE))
        val fresh = Phone.http.open(URL, TIMEOUT_MS, old?.takeIf { it.source == "web" }?.etag) { status, etag, body ->
            when {
                status == 304 -> null
                status == 200 && body != null -> TimetableFilter.read(body.bufferedReader(), Instant.ofEpochMilli(now).toString(), etag)
                else -> throw SiteError(status)
            }
        }
        if (fresh == null) {
            store.set(Phone.SYNC, log.ok(now, old?.etag, emptyList()).toJson())
            return Outcome(true, false, emptyList(), null)
        }
        val usual = Watches.morning(store)
        val changes = if (old == null || usual == null) emptyList() else TimetableDiff.of(old, fresh, usual.legs)
        if (!store.set(Phone.TIMETABLE, fresh.toJson())) throw IOException("The timetable could not be saved")
        store.set(Phone.SYNC, log.ok(now, fresh.etag, changes).toJson())
        Alarms.reschedule(context)
        if (usual != null && usual.alerts) TimetableDiff.alert(changes)?.let { Notifier.post(context, it, usual.vibrate) }
        return Outcome(true, true, changes, null)
    }

    private fun failed(log: SyncLog, now: Long, why: String): Outcome {
        store.set(Phone.SYNC, log.failed(now, why).toJson())
        return Outcome(false, false, emptyList(), why)
    }

    private class SiteError(val status: Int) : IOException("HTTP $status")

    companion object {
        const val URL = SafeHttp.SITE + "/data/trains.json"
        private const val TIMEOUT_MS = 60_000
        private const val PAUSE_MS = 60_000L
        private val LOCK = Any()
    }
}

/** Waits for internet, then updates. Tries again later when it fails: after 5, 10, 20... minutes. */
class SyncWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val outcome = TimetableSync(applicationContext).run(force = false)
        Events.send("timetable", outcome.toJson())
        return when {
            outcome.ok -> Result.success()
            runAttemptCount < MAX_TRIES -> Result.retry()
            else -> Result.failure()
        }
    }

    companion object {
        private const val NAME = "timetable"
        private const val MAX_TRIES = 9

        /** [restart]: a new day begins fresh, without the long waiting times of yesterday's failed tries. */
        fun enqueue(context: Context, restart: Boolean) {
            val request = OneTimeWorkRequest.Builder(SyncWorker::class.java)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 5L, TimeUnit.MINUTES)
                .build()
            val policy = if (restart) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP
            WorkManager.getInstance(context).enqueueUniqueWork(NAME, policy, request)
        }
    }
}
