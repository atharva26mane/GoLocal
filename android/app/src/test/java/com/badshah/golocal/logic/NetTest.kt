package com.badshah.golocal.logic

import java.io.ByteArrayOutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.URI
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.zip.GZIPOutputStream
import kotlin.concurrent.thread
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NetTest {
    private val asked = ConcurrentLinkedQueue<String>()
    private val server = ServerSocket(0, 20, InetAddress.getByName("127.0.0.1"))
    private val base = "http://127.0.0.1:${server.localPort}"

    private val waiter = thread(isDaemon = true) {
        while (!server.isClosed) {
            val socket = try {
                server.accept()
            } catch (e: java.io.IOException) {
                break
            }
            thread(isDaemon = true) {
                socket.use { s ->
                    val lines = ArrayList<String>()
                    val input = s.getInputStream().bufferedReader()
                    while (true) lines.add(input.readLine()?.takeIf { it.isNotEmpty() } ?: break)
                    if (lines.isNotEmpty()) {
                        asked.addAll(lines)
                        s.getOutputStream().let { out ->
                            answer(lines[0].split(" ")[1], out)
                            out.flush()
                        }
                    }
                }
            }
        }
    }

    private fun answer(path: String, out: java.io.OutputStream) {
        fun send(status: String, body: ByteArray, vararg headers: String) {
            val head = listOf("HTTP/1.1 $status", "Content-Length: ${body.size}", "Connection: close") + headers
            out.write((head.joinToString("\r\n") + "\r\n\r\n").toByteArray())
            out.write(body)
        }
        when (path) {
            "/plain" -> send("200 OK", "नमस्ते".toByteArray(), "ETag: \"v1\"")
            "/gzip" -> send("200 OK", gzip("x".repeat(1000).toByteArray()), "Content-Encoding: gzip")
            "/bomb" -> send("200 OK", gzip(ByteArray(3_000_000)), "Content-Encoding: gzip")
            "/big" -> send("200 OK", ByteArray(60_000))
            "/busy" -> send("503 Service Unavailable", "{\"message\":\"later\"}".toByteArray())
            "/same" -> send("304 Not Modified", ByteArray(0), "ETag: \"v1\"")
            "/near" -> send("302 Found", ByteArray(0), "Location: /plain")
            "/far" -> send("302 Found", ByteArray(0), "Location: http://localhost:${server.localPort}/plain")
            "/round" -> send("302 Found", ByteArray(0), "Location: /round")
            "/slow" -> Thread.sleep(3000)
            else -> send("404 Not Found", ByteArray(0))
        }
    }

    private fun gzip(data: ByteArray) = ByteArrayOutputStream().also { o -> GZIPOutputStream(o).use { it.write(data) } }.toByteArray()

    private val http = SafeHttp("Test", 50_000) { it.host == "127.0.0.1" }

    @After
    fun stop() = server.close()

    @Test
    fun onlyTheOneSiteIsAllowed() {
        fun ok(url: String) = SafeHttp.isTimetableSite(URI(url))
        assertTrue(ok("https://m-indicator.online/data/trains.json"))
        assertTrue(ok("https://m-indicator.online:443/api/live?train=99026&line=trans"))
        for (url in listOf(
            "http://m-indicator.online/", "https://www.m-indicator.online/", "https://m-indicator.online.evil.com/", "https://evil.com/m-indicator.online",
            "https://m-indicator.online@evil.com/", "https://a:b@m-indicator.online/", "https://m-indicator.online:8443/", "file:///etc/hosts", "m-indicator.online",
        )) assertFalse(url, ok(url))
        assertEquals(0, SafeHttp("Test").text("https://m-indicator.online\\@evil.com/", 1000).status)
        assertEquals(0, SafeHttp("Test").text("$base/plain", 1000).status)
        assertTrue("nothing was asked", asked.isEmpty())
    }

    @Test
    fun readsAnswers() {
        val plain = http.text("$base/plain", 3000)
        assertEquals("200 नमस्ते \"v1\"", "${plain.status} ${plain.body} ${plain.etag}")
        assertEquals("x".repeat(1000), http.text("$base/gzip", 3000).body)
        val busy = http.text("$base/busy", 3000)
        assertEquals("503 {\"message\":\"later\"}", "${busy.status} ${busy.body}")
        assertEquals(404, http.text("$base/none", 3000).status)
        assertTrue(asked.contains("User-Agent: Test"))
        assertTrue(asked.none { it.startsWith("Cookie") })
    }

    @Test
    fun sendsTheEtagBack() {
        val status = http.open("$base/same", 3000, "\"v1\"") { s, _, body -> if (body == null) s else -1 }
        assertEquals(304, status)
        assertTrue(asked.contains("If-None-Match: \"v1\""))
    }

    @Test
    fun staysOnTheSite() {
        assertEquals(200, http.text("$base/near", 3000).status)
        asked.clear()
        assertEquals(0, http.text("$base/far", 3000).status)
        assertEquals("the other host was never asked", 1, asked.count { it.startsWith("GET") })
        assertEquals(0, http.text("$base/round", 3000).status)
    }

    @Test
    fun givesUpOnBigAndSlowAnswers() {
        assertEquals(0, http.text("$base/big", 3000).status)
        assertEquals(0, http.text("$base/bomb", 3000).status)
        val start = System.nanoTime()
        assertEquals(0, http.text("$base/slow", 500).status)
        assertTrue((System.nanoTime() - start) / 1_000_000 < 2500)
        server.close()
        // The waiting accept() may still take one more connection until its thread has seen the close.
        waiter.join(3000)
        assertEquals(0, http.text("$base/plain", 1000).status)
    }
}
