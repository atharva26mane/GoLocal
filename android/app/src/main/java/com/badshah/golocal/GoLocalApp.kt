package com.badshah.golocal

import android.app.Application
import android.app.job.JobScheduler
import android.content.Context
import android.os.SystemClock
import android.os.UserManager
import android.util.Log
import com.badshah.golocal.logic.KvStore
import com.badshah.golocal.logic.SafeHttp
import com.badshah.golocal.logic.TapBox
import com.badshah.golocal.logic.Timetable
import com.badshah.golocal.logic.Wake
import com.badshah.golocal.logic.WatchEngine
import com.badshah.golocal.logic.Watches
import java.io.File
import java.io.IOException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

class GoLocalApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Notifier.createChannels(this)
        // Before the first unlock after a restart the saved files cannot be read. See LockedReceiver.
        if (!Phone.isUnlocked(this)) return
        Phone.seedTimetable(this)
        if (Notifier.hasOldChannels(this) && Watches.hasSounds(Phone.store(this))) Notifier.dropOldChannels(this)
    }
}

/** The things that every part of the app shares. */
internal object Phone {
    const val TAG = "GoLocal"
    const val TIMETABLE = "timetable"
    const val TODAY = "today"
    const val SYNC = "sync"
    const val ALERT_STATE = "alert_state"
    const val ALARMS = "alarms"
    const val ASKED = "asked_notifications"
    private const val SEED_VERSION = "seed_version"

    val background: ExecutorService = Executors.newCachedThreadPool()

    /** His buttons, one after the other, so that two fast taps keep their order. */
    val buttons: ExecutorService = Executors.newSingleThreadExecutor()
    val http = SafeHttp("GoLocal/${BuildConfig.VERSION_NAME} (Android)")

    @Volatile
    private var files: KvStore? = null

    fun store(context: Context): KvStore = files ?: synchronized(this) {
        files ?: KvStore(File(context.applicationContext.filesDir, "kv")).also { files = it }
    }

    @Volatile
    private var box: TapBox? = null

    /** The answers of the buttons. Only one of these may exist, see [TapBox]. */
    fun taps(context: Context): TapBox = box ?: store(context).let { store -> synchronized(this) { box ?: TapBox(store).also { box = it } } }

    private class Table(val stamp: Long, val table: Timetable?)

    @Volatile
    private var table: Table? = null

    /** The stored timetable. Read once and kept, because one wake-up looks into it several times. */
    fun table(context: Context): Timetable? {
        val store = store(context)
        val stamp = store.stamp(TIMETABLE)
        table?.let { if (it.stamp == stamp) return it.table }
        return Timetable.parse(store.get(TIMETABLE)).also { table = Table(stamp, it) }
    }

    /** The decisions, with everything that is stored now. */
    fun engine(context: Context): WatchEngine = Watches.engine(store(context), Place.mayAlways(context), table(context))

    fun isUnlocked(context: Context): Boolean = context.getSystemService(UserManager::class.java).isUserUnlocked

    /** Runs on another thread. A mistake in there is written to the log and does not close the app. */
    fun inBackground(work: () -> Unit) {
        background.execute {
            try {
                work()
            } catch (e: Exception) {
                Log.e(TAG, "Background work failed", e)
            }
        }
    }

    /** The first start works without internet. A new app version may also bring a newer timetable along. */
    fun seedTimetable(context: Context) {
        val store = store(context)
        val version = BuildConfig.VERSION_CODE.toString()
        if (store.get(SEED_VERSION) == version && store.has(TIMETABLE)) return
        // Version 1 left jobs of a library behind that is not in the app any more.
        context.getSystemService(JobScheduler::class.java).cancelAll()
        val text = try {
            context.assets.open("seed.json").use { it.readBytes().toString(Charsets.UTF_8) }
        } catch (e: IOException) {
            Log.e(TAG, "No bundled timetable", e)
            return
        }
        val shipped = Timetable.parse(text)
        if (shipped != null && Timetable.isNewer(shipped, Timetable.parse(store.get(TIMETABLE)))) store.set(TIMETABLE, text)
        store.set(SEED_VERSION, version)
    }
}

/** Messages to the web part (window.__golocal.event). They go nowhere while the app is closed. */
internal object Events {
    /** True while he is looking at the app. */
    @Volatile
    var visible = false

    /** True while the app is on the screen at all, also behind a question of Android. */
    @Volatile
    var onScreen = false

    @Volatile
    private var listener: ((String, String) -> Unit)? = null

    fun listen(target: (String, String) -> Unit) {
        listener = target
    }

    fun stop(target: (String, String) -> Unit) {
        if (listener === target) listener = null
    }

    fun send(name: String, json: String) {
        listener?.invoke(name, json)
    }
}

/** The list on Settings > Battery. */
internal object WakeLog {
    /** Not while he looks at the app: that is no wake-up. [began]: SystemClock.elapsedRealtime() */
    fun add(context: Context, why: String, net: Int, began: Long) {
        if (Events.visible) return
        val ms = SystemClock.elapsedRealtime() - began
        val store = Phone.store(context)
        synchronized(this) { store.set(Wake.KEY, Wake.add(store.get(Wake.KEY), Wake(System.currentTimeMillis() - ms, why, net, ms))) }
    }
}
