package com.badshah.golocal

import android.content.Context
import android.os.SystemClock
import com.badshah.golocal.logic.Alert
import com.badshah.golocal.logic.AlertState
import com.badshah.golocal.logic.HttpReply
import com.badshah.golocal.logic.LegToday
import com.badshah.golocal.logic.LiveReport
import com.badshah.golocal.logic.SafeHttp
import com.badshah.golocal.logic.WatchEngine
import com.badshah.golocal.logic.Watches
import java.net.URLEncoder
import java.time.Clock
import java.time.Duration
import java.time.LocalDateTime
import java.util.concurrent.Callable
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/**
 * What happens when an alarm rings. The receivers call it with the real clock and the real site; the test on the
 * emulator calls the same code with its own clock and its own live answers.
 */
internal class AlertRunner(
    private val context: Context,
    private val clock: Clock = Clock.systemDefaultZone(),
    private val live: (List<LegToday>) -> Map<String, LiveReport> = LiveFetcher::fetch,
    private val schedule: (Duration) -> Unit = { Alarms.reschedule(context, it) },
) {
    private val store = Phone.store(context)

    fun leave(): List<Alert> {
        val said = step { engine, now, state -> engine.leave(now, state) }
        schedule(Duration.ZERO)
        return said
    }

    fun check(): List<Alert> {
        // First of all the next alarm, in case Android stops the app during the network part.
        schedule(MARGIN)
        // While he looks at the app, the web part asks the site itself and shows a late train on the screen.
        if (Events.visible) return emptyList()
        val now = LocalDateTime.now(clock)
        val targets = Watches.engine(store).targets(now, AlertState.parse(store.get(Phone.ALERT_STATE), now.toLocalDate()))
        if (targets.isEmpty()) return emptyList()
        val reports = live(targets)
        // The plan is read again: he may have picked another train in the meantime.
        val said = step { engine, at, state -> engine.late(at, clock.millis(), state, reports) }
        schedule(MARGIN)
        return said
    }

    /** Midnight and 6:02. */
    fun day() {
        SwitchWidget.refresh(context)
        if (TimetableSync(context).isDue()) SyncWorker.enqueue(context, restart = true)
        schedule(Duration.ZERO)
    }

    /** The leave alarm. Also phone restarted, app updated, clock or time zone changed: rings an alert that was missed. */
    fun systemChange() {
        leave()
        SwitchWidget.refresh(context)
        if (TimetableSync(context).isDue()) SyncWorker.enqueue(context, restart = false)
    }

    private fun step(decide: (WatchEngine, LocalDateTime, AlertState) -> WatchEngine.Outcome): List<Alert> = synchronized(LOCK) {
        val now = LocalDateTime.now(clock)
        val engine = Watches.engine(store)
        val before = AlertState.parse(store.get(Phone.ALERT_STATE), now.toLocalDate())
        val outcome = decide(engine, now, before)
        if (outcome.state != before) store.set(Phone.ALERT_STATE, outcome.state.toJson())
        val vibrate = engine.planFor(now.toLocalDate())?.vibrate != false
        for (alert in outcome.alerts) Notifier.post(context, alert, vibrate)
        outcome.alerts
    }

    private companion object {
        val LOCK = Any()
        val MARGIN: Duration = Duration.ofSeconds(60)
    }
}

/** Asks the site about a few trains at the same time, and is always back within nine seconds. */
internal object LiveFetcher {
    private const val LIMIT_MS = 9_000L
    private const val ONE_MS = 8_000

    fun url(train: String, line: String): String =
        SafeHttp.SITE + "/api/live?train=" + URLEncoder.encode(train, "UTF-8") + "&line=" + URLEncoder.encode(line, "UTF-8")

    fun fetch(legs: List<LegToday>): Map<String, LiveReport> {
        val end = SystemClock.elapsedRealtime() + LIMIT_MS
        val jobs = legs.map { leg -> leg to Phone.background.submit(Callable { Phone.http.text(url(leg.tripId, leg.line), ONE_MS) }) }
        val out = HashMap<String, LiveReport>()
        for ((leg, job) in jobs) {
            val reply = try {
                job.get((end - SystemClock.elapsedRealtime()).coerceAtLeast(0L), TimeUnit.MILLISECONDS)
            } catch (e: TimeoutException) {
                job.cancel(true)
                HttpReply(0, "", null)
            } catch (e: ExecutionException) {
                HttpReply(0, "", null)
            }
            out[leg.tripId] = LiveReport.parse(leg.tripId, reply.status, reply.body, System.currentTimeMillis())
        }
        return out
    }
}
