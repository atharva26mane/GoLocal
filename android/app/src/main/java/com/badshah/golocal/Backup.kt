package com.badshah.golocal

import android.content.Context
import android.net.Uri
import android.util.Log
import com.badshah.golocal.logic.Json
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException

/** Writes and reads the backup at the place that he picked in Android's own file dialog. The page checks what is in it. */
internal object Backup {
    private const val MAX_BYTES = 8 * 1024 * 1024

    /** Waits here while the dialog is open: Android may stop the app in that time. */
    private fun draft(context: Context) = File(context.cacheDir, "backup.json")

    fun keep(context: Context, json: String) = draft(context).writeText(json, Charsets.UTF_8)

    /** The answer for the page. */
    fun write(context: Context, target: Uri?): String {
        val draft = draft(context)
        var error: String? = null
        try {
            if (target != null) {
                // "wt": without the t, a longer old file would keep its end.
                val out = context.contentResolver.openOutputStream(target, "wt") ?: throw IOException("No access")
                out.use { file -> draft.inputStream().use { it.copyTo(file) } }
            }
        } catch (e: IOException) {
            Log.w(Phone.TAG, "Backup not saved", e)
            error = "write"
        } catch (e: RuntimeException) {
            Log.w(Phone.TAG, "Backup not saved", e)
            error = "write"
        }
        draft.delete()
        return Json.write(linkedMapOf("ok" to (target != null && error == null), "error" to error))
    }

    fun read(context: Context, source: Uri?): String {
        if (source == null) return Json.write(linkedMapOf("ok" to false))
        return try {
            val bytes = ByteArrayOutputStream()
            val input = context.contentResolver.openInputStream(source) ?: throw IOException("No access")
            input.use {
                val part = ByteArray(16 * 1024)
                while (true) {
                    val n = it.read(part)
                    if (n < 0) break
                    bytes.write(part, 0, n)
                    if (bytes.size() > MAX_BYTES) throw IOException("Too big for a backup")
                }
            }
            Json.write(linkedMapOf("ok" to true, "text" to String(bytes.toByteArray(), Charsets.UTF_8)))
        } catch (e: IOException) {
            Log.w(Phone.TAG, "Backup not read", e)
            Json.write(linkedMapOf("ok" to false, "error" to "read"))
        } catch (e: RuntimeException) {
            Log.w(Phone.TAG, "Backup not read", e)
            Json.write(linkedMapOf("ok" to false, "error" to "read"))
        }
    }
}
