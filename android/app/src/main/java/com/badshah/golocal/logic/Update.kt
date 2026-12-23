package com.badshah.golocal.logic

import java.net.URI
import java.net.URISyntaxException

/** latest.json on the branch "release" of his own repository. Written by tools/ci/release.sh. */
data class Update(
    val versionCode: Long,
    val versionName: String,
    val apk: String,
    val sha256: String,
    val size: Long,
    val notes: List<String>,
) {
    fun isNewer(than: Long): Boolean = versionCode > than

    fun toJson(): String = Json.write(
        linkedMapOf("versionCode" to versionCode, "versionName" to versionName, "apk" to apk, "sha256" to sha256, "size" to size, "notes" to notes),
    )

    /** What the web part gets. */
    fun event(installed: Long): String = Json.write(
        linkedMapOf(
            "available" to isNewer(installed), "versionCode" to versionCode, "versionName" to versionName,
            "notes" to notes, "size" to size, "error" to null,
        ),
    )

    companion object {
        const val FOLDER = "https://raw.githubusercontent.com/atharva26mane/GoLocal/release/"
        const val LATEST = FOLDER + "latest.json"
        const val MAX_APK = 80L * 1024 * 1024
        private const val MIN_APK = 100_000L
        private val SHA = Regex("[0-9a-f]{64}")
        private val FILE = Regex("[A-Za-z0-9][A-Za-z0-9._-]{0,80}")

        /** Only files directly in that folder. Nothing else is ever downloaded, whatever latest.json says. */
        fun isReleaseFile(uri: URI): Boolean {
            val text = uri.toString()
            return text.startsWith(FOLDER) && FILE.matches(text.substring(FOLDER.length))
        }

        /** Null when anything in it is not as it must be. */
        fun parse(json: String?): Update? {
            val o = Json.obj(json) ?: return null
            val code = o.long("versionCode")?.takeIf { it in 1..Int.MAX_VALUE.toLong() } ?: return null
            val apk = o.text("apk") ?: return null
            val address = try {
                URI(apk)
            } catch (e: URISyntaxException) {
                return null
            }
            if (!isReleaseFile(address) || !apk.endsWith(".apk")) return null
            val sha = o.text("sha256")?.lowercase()?.takeIf { SHA.matches(it) } ?: return null
            val size = o.long("size")?.takeIf { it in MIN_APK..MAX_APK } ?: return null
            val notes = o.list("notes").orEmpty().filterIsInstance<String>().map { it.trim().take(300) }.filter { it.isNotEmpty() }.take(20)
            return Update(code, o.text("versionName")?.take(40) ?: code.toString(), apk, sha, size, notes)
        }
    }
}
