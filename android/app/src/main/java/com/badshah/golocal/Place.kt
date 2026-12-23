package com.badshah.golocal

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.location.LocationRequest
import android.os.CancellationSignal
import android.os.SystemClock
import android.util.Log
import com.badshah.golocal.logic.Fix
import com.badshah.golocal.logic.Json
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/** One position, only when he allowed it and only for the one question. Nothing is kept and nothing is sent. */
internal object Place {
    private const val WAIT_MS = 10_000L
    private const val MAX_AGE_NS = 60_000_000_000L

    private fun has(context: Context, permission: String) = context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    /** Only the exact position can tell one station from the next. "Approximate" is several kilometres wide. */
    fun mayOpen(context: Context): Boolean = has(context, Manifest.permission.ACCESS_FINE_LOCATION)

    fun mayAlways(context: Context): Boolean = mayOpen(context) && has(context, Manifest.permission.ACCESS_BACKGROUND_LOCATION)

    /** off, open or always */
    fun permission(context: Context): String = if (mayAlways(context)) "always" else if (mayOpen(context)) "open" else "off"

    /** Waits up to ten seconds, so never on the main thread. Null: no position. */
    fun find(context: Context): Location? {
        if (!mayOpen(context)) return null
        val manager = context.getSystemService(LocationManager::class.java)
        if (!manager.isLocationEnabled) return null
        val provider = listOf(LocationManager.FUSED_PROVIDER, LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER)
            .firstOrNull { manager.hasProvider(it) && manager.isProviderEnabled(it) } ?: return null
        val cancel = CancellationSignal()
        try {
            manager.getLastKnownLocation(provider)?.let { if (SystemClock.elapsedRealtimeNanos() - it.elapsedRealtimeNanos <= MAX_AGE_NS) return it }
            val answer = AtomicReference<Location?>()
            val done = CountDownLatch(1)
            val request = LocationRequest.Builder(0L).setQuality(LocationRequest.QUALITY_BALANCED_POWER_ACCURACY).setDurationMillis(WAIT_MS).build()
            manager.getCurrentLocation(provider, request, cancel, Phone.background) { location: Location? ->
                answer.set(location)
                done.countDown()
            }
            if (!done.await(WAIT_MS, TimeUnit.MILLISECONDS)) cancel.cancel()
            return answer.get()
        } catch (e: SecurityException) {
            Log.w(Phone.TAG, "No permission for the location", e)
        } catch (e: RuntimeException) {
            Log.w(Phone.TAG, "No location", e)
        }
        return null
    }

    fun fix(context: Context): Fix? = find(context)?.let { Fix(it.latitude, it.longitude, if (it.hasAccuracy()) it.accuracy.toDouble() else null) }

    /** The answer for the page (locate in bridge.ts). */
    fun json(context: Context): String {
        fun no(why: String) = Json.write(linkedMapOf("ok" to false, "why" to why))
        if (!mayOpen(context)) return no("denied")
        if (!context.getSystemService(LocationManager::class.java).isLocationEnabled) return no("off")
        val here = find(context) ?: return no("timeout")
        return Json.write(
            linkedMapOf(
                "ok" to true, "lat" to here.latitude, "lng" to here.longitude,
                "acc" to if (here.hasAccuracy()) here.accuracy.toDouble() else null, "at" to here.time,
            ),
        )
    }
}
