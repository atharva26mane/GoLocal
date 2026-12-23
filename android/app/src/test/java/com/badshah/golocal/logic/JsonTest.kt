package com.badshah.golocal.logic

import java.io.StringReader
import java.util.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class JsonTest {
    @Test
    fun readsEveryKindOfValue() {
        val o = Json.obj(""" {"a":1,"b":-2.5e1,"c":"x\"\\\/\n\u0041\ud83d\ude82","d":[true,false,null,[],{}],"e":{"f":0}} """)!!
        assertEquals(1L, o["a"])
        assertEquals(-25.0, o["b"])
        assertEquals("x\"\\/\nA\uD83D\uDE82", o["c"])
        assertEquals(listOf(true, false, null, emptyList<Any>(), emptyMap<String, Any>()), o["d"])
        assertEquals(0, o.map("e")!!.whole("f"))
        assertEquals(-25, o.whole("b"))
        assertNull(o.whole("c"))
        assertNull(wholeNumber(1.5))
    }

    @Test
    fun refusesBrokenText() {
        val broken = listOf(
            "", " ", "{", "[1,", "[1,]", "{\"a\":1,}", "{a:1}", "[01]", "[1.]", "[.5]", "[+1]", "tru", "[1] x", "\"abc", "[\"\\x\"]",
            "[\"\\u12g4\"]", "[\"a\nb\"]", "{\"a\" 1}", "[1 2]", "nul", "[-]", "]", "[".repeat(100) + "]".repeat(100),
        )
        for (text in broken) assertThrows(text, JsonException::class.java) { Json.parse(text) }
        assertNull(Json.obj("[1]"))
        assertNull(Json.obj(null))
        assertNull(Json.obj("{oops"))
    }

    @Test
    fun writesWhatItReads() {
        val random = Random(7)
        repeat(500) {
            val value = randomValue(random, 0)
            assertEquals(value, Json.parse(Json.write(value)))
        }
    }

    @Test
    fun quotedTextIsSafeInJavaScript() {
        assertEquals("\"a\\\"b\\\\c\\u2028\\u2029\\n\\u0001\"", Json.quote("a\"b\\c\u2028\u2029\n\u0001"))
    }

    @Test
    fun handsOverItemsAcrossBufferEdges() {
        val long = "x".repeat(9000)
        val text = (1..50).joinToString(",", "[", "]") { "{\"i\":$it,\"s\":\"$long\"}" }
        val seen = ArrayList<Int>()
        JsonIn(StringReader(text)).forEachItem { item ->
            val o = Json.asMap(item)!!
            assertEquals(long, o["s"])
            seen.add(o.whole("i")!!)
        }
        assertEquals((1..50).toList(), seen)
        val empty = ArrayList<Any?>()
        JsonIn(StringReader(" [ ] ")).forEachItem { empty.add(it) }
        assertEquals(0, empty.size)
        assertThrows(JsonException::class.java) { JsonIn(StringReader("{}")).forEachItem { } }
        assertThrows(JsonException::class.java) { JsonIn(StringReader("[1")).forEachItem { } }
    }

    private fun randomValue(random: Random, depth: Int): Any? = when (random.nextInt(if (depth > 3) 5 else 7)) {
        0 -> null
        1 -> random.nextBoolean()
        2 -> random.nextInt(100000).toLong() - 50000
        3 -> random.nextInt(1000) + 0.5
        4 -> (0..random.nextInt(8)).map { "a\"\\\n\t\u0007\u00e9\u0939 /".let { s -> s[random.nextInt(s.length)] } }.joinToString("")
        5 -> (0 until random.nextInt(5)).map { randomValue(random, depth + 1) }
        else -> (0 until random.nextInt(5)).associate { "k$it" to randomValue(random, depth + 1) }
    }
}
