package com.badshah.golocal

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.PersistableBundle
import android.os.SystemClock
import android.util.Log
import com.badshah.golocal.logic.BadTimetable
import com.badshah.golocal.logic.Json
import com.badshah.golocal.logic.SafeHttp
import com.badshah.golocal.logic.SyncDue
import com.badshah.golocal.logic.SyncLog
import com.badshah.golocal.logic.Timetable
import com.badshah.golocal.logic.TimetableDiff
import com.badshah.golocal.logic.TimetableFilter
import com.badshah.golocal.logic.TrainChange
import com.badshah.golocal.logic.Wake
import java.io.IOException
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId

/** Fetches the Mumbai timetable, keeps his trains, and tells him when his usual ones moved. */
internal class TimetableSync(private val context: Context) {
    class Outcome(val ok: Boolean, val updated: Boolean, val changes: List<TrainChange>, val error: String?) {
        fun toJson(): String = Json.write(
            linkedMapOf("ok" to ok, "updated" to updated, "changes" to changes.map { it.toMap() }, "error" to error),
        )
    }

    private val store = Phone.store(context)

    fun isDue(): Boolean = isDue(SyncLog.parse(store.get(Phone.SYNC)))

    fun lastOk(): LocalDateTime? = lastOk(SyncLog.parse(store.get(Phone.SYNC)))

    private fun lastOk(log: SyncLog) = log.lastOkAt?.let { LocalDateTime.ofInstant(Instant.ofEpochMilli(it), ZoneId.systemDefault()) }

    private fun isDue(log: SyncLog): Boolean = SyncDue.isDue(lastOk(log), LocalDateTime.now())

    /** Without [force] it does nothing when today's update (from 6:00) is already here. Never runs twice at a time. */
    fun run(force: Boolean, timeoutMs: Int = TIMEOUT_MS): Outcome {
        synchronized(LOCK) {
            val log = SyncLog.parse(store.get(Phone.SYNC))
            val now = System.currentTimeMillis()
            if (!force) {
                if (!isDue(log)) return Outcome(true, false, emptyList(), null)
                // The app start and the job may both ask within a moment. One failed try is enough then.
                if (log.error != null && now - (log.lastTryAt ?: 0L) in 0..PAUSE_MS) return Outcome(false, false, emptyList(), log.error)
            }
            val outcome = try {
                update(log, now, timeoutMs)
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

    private fun update(log: SyncLog, now: Long, timeoutMs: Int): Outcome {
        val old = Phone.table(context)
        val fresh = Phone.http.open(URL, timeoutMs, old?.takeIf { it.source == "web" }?.etag) { status, etag, body ->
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
        val engine = Phone.engine(context)
        val changes = if (old == null) emptyList() else TimetableDiff.of(old, fresh, engine.routine.legs)
        if (!store.set(Phone.TIMETABLE, fresh.toJson())) throw IOException("The timetable could not be saved")
        store.set(Phone.SYNC, log.ok(now, fresh.etag, changes).toJson())
        Alarms.reschedule(context)
        if (engine.alerts) TimetableDiff.alert(changes)?.let { Notifier.post(context, it, engine.voice(it.kind)) }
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

/**
 * Waits for internet, then updates. Only for a day that is on, and at most three times: after that the app stays
 * asleep until he opens it or until the next morning. Android's own job service is used without a library, so an
 * alarm does not have to start one.
 */
class SyncJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        val app = applicationContext
        Phone.background.execute {
            var again = false
            try {
                if (Phone.isUnlocked(app) && Phone.engine(app).isOn(LocalDate.now())) {
                    val began = SystemClock.elapsedRealtime()
                    val outcome = TimetableSync(app).run(force = false)
                    if (outcome.ok) Updates.check(app)
                    WakeLog.add(app, Wake.DAY, if (outcome.ok) 2 else 1, began)
                    Events.send("timetable", outcome.toJson())
                    again = !outcome.ok
                }
            } catch (e: Exception) {
                Log.e(Phone.TAG, "Timetable job", e)
            }
            jobFinished(params, false)
            val tries = params.extras.getInt(TRIES, 1)
            if (again && tries < MAX_TRIES) enqueue(app, tries + 1)
        }
        return true
    }

    /** The internet went away: Android starts it again when it is back. */
    override fun onStopJob(params: JobParameters): Boolean = true

    companion object {
        private const val ID = 6
        private const val TRIES = "tries"
        private const val MAX_TRIES = 3
        private const val PAUSE_MS = 5 * 60_000L

        fun enqueue(context: Context, tries: Int = 1) {
            val job = JobInfo.Builder(ID, ComponentName(context, SyncJob::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setExtras(PersistableBundle().apply { putInt(TRIES, tries) })
            if (tries > 1) job.setMinimumLatency(PAUSE_MS * (tries - 1))
            context.getSystemService(JobScheduler::class.java).schedule(job.build())
        }

        fun cancel(context: Context) = context.getSystemService(JobScheduler::class.java).cancel(ID)
    }
}
