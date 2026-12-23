package com.badshah.golocal

import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import com.badshah.golocal.logic.Json
import com.badshah.golocal.logic.SafeHttp
import com.badshah.golocal.logic.Update
import com.badshah.golocal.logic.flag
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.time.LocalDateTime

/**
 * New versions of the app, only from the branch "release" of his own repository: when he taps Update, or by themselves
 * while the phone charges (UpdateJob). Android installs an update only when it has the same key as the app on the phone.
 */
internal object Updates {
    /** Not "update": that file belongs to the page. */
    private const val KEY = "update_file"
    /** The version that Android did not want to install without asking him. It waits for his tap. */
    private const val ASKS = "update_asks"
    private const val CHECK_MS = 15_000
    private const val LOAD_MS = 5 * 60_000
    private val agent = "GoLocal/${BuildConfig.VERSION_NAME} (Android)"
    private val list = SafeHttp(agent, 256L * 1024, "application/json", Update::isReleaseFile)
    private val files = SafeHttp(agent, Update.MAX_APK, "*/*", Update::isReleaseFile)

    private class Problem(val code: String, message: String) : IOException(message)

    private fun error(code: String) = Json.write(linkedMapOf("error" to code))

    private fun progress(percent: Int) = Events.send("update", Json.write(linkedMapOf("progress" to percent)))

    /** Asks for latest.json. The answer for the page. */
    fun check(context: Context): String {
        val reply = list.text(Update.LATEST, CHECK_MS)
        val update = if (reply.status == 200) Update.parse(reply.body) else null
        if (update == null) {
            return Json.write(linkedMapOf("available" to false, "error" to if (reply.status == 0) "offline" else "site"))
        }
        Phone.store(context).set(KEY, update.toJson())
        if (goesByItself(context, update)) UpdateJob.enqueue(context)
        return update.event(BuildConfig.VERSION_CODE.toLong())
    }

    private fun goesByItself(context: Context, update: Update): Boolean =
        update.isNewer(BuildConfig.VERSION_CODE.toLong()) && Json.obj(Phone.store(context).get("settings"))?.flag("autoUpdate") != false &&
            Phone.store(context).get(ASKS) != update.versionCode.toString() && context.packageManager.canRequestPackageInstalls()

    /** There is a new version, and nothing speaks against installing it now without him. */
    fun isWaiting(context: Context): Boolean = Update.parse(Phone.store(context).get(KEY))?.let { goesByItself(context, it) } == true

    /** Android wants his yes and he does not look at the app: not again by itself with this version. */
    fun mustAsk(context: Context) {
        val update = Update.parse(Phone.store(context).get(KEY)) ?: return
        Phone.store(context).set(ASKS, update.versionCode.toString())
    }

    /** Loads the file, checks it, and hands it to Android. Not on the main thread. [byItself]: he did not ask, so it stops when he opens the app. */
    @Synchronized
    fun install(context: Context, byItself: Boolean = false) {
        try {
            var update = Update.parse(Phone.store(context).get(KEY))
            if (update == null) {
                check(context)
                update = Update.parse(Phone.store(context).get(KEY))
            }
            if (update == null) throw Problem("offline", "Nothing to install")
            if (!update.isNewer(BuildConfig.VERSION_CODE.toLong())) throw Problem("site", "This version is installed already")
            val folder = File(context.cacheDir, "update")
            folder.deleteRecursively()
            if (!folder.mkdirs()) throw IOException("No space")
            val file = File(folder, "GoLocal.apk")
            progress(0)
            load(update, file, byItself)
            inspect(context, update, file)
            if (byItself && Events.onScreen) throw Problem("closed", "The app was opened")
            progress(100)
            handOver(context, file)
        } catch (e: Problem) {
            Log.w(Phone.TAG, "Update: ${e.message}")
            Events.send("update", error(e.code))
        } catch (e: IOException) {
            Log.w(Phone.TAG, "Update", e)
            Events.send("update", error("offline"))
        } catch (e: RuntimeException) {
            Log.e(Phone.TAG, "Update", e)
            Events.send("update", error("install"))
        }
    }

    private fun load(update: Update, file: File, byItself: Boolean) {
        val sum = MessageDigest.getInstance("SHA-256")
        val size = files.open(update.apk, LOAD_MS, null) { status, _, body ->
            if (status != 200 || body == null) throw Problem("site", "HTTP $status")
            var done = 0L
            var told = 0
            file.outputStream().use { out ->
                val part = ByteArray(64 * 1024)
                while (true) {
                    val n = body.read(part)
                    if (n < 0) break
                    // His download stops when he closes the app, the other one when he opens it.
                    if (Events.onScreen == byItself) throw Problem("closed", if (byItself) "The app was opened" else "The app was closed")
                    done += n
                    if (done > update.size) throw Problem("file", "Bigger than announced")
                    sum.update(part, 0, n)
                    out.write(part, 0, n)
                    val percent = (done * 99 / update.size).toInt()
                    if (percent >= told + 3) {
                        told = percent
                        progress(percent)
                    }
                }
            }
            done
        }
        val found = sum.digest().joinToString("") { (it.toInt() and 0xff).toString(16).padStart(2, '0') }
        if (size != update.size || found != update.sha256) throw Problem("file", "The file is not the announced one")
    }

    /** Our app, newer, and signed with the key of the installed app. Android checks the key again. */
    internal fun inspect(context: Context, update: Update, file: File) {
        val manager = context.packageManager
        val new = manager.getPackageArchiveInfo(file.path, PackageManager.GET_SIGNING_CERTIFICATES) ?: throw Problem("file", "Not an app")
        if (new.packageName != context.packageName) throw Problem("file", "Another app: ${new.packageName}")
        if (new.longVersionCode != update.versionCode) throw Problem("file", "Version ${new.longVersionCode} instead of ${update.versionCode}")
        val mine = keys(manager.getPackageInfo(context.packageName, PackageManager.GET_SIGNING_CERTIFICATES))
        val its = keys(new)
        if (mine.isNotEmpty() && its.isNotEmpty() && mine != its) throw Problem("key", "Signed with another key")
    }

    private fun keys(info: PackageInfo): Set<String> = info.signingInfo?.apkContentsSigners.orEmpty().map { it.toCharsString() }.toSet()

    internal fun handOver(context: Context, file: File) {
        val installer = context.packageManager.packageInstaller
        for (old in installer.mySessions) {
            try {
                installer.abandonSession(old.sessionId)
            } catch (e: SecurityException) {
                Log.w(Phone.TAG, "Old installation", e)
            }
        }
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(context.packageName)
        params.setSize(file.length())
        params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            session.openWrite("GoLocal.apk", 0, file.length()).use { out ->
                file.inputStream().use { it.copyTo(out) }
                session.fsync(out)
            }
            // Android fills in the result, so this one must be changeable. It can only reach our own receiver.
            val answer = PendingIntent.getBroadcast(
                context, id, Intent(context, InstallReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
            )
            session.commit(answer.intentSender)
        }
        file.delete()
    }
}

/**
 * Installs a new version that is known already, while the phone charges: that costs no battery. Not while he looks at the
 * app and not near a trip, because Android closes the app for it. Then Android tries again later.
 */
class UpdateJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        val app = applicationContext
        Phone.background.execute {
            var later = false
            try {
                if (Phone.isUnlocked(app) && Updates.isWaiting(app)) {
                    later = Events.onScreen || !Phone.engine(app).isQuiet(LocalDateTime.now())
                    if (!later) Updates.install(app, byItself = true)
                }
            } catch (e: Exception) {
                Log.e(Phone.TAG, "Update job", e)
            }
            jobFinished(params, later)
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean = true

    companion object {
        private const val ID = 7
        private const val AGAIN_MS = 30 * 60_000L

        fun enqueue(context: Context) {
            val jobs = context.getSystemService(JobScheduler::class.java)
            if (jobs.getPendingJob(ID) != null) return
            jobs.schedule(
                JobInfo.Builder(ID, ComponentName(context, UpdateJob::class.java))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setRequiresCharging(true)
                    .setBackoffCriteria(AGAIN_MS, JobInfo.BACKOFF_POLICY_LINEAR)
                    .build(),
            )
        }
    }
}

/** What Android says about the installation. When it wants his yes, its own screen asks for that. */
class InstallReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                if (!Events.onScreen) {
                    Updates.mustAsk(context)
                    return
                }
                val ask = question(intent) ?: return
                try {
                    context.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                } catch (e: RuntimeException) {
                    Log.e(Phone.TAG, "The installer could not be opened", e)
                    Events.send("update", Json.write(linkedMapOf("error" to "install")))
                }
            }
            // The new version is there. Android closes this one in a moment.
            PackageInstaller.STATUS_SUCCESS -> Unit
            else -> {
                Log.w(Phone.TAG, "Not installed: $status ${intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}")
                Events.send("update", Json.write(linkedMapOf("error" to if (status == PackageInstaller.STATUS_FAILURE_ABORTED) "cancelled" else "install")))
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun question(intent: Intent): Intent? =
        if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java) else intent.getParcelableExtra(Intent.EXTRA_INTENT)
}
