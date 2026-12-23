package com.badshah.golocal

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import androidx.annotation.RequiresApi
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.badshah.golocal.logic.Json
import com.badshah.golocal.logic.text
import java.io.ByteArrayInputStream

/**
 * One full-screen WebView with our own bundled page. The page comes out of the app itself
 * (https://appassets.androidplatform.net/assets/www/...); every other address is blocked.
 */
class MainActivity : Activity() {
    /** The page. Internal, so that the test on the emulator can look at it. */
    internal var page: WebView? = null
        private set

    private lateinit var root: FrameLayout
    private val ui = Handler(Looper.getMainLooper())
    private val listener: (String, String) -> Unit = { name, json -> ui.post { event(name, json) } }

    private var bars: Insets = Insets.NONE
    private var ready = false
    private var shown = false
    private val waiting = ArrayList<Pair<String, String>>()
    private var askedOutside = false
    private var askedAt = 0L
    private var askedByButton = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        edgeToEdge()
        root = FrameLayout(this)
        setContentView(root)
        paint(isDark())
        watchInsets()
        holdSplash()
        if (Build.VERSION.SDK_INT >= 33) Back33.register(this)
        Events.listen(listener)
        openPage()
        if (savedInstanceState == null) openScreen(intent)
        Phone.inBackground {
            // After a force stop all alarms are gone. Opening the app brings them back.
            Alarms.reschedule(applicationContext)
            SwitchWidget.refresh(applicationContext)
        }
    }

    override fun onStart() {
        super.onStart()
        page?.resumeTimers()
        updateTimetable()
    }

    override fun onResume() {
        super.onResume()
        Events.visible = true
        page?.onResume()
        event("resume", "")
        if (askedOutside) {
            askedOutside = false
            sendPermissions()
        }
    }

    override fun onPause() {
        Events.visible = false
        page?.onPause()
        super.onPause()
    }

    override fun onStop() {
        // No live requests from the page while nobody looks at it. The alarms take over.
        page?.pauseTimers()
        super.onStop()
    }

    override fun onDestroy() {
        Events.stop(listener)
        ui.removeCallbacksAndMessages(null)
        page?.let {
            root.removeView(it)
            it.resumeTimers()
            it.destroy()
        }
        page = null
        super.onDestroy()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        openScreen(intent)
    }

    // ---- the page ----

    @SuppressLint("SetJavaScriptEnabled")
    private fun openPage() {
        ready = false
        val view = WebView(this)
        view.setBackgroundColor(paper(isDark()))
        view.isVerticalScrollBarEnabled = false
        view.overScrollMode = View.OVER_SCROLL_NEVER
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setGeolocationEnabled(false)
            setSupportZoom(false)
        }
        CookieManager.getInstance().setAcceptCookie(false)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        view.webViewClient = Client(WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this)).build())
        view.addJavascriptInterface(Bridge(this), Bridge.NAME)
        // The edges of the screen are known before the page starts, so nothing jumps when it appears.
        bars = edgesNow()
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(view, insetsScript(), setOf(ORIGIN))
        }
        root.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        page = view
        view.loadUrl(START)
    }

    private inner class Client(private val assets: WebViewAssetLoader) : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            val scheme = request.url.scheme
            if (scheme == "data" || scheme == "blob") return null
            return assets.shouldInterceptRequest(request.url)
                ?: WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }

        /** True = do not go there. The page opens other sites with openUrl only. */
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
            !request.url.toString().startsWith("$ORIGIN/assets/www/")

        override fun onPageFinished(view: WebView, url: String) {
            js(insetsScript())
            // React draws in the moment after loading, and only then listens for events.
            ui.postDelayed({ shown = true }, 60)
            ui.postDelayed({ pageReady() }, 400)
        }

        /** The page process was stopped by Android (memory) or crashed: start again. The plan is saved, nothing is lost. */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            if (view === page) {
                page = null
                ready = false
                root.removeView(view)
                view.destroy()
                recreate()
            }
            return true
        }
    }

    private fun pageReady() {
        if (page == null || ready) return
        ready = true
        val list = ArrayList(waiting)
        waiting.clear()
        for ((name, json) in list) event(name, json)
        askNotificationsOnce()
    }

    private fun js(script: String, answer: ((String?) -> Unit)? = null) {
        val view = page ?: return
        view.evaluateJavascript(script) { answer?.invoke(it) }
    }

    /** window.__golocal.event(name, json). Kept until the page is there, except "resume", which it does not need then. */
    private fun event(name: String, json: String) {
        if (ready) {
            js("window.__golocal&&window.__golocal.event(${Json.quote(name)},${Json.quote(json)})")
        } else if (name != "resume") {
            waiting.add(name to json)
        }
    }

    /** The answer to httpGet. Called from a network thread. */
    internal fun answer(reqId: String, status: Int, body: String) {
        val script = "window.__golocal&&window.__golocal.http(${Json.quote(reqId)},$status,${Json.quote(body)})"
        ui.post { js(script) }
    }

    /** A tapped notification says which screen it wants. */
    private fun openScreen(intent: Intent?) {
        if (intent == null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        val screen = intent.getStringExtra(EXTRA_SCREEN) ?: return
        intent.removeExtra(EXTRA_SCREEN)
        if (screen == "choose" || screen == "main") event("open", Json.write(mapOf("screen" to screen)))
    }

    private fun updateTimetable() = Phone.inBackground {
        val sync = TimetableSync(applicationContext)
        if (sync.isDue()) {
            val outcome = sync.run(force = false)
            if (!outcome.ok) SyncWorker.enqueue(applicationContext, restart = false)
            Events.send("timetable", outcome.toJson())
        }
    }

    // ---- back ----

    internal fun back() {
        if (!ready) {
            leave()
            return
        }
        js("(function(){var g=window.__golocal;if(!g)return false;g.event('back','');return true})()") { if (it != "true") leave() }
    }

    internal fun leave() {
        moveTaskToBack(true)
    }

    @Deprecated("Only used below Android 13. Above, see Back33.")
    @SuppressLint("MissingSuperCall")
    override fun onBackPressed() = back()

    @RequiresApi(33)
    private object Back33 {
        fun register(activity: MainActivity) {
            activity.onBackInvokedDispatcher.registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                OnBackInvokedCallback { activity.back() },
            )
        }
    }

    // ---- look ----

    @Suppress("DEPRECATION")
    private fun edgeToEdge() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        window.isStatusBarContrastEnforced = false
        window.isNavigationBarContrastEnforced = false
        window.attributes = window.attributes.apply {
            layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
        }
    }

    /** His choice in Settings, else what the phone does. */
    private fun isDark(): Boolean = when (Json.obj(Phone.store(this).get("settings"))?.text("theme")) {
        "dark" -> true
        "light" -> false
        else -> resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    }

    private fun paper(dark: Boolean): Int = if (dark) PAPER_DARK else PAPER_LIGHT

    /** Icon colours of the system bars, and the colour behind the page. */
    internal fun paint(dark: Boolean) {
        val control = WindowCompat.getInsetsController(window, window.decorView)
        control.isAppearanceLightStatusBars = !dark
        control.isAppearanceLightNavigationBars = !dark
        root.setBackgroundColor(paper(dark))
        page?.setBackgroundColor(paper(dark))
    }

    private fun edgesNow(): Insets {
        val now = windowManager.currentWindowMetrics.windowInsets
        return WindowInsetsCompat.toWindowInsetsCompat(now).getInsets(EDGES)
    }

    private fun watchInsets() {
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, all ->
            val edges = all.getInsets(EDGES)
            val keyboard = all.getInsets(WindowInsetsCompat.Type.ime()).bottom
            val typing = keyboard > edges.bottom
            // While he types, the page ends above the keyboard.
            root.setPadding(0, 0, 0, if (typing) keyboard else 0)
            bars = if (typing) Insets.of(edges.left, edges.top, edges.right, 0) else edges
            js(insetsScript())
            WindowInsetsCompat.Builder(all).setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE).build()
        }
    }

    private fun insetsScript(): String {
        val density = resources.displayMetrics.density
        fun px(value: Int) = Math.round(value / density).toString() + "px"
        return "(function(){function f(){var e=document.documentElement;if(!e)return false;var s=e.style;" +
            "s.setProperty('--sat','${px(bars.top)}');s.setProperty('--sab','${px(bars.bottom)}');" +
            "s.setProperty('--sal','${px(bars.left)}');s.setProperty('--sar','${px(bars.right)}');return true}" +
            "if(!f())document.addEventListener('DOMContentLoaded',f)})()"
    }

    /** The splash stays until the page is there, but never longer than 1.5 seconds. */
    private fun holdSplash() {
        val end = SystemClock.uptimeMillis() + 1_500
        root.viewTreeObserver.addOnPreDrawListener(object : ViewTreeObserver.OnPreDrawListener {
            override fun onPreDraw(): Boolean {
                if (!shown && SystemClock.uptimeMillis() < end) return false
                root.viewTreeObserver.removeOnPreDrawListener(this)
                return true
            }
        })
    }

    // ---- permissions and other apps ----

    private fun sendPermissions() = event("permissions", Bridge.permissions(this))

    /** The app is of little use without alerts, so it asks by itself, one time. */
    private fun askNotificationsOnce() {
        val store = Phone.store(this)
        if (Build.VERSION.SDK_INT < 33 || mayNotify() || store.get(Phone.ASKED) != null) return
        store.set(Phone.ASKED, "true")
        askNotifications(false)
    }

    @RequiresApi(33)
    private fun mayNotify() = checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    @RequiresApi(33)
    private fun askNotifications(byButton: Boolean) {
        askedAt = SystemClock.uptimeMillis()
        askedByButton = byButton
        requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), ASK_NOTIFICATIONS)
    }

    internal fun ask(which: String) {
        val self = Uri.parse("package:$packageName")
        when (which) {
            "notifications" -> if (Build.VERSION.SDK_INT >= 33 && !mayNotify()) askNotifications(true) else notificationSettings()
            "exactAlarms" -> if (Build.VERSION.SDK_INT < 33) settings(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, self)) else sendPermissions()
            "battery" -> settings(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, self))
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != ASK_NOTIFICATIONS) return
        // After two times "no" Android answers at once, without showing the question. Only its settings help then.
        val refused = grantResults.isNotEmpty() && grantResults[0] != PackageManager.PERMISSION_GRANTED
        if (refused && askedByButton && SystemClock.uptimeMillis() - askedAt < 500) notificationSettings()
        sendPermissions()
    }

    private fun notificationSettings() =
        settings(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))

    private fun settings(intent: Intent) {
        askedOutside = true
        try {
            startActivity(intent)
        } catch (e: ActivityNotFoundException) {
            askedOutside = false
            sendPermissions()
        }
    }

    /** Google Maps or the browser. Only https addresses. */
    internal fun openOutside(url: String) {
        val address = Uri.parse(url)
        if (address.scheme != "https" || address.host.isNullOrEmpty()) return
        try {
            startActivity(Intent(Intent.ACTION_VIEW, address).addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (e: ActivityNotFoundException) {
            // No browser and no Maps on this phone. Nothing sensible to do.
        }
    }

    companion object {
        const val ACTION_OPEN = "com.badshah.golocal.OPEN"
        const val EXTRA_SCREEN = "screen"
        private const val ORIGIN = "https://appassets.androidplatform.net"
        private const val START = "$ORIGIN/assets/www/index.html"
        private const val ASK_NOTIFICATIONS = 7
        private const val PAPER_LIGHT = 0xFFEDF3F2.toInt()
        private const val PAPER_DARK = 0xFF0C1716.toInt()
        private val EDGES = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
    }
}
