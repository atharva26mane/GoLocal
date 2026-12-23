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

    fun has(key: String): Boolean = file(key)?.exists() == true

    /** Changes whenever the file is written again. 0: there is no such file. */
    fun stamp(key: String): Long = file(key)?.let { it.lastModified() * 31 + it.length() } ?: 0L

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
