package com.badshah.golocal.logic

import java.io.ByteArrayOutputStream
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URI
import java.net.URISyntaxException
import java.util.zip.GZIPInputStream

/** [status] 0 means: no internet, too slow, or an address that is not allowed. */
class HttpReply(val status: Int, val body: String, val etag: String?)

/** Plain GET requests to the allowed address only. No cookies, no log-in, never a redirect to another host. */
class SafeHttp(
    private val userAgent: String,
    private val maxBytes: Long = MAX_BYTES,
    private val accept: String = "application/json",
    private val allowed: (URI) -> Boolean = ::isTimetableSite,
) {
    fun text(url: String, timeoutMs: Int): HttpReply = try {
        open(url, timeoutMs, null) { status, etag, body -> HttpReply(status, body?.let { readText(it) } ?: "", etag) }
    } catch (e: IOException) {
        HttpReply(0, "", null)
    } catch (e: RuntimeException) {
        // Some network stacks throw these for broken answers. It must never close the app.
        HttpReply(0, "", null)
    }

    /** Hands the open answer to [use]. Throws IOException when there is no answer. */
    fun <T> open(url: String, timeoutMs: Int, ifNoneMatch: String?, use: (status: Int, etag: String?, body: InputStream?) -> T): T {
        val end = System.nanoTime() + timeoutMs * 1_000_000L
        var address = parse(url) ?: throw IOException("This address is not allowed")
        repeat(MAX_REDIRECTS + 1) {
            val left = left(end)
            val connection = address.toURL().openConnection() as HttpURLConnection
            try {
                connection.instanceFollowRedirects = false
                connection.connectTimeout = left
                connection.readTimeout = left
                connection.useCaches = false
                connection.setRequestProperty("User-Agent", userAgent)
                connection.setRequestProperty("Accept", accept)
                connection.setRequestProperty("Accept-Encoding", "gzip")
                if (ifNoneMatch != null) connection.setRequestProperty("If-None-Match", ifNoneMatch)
                val status = connection.responseCode
                if (status < 0) throw IOException("No valid answer")
                val target = if (status in REDIRECTS) connection.getHeaderField("Location") else null
                if (target == null) {
                    val etag = connection.getHeaderField("ETag")
                    val raw = if (status == 304 || status == 204) null
                    else if (status >= 400) connection.errorStream
                    else connection.inputStream
                    val body = raw?.let { limited(it, connection.contentEncoding, end) }
                    return use(status, etag, body)
                }
                address = follow(address, target) ?: throw IOException("Sent to an address that is not allowed")
            } finally {
                connection.disconnect()
            }
        }
        throw IOException("Sent around too many times")
    }

    private fun parse(url: String): URI? = try {
        URI(url).takeIf(allowed)
    } catch (e: URISyntaxException) {
        null
    }

    private fun follow(from: URI, target: String): URI? = try {
        from.resolve(URI(target)).takeIf(allowed)
    } catch (e: URISyntaxException) {
        null
    }

    private fun limited(raw: InputStream, encoding: String?, end: Long): InputStream {
        val counted = Limited(raw, maxBytes, end)
        // The limit counts again after unpacking, so a small packed answer cannot fill the memory.
        return if (encoding.equals("gzip", ignoreCase = true)) Limited(GZIPInputStream(counted), maxBytes, end) else counted
    }

    private fun readText(body: InputStream): String {
        val out = ByteArrayOutputStream()
        body.use { it.copyTo(out) }
        return String(out.toByteArray(), Charsets.UTF_8)
    }

    private class Limited(inner: InputStream, private val max: Long, private val end: Long) : FilterInputStream(inner) {
        private var count = 0L

        override fun read(): Int = super.read().also { if (it >= 0) add(1) }

        override fun read(b: ByteArray, off: Int, len: Int): Int = super.read(b, off, len).also { if (it > 0) add(it) }

        private fun add(n: Int) {
            count += n
            if (count > max) throw IOException("The answer is too big")
            left(end)
        }
    }

    companion object {
        const val SITE = "https://m-indicator.online"
        const val MAX_BYTES = 12L * 1024 * 1024
        private const val MAX_REDIRECTS = 3
        private val REDIRECTS = setOf(301, 302, 303, 307, 308)

        fun isTimetableSite(uri: URI): Boolean =
            uri.scheme.equals("https", ignoreCase = true) && uri.host.equals("m-indicator.online", ignoreCase = true) &&
                uri.rawUserInfo == null && (uri.port == -1 || uri.port == 443)

        /** Milliseconds until [end], for the next network step. */
        private fun left(end: Long): Int {
            val ms = (end - System.nanoTime()) / 1_000_000L
            if (ms <= 0) throw IOException("Too slow")
            return ms.toInt()
        }
    }
}
