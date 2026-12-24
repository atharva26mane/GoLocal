package com.badshah.golocal

import android.content.Context
import android.net.Uri
import android.os.SystemClock
import com.badshah.golocal.logic.Alert
import com.badshah.golocal.logic.AlertState
import com.badshah.golocal.logic.Answers
import com.badshah.golocal.logic.Ask
import com.badshah.golocal.logic.Fix
import com.badshah.golocal.logic.Health
import com.badshah.golocal.logic.HttpReply
import com.badshah.golocal.logic.LineInfo
import com.badshah.golocal.logic.LiveReport
import com.badshah.golocal.logic.Places
import com.badshah.golocal.logic.Reminder
import com.badshah.golocal.logic.Reply
import com.badshah.golocal.logic.SafeHttp
import com.badshah.golocal.logic.StepChange
import com.badshah.golocal.logic.Tap
import com.badshah.golocal.logic.TrainRef
import com.badshah.golocal.logic.Wake
import com.badshah.golocal.logic.WatchEngine
import java.io.IOException
import java.net.URLEncoder
import java.time.Clock
import java.time.LocalDate
import java.time.LocalDateTime
import java.util.concurrent.Callable
import java.util.concurrent.ExecutionException
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/**
 * What happens when an alarm rings. The receivers call it with the real clock and the real site; the test on the
 * emulator calls the same code with its own clock and its own answers. All decisions are in logic/Engine.kt.
 */
internal class AlertRunner(
    private val context: Context,
    private val clock: Clock = Clock.systemDefaultZone(),
    private val outside: (Ask) -> Answers = { Outside.ask(context, it, Outside.LIMIT_MS) },
    private val schedule: () -> Unit = { Alarms.reschedule(context) },
) {
    private val store = Phone.store(context)

    private fun now(): LocalDateTime = LocalDateTime.now(clock)

    /** One wake-up inside a window. It does everything that is due: alerts, lock-screen step, one round of questions. */
    fun wake(): List<Alert> {
        val began = SystemClock.elapsedRealtime()
        val before = state()
        val said = ArrayList(speak())
        val visible = Events.visible
        // While he looks at the app, the page asks the site itself and shows a late train on the screen.
        val ask = change { engine, now, s -> if (visible) Ask(false, emptyList(), emptyList(), null) to engine.looked(now, s) else engine.ask(now, clock.millis(), s) }
        step()
        // The next alarm comes before the network, in case Android stops the app during that part.
        schedule()
        if (!ask.isNothing) {
            said.addAll(hear(ask, outside(ask)))
            step()
            schedule()
        }
        val after = state()
        val why = when {
            after.leaveDone && !before.leaveDone -> Wake.LEAVE
            after.lastCallDone && !before.lastCallDone -> Wake.LAST_CALL
            ask.place != null -> Wake.PLACE
            ask.requests > 0 -> Wake.CHECK
            else -> Wake.STEP
        }
        WakeLog.add(context, why, ask.requests, began)
        return said
    }

    /** Leave alert and last call, when it is the time for them. */
    private fun speak(): List<Alert> = post(change { engine, now, s -> engine.speak(now, s).let { it.alerts to it.state } })

    private fun hear(ask: Ask, answers: Answers): List<Alert> {
        val alerts = change { engine, now, s ->
            val out = engine.hear(now, clock.millis(), s, ask, answers, Places.parse(store.get(Places.KEY)))
            out.place?.let { store.set(Places.KEY, Places.add(store.get(Places.KEY), it)) }
            out.alerts to out.state
        }
        if (answers.live.isNotEmpty()) store.set(Health.KEY, Health.parse(store.get(Health.KEY)).after(now().toLocalDate(), answers.live.values).toJson())
        return post(alerts)
    }

    private fun post(alerts: List<Alert>): List<Alert> {
        if (alerts.isNotEmpty()) {
            val engine = Phone.engine(context)
            for (alert in alerts) Notifier.post(context, alert, engine.voice(alert.kind))
        }
        return alerts
    }

    /**
     * Brings the lock-screen step and the widget up to date. The widget is drawn again only when its step
     * is another one. All under the lock: a button and an alarm in the same second must not leave the older step on the screen.
     */
    private fun step() = synchronized(LOCK) {
        val hasWidget = SwitchWidget.isThere(context)
        val (step, note, isNew) = change { engine, now, s ->
            val (step, after) = engine.stepChange(now, clock.millis(), s, Notifier.stepIsThere(context))
            val note = if (hasWidget) engine.note(now, clock.millis(), after) else null
            Triple(step, note, note?.key != after.widgetShown) to after.copy(widgetShown = note?.key)
        }
        when (step) {
            is StepChange.Show -> Notifier.showStep(context, step.note, now().toLocalDate(), clock.zone)
            StepChange.Remove -> Notifier.removeStep(context)
            StepChange.Keep -> Unit
        }
        if (hasWidget && isNew) SwitchWidget.show(context, note)
    }

    /** A new day, or a step that no other alarm brought. */
    fun widget() {
        step()
        SwitchWidget.refresh(context)
        schedule()
    }

    /** Phone restarted, app updated, or time zone changed. */
    fun restarted() {
        val began = SystemClock.elapsedRealtime()
        // A restart takes all notifications away. That is not him swiping.
        change { _, _, s -> Unit to s.copy(stepShown = null) }
        speak()
        step()
        schedule()
        val now = now()
        val sync = TimetableSync(context)
        if (now.hour >= 6 && sync.isDue() && Phone.engine(context).isOn(now.toLocalDate())) SyncJob.enqueue(context)
        WakeLog.add(context, Wake.BOOT, 0, began)
    }

    /** The plan, the switch of today or the calendar changed. */
    fun planChanged() {
        // The page has all answers of the buttons, and its plan says what counts now.
        if (Phone.taps(context).isEmpty()) change { engine, now, s -> Unit to engine.handedOver(now, s) }
        for (what in change { engine, now, s -> engine.settled(now, s) to s }) Notifier.answered(context, what)
        if (Events.visible) change { engine, now, s -> Unit to engine.looked(now, s) }
        step()
        schedule()
    }

    /** He opened the app, so he has seen everything. */
    fun opened() {
        Notifier.seen(context)
        change { engine, now, s -> Unit to engine.looked(now, engine.answered(now, s)) }
        step()
        schedule()
    }

    /** He put the app away: the closed app takes over, a few minutes later. */
    fun closed() {
        change { engine, now, s -> Unit to engine.looked(now, s) }
        schedule()
    }

    /** The page got a live report. The closed app then knows the delay without asking again. */
    fun pageHeard(url: String, reply: HttpReply) {
        val address = Uri.parse(url)
        if (address.path != "/api/live") return
        val train = address.getQueryParameter("train") ?: return
        val report = LiveReport.parse(train, reply.status, reply.body, clock.millis())
        if (report.delay == null) return
        val moved = change { engine, now, s -> engine.pageHeard(now, s, train, report).let { (it.seen[train]?.delay != s.seen[train]?.delay) to it } }
        if (!moved) return
        step()
        schedule()
    }

    /**
     * He stopped the trip in the app: every notification about it goes, and nothing he said or heard today counts for the
     * next one. When he starts again it can ring for that one.
     */
    fun forgetTrip() {
        Notifier.clearTrip(context)
        change { engine, now, s -> Unit to engine.forgotten(now, s) }
        step()
        schedule()
    }

    /** "I left" in the app. The page keeps it with the trip, so it can also be taken back there. */
    fun leftHome() {
        change { engine, now, s -> Unit to engine.told(now, s, Tap.LEFT, null) }
        Notifier.cancel(context, Notifier.ID_LEAVE)
        step()
        schedule()
    }

    /**
     * A button that he pressed outside the app: in an alert, on the lock-screen step or on the widget. It is saved for the
     * page first. [from]: where the button was.
     */
    fun told(what: String, tripId: String?, from: Int) {
        if (what !in Tap.ALL) return
        val now = now()
        val saved = Phone.taps(context).add(Tap(now.toLocalDate(), now.hour * 60 + now.minute, what, tripId))
        val reply = change { engine, at, s -> engine.reply(at, what, tripId) to engine.told(at, s, what, tripId) }
        Notifier.answered(context, what)
        if (!saved) {
            Notifier.reply(context, Reply("Not saved", "The phone is full. Please tap it again in GoLocal.", true))
        } else if (reply.stays || (from != Notifier.ID_STEP && from != Notifier.ID_WIDGET)) {
            // The step and the widget show by themselves that it went on.
            Notifier.reply(context, reply)
        }
        step()
        schedule()
        // He pressed it while the app is open: the page takes it over now and not only the next time.
        if (Events.visible) Events.send("resume", "")
    }

    /** The button "I'm on it". */
    fun onIt(tripId: String) {
        Places.answered(store.get(Places.KEY), now().toLocalDate(), tripId, Places.ON)?.let { store.set(Places.KEY, it) }
        change { engine, _, s -> Unit to engine.onIt(s, tripId) }
        Notifier.cancel(context, Notifier.ID_PLACE)
        step()
        schedule()
    }

    fun remind(): Alert? {
        val began = SystemClock.elapsedRealtime()
        val engine = Phone.engine(context)
        val alert = engine.reminderDue(now())
        // One time only. The bell in the list goes out with it.
        store.remove(Reminder.KEY)
        if (alert != null) Notifier.post(context, alert, engine.voice(alert.kind))
        schedule()
        WakeLog.add(context, Wake.REMINDER, 0, began)
        return alert
    }

    /** 6:02 on a day that is on. */
    fun day() {
        val began = SystemClock.elapsedRealtime()
        schedule()
        val sync = TimetableSync(context)
        if (!sync.isDue()) return
        // At once, because Android lets an alarm use the internet for a moment even in deep sleep. A job would wait.
        val outcome = sync.run(force = false, timeoutMs = Outside.DAY_LIMIT_MS)
        if (outcome.ok) Updates.check(context) else SyncJob.enqueue(context)
        WakeLog.add(context, Wake.DAY, if (outcome.ok) 2 else 1, began)
    }

    private fun state(): AlertState = AlertState.parse(store.get(Phone.ALERT_STATE), now().toLocalDate())

    /** Reads the state, lets the engine decide, and saves the state again. One at a time. */
    private fun <T> change(decide: (WatchEngine, LocalDateTime, AlertState) -> Pair<T, AlertState>): T = synchronized(LOCK) {
        val now = now()
        val before = state()
        val (result, after) = decide(Phone.engine(context), now, before)
        if (after != before) store.set(Phone.ALERT_STATE, after.toJson())
        result
    }

    private companion object {
        val LOCK = Any()
    }
}

/** Asks the site and the phone's location, everything at the same time, and is always back in time. */
internal object Outside {
    const val LIMIT_MS = 9_000L

    /** The leave alert is a broadcast that Android wants back within ten seconds. */
    const val SHORT_LIMIT_MS = 6_500L
    const val DAY_LIMIT_MS = 25_000
    private val news = SafeHttp("GoLocal/${BuildConfig.VERSION_NAME} (Android)", 3L * 1024 * 1024)

    fun url(train: String, line: String): String =
        SafeHttp.SITE + "/api/live?train=" + URLEncoder.encode(train, "UTF-8") + "&line=" + URLEncoder.encode(line, "UTF-8")

    fun ask(context: Context, ask: Ask, limitMs: Long): Answers {
        val end = SystemClock.elapsedRealtime() + limitMs
        val one = (limitMs - 500L).toInt()
        val today = LocalDate.now()
        val line: Future<LineInfo?>? = if (ask.line) Phone.background.submit(Callable { line(one, today) }) else null
        val place: Future<Fix?>? = if (ask.place != null) Phone.background.submit(Callable { Place.fix(context) }) else null
        val live = live(ask.trains, one, end)
        return Answers(live, line?.let { wait(it, end) }, place?.let { wait(it, end + 1_500L) })
    }

    private fun live(trains: List<TrainRef>, oneMs: Int, end: Long): Map<String, LiveReport> {
        val jobs = trains.map { train -> train to Phone.background.submit(Callable { Phone.http.text(url(train.tripId, train.line), oneMs) }) }
        return jobs.associate { (train, job) ->
            val reply = wait(job, end) ?: HttpReply(0, "", null)
            train.tripId to LiveReport.parse(train.tripId, reply.status, reply.body, System.currentTimeMillis())
        }
    }

    /** Read piece by piece while it comes in: the answer can have 400 KB, and only a few lines of it matter. */
    fun line(timeoutMs: Int, today: LocalDate): LineInfo? = try {
        news.open(LineInfo.URL, timeoutMs, null) { status, _, body ->
            if (status in 200..299 && body != null) LineInfo.read(body.bufferedReader(), System.currentTimeMillis(), today) else null
        }
    } catch (e: IOException) {
        null
    } catch (e: RuntimeException) {
        null
    }

    private fun <T> wait(job: Future<T>, end: Long): T? = try {
        job.get((end - SystemClock.elapsedRealtime()).coerceAtLeast(0L), TimeUnit.MILLISECONDS)
    } catch (e: TimeoutException) {
        job.cancel(true)
        null
    } catch (e: ExecutionException) {
        null
    }
}
