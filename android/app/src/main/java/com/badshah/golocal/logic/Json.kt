package com.badshah.golocal.logic

import java.io.IOException
import java.io.Reader
import java.io.StringReader

class JsonException(message: String) : IOException(message)

typealias JsonMap = Map<String, Any?>

/**
 * A small JSON reader and writer in plain Kotlin.
 *
 * Why not org.json: the full timetable is a 5 MB array, and org.json would build all of it in memory. This one can
 * hand over the array one record at a time ([JsonIn.forEachItem]). It has no Android classes, so the unit tests run
 * exactly the code that runs on the phone.
 *
 * Objects become Map<String, Any?>, arrays List<Any?>, whole numbers Long, other numbers Double.
 */
object Json {
    fun parse(text: String): Any? = JsonIn(StringReader(text)).readDocument()

    /** Null when the text is missing, broken, or not an object. */
    fun obj(text: String?): JsonMap? {
        if (text.isNullOrBlank()) return null
        return try {
            asMap(parse(text))
        } catch (e: IOException) {
            null
        }
    }

    @Suppress("UNCHECKED_CAST")
    fun asMap(value: Any?): JsonMap? = value as? Map<String, Any?>

    fun write(value: Any?): String = StringBuilder().also { append(it, value) }.toString()

    /** A quoted string that is also safe inside JavaScript source. */
    fun quote(text: String): String = StringBuilder(text.length + 2).also { appendQuoted(it, text) }.toString()

    private fun append(out: StringBuilder, value: Any?) {
        when (value) {
            null -> out.append("null")
            is String -> appendQuoted(out, value)
            is Boolean -> out.append(value.toString())
            is Double -> out.append(if (value.isNaN() || value.isInfinite()) "null" else value.toString())
            is Float -> append(out, value.toDouble())
            is Number -> out.append(value.toString())
            is Map<*, *> -> {
                out.append('{')
                var first = true
                for ((k, v) in value) {
                    if (!first) out.append(',')
                    first = false
                    appendQuoted(out, k.toString())
                    out.append(':')
                    append(out, v)
                }
                out.append('}')
            }
            is Iterable<*> -> {
                out.append('[')
                var first = true
                for (v in value) {
                    if (!first) out.append(',')
                    first = false
                    append(out, v)
                }
                out.append(']')
            }
            else -> throw IllegalArgumentException("Cannot write ${value.javaClass.name} as JSON")
        }
    }

    private fun appendQuoted(out: StringBuilder, text: String) {
        out.append('"')
        for (c in text) {
            when {
                c == '"' -> out.append("\\\"")
                c == '\\' -> out.append("\\\\")
                c == '\n' -> out.append("\\n")
                c == '\r' -> out.append("\\r")
                c == '\t' -> out.append("\\t")
                c < ' ' || c == '\u2028' || c == '\u2029' -> {
                    out.append("\\u").append(c.code.toString(16).padStart(4, '0'))
                }
                else -> out.append(c)
            }
        }
        out.append('"')
    }
}

class JsonIn(private val input: Reader) {
    private val buffer = CharArray(16 * 1024)
    private var size = 0
    private var at = 0
    private var line = 1

    /** The whole text as one value. */
    fun readDocument(): Any? {
        val value = value(skipSpace(), 0)
        expectEnd()
        return value
    }

    /** The whole text must be one array. Its items are read, handed over and forgotten one by one. */
    fun forEachItem(onItem: (Any?) -> Unit) {
        if (skipSpace() != '['.code) throw bad("a list was expected")
        var c = skipSpace()
        if (c != ']'.code) {
            while (true) {
                onItem(value(c, 1))
                c = skipSpace()
                if (c == ']'.code) break
                if (c != ','.code) throw bad("a comma was expected")
                c = skipSpace()
            }
        }
        expectEnd()
    }

    /**
     * The whole text must be one object. The items of the list called [list] are read, handed over and forgotten one by
     * one, and of each item only the values called in [keep] are kept. Everything else is passed over without being
     * stored: the news of the train site carries whole web pages and pictures.
     */
    fun forEachItemOf(list: String, keep: Set<String>, onItem: (JsonMap) -> Unit) {
        if (skipSpace() != '{'.code) throw bad("an object was expected")
        eachMember { name ->
            val first = skipSpace()
            if (name == list && first == '['.code) {
                eachElement { start ->
                    if (start != '{'.code) {
                        skip(start, 2)
                    } else {
                        val item = LinkedHashMap<String, Any?>()
                        eachMember { key ->
                            val c = skipSpace()
                            if (key in keep) item[key] = value(c, 3) else skip(c, 3)
                        }
                        onItem(item)
                    }
                }
            } else {
                skip(first, 1)
            }
        }
        expectEnd()
    }

    /** After the opening bracket. [onMember] must read the value. */
    private inline fun eachMember(onMember: (String) -> Unit) {
        var c = skipSpace()
        if (c == '}'.code) return
        while (true) {
            if (c != '"'.code) throw bad("a name was expected")
            val name = readText()
            if (skipSpace() != ':'.code) throw bad("a colon was expected")
            onMember(name)
            c = skipSpace()
            if (c == '}'.code) return
            if (c != ','.code) throw bad("a comma was expected")
            c = skipSpace()
        }
    }

    /** After the opening bracket. [onElement] gets the first character and must read the rest of the value. */
    private inline fun eachElement(onElement: (Int) -> Unit) {
        var c = skipSpace()
        if (c == ']'.code) return
        while (true) {
            onElement(c)
            c = skipSpace()
            if (c == ']'.code) return
            if (c != ','.code) throw bad("a comma was expected")
            c = skipSpace()
        }
    }

    /** Reads a value and forgets it. */
    private fun skip(first: Int, depth: Int) {
        if (depth > MAX_DEPTH) throw bad("nested too deeply")
        when (first) {
            '{'.code -> eachMember { skip(skipSpace(), depth + 1) }
            '['.code -> eachElement { skip(it, depth + 1) }
            '"'.code -> skipText()
            else -> value(first, depth)
        }
    }

    private fun skipText() {
        while (true) {
            val c = next()
            if (c == END) throw bad("the text stops too early")
            if (c == '"'.code) return
            if (c == '\\'.code && next() == END) throw bad("the text stops too early")
        }
    }

    private fun expectEnd() {
        if (skipSpace() != END) throw bad("extra text after the end")
    }

    private fun next(): Int {
        if (at == size) {
            size = input.read(buffer, 0, buffer.size)
            at = 0
            if (size <= 0) {
                size = 0
                return END
            }
        }
        val c = buffer[at++]
        if (c == '\n') line++
        return c.code
    }

    /** One step back. Only valid right after [next] returned a real character. */
    private fun back() {
        at--
        if (buffer[at] == '\n') line--
    }

    private fun skipSpace(): Int {
        while (true) {
            val c = next()
            if (c != ' '.code && c != '\n'.code && c != '\r'.code && c != '\t'.code) return c
        }
    }

    private fun value(first: Int, depth: Int): Any? {
        if (depth > MAX_DEPTH) throw bad("nested too deeply")
        return when (first) {
            '{'.code -> readObject(depth)
            '['.code -> readList(depth)
            '"'.code -> readText()
            't'.code -> word("true", true)
            'f'.code -> word("false", false)
            'n'.code -> word("null", null)
            else -> readNumber(first)
        }
    }

    private fun readObject(depth: Int): Map<String, Any?> {
        val out = LinkedHashMap<String, Any?>()
        var c = skipSpace()
        if (c == '}'.code) return out
        while (true) {
            if (c != '"'.code) throw bad("a name was expected")
            val name = readText()
            if (skipSpace() != ':'.code) throw bad("a colon was expected")
            out[name] = value(skipSpace(), depth + 1)
            c = skipSpace()
            if (c == '}'.code) return out
            if (c != ','.code) throw bad("a comma was expected")
            c = skipSpace()
        }
    }

    private fun readList(depth: Int): List<Any?> {
        val out = ArrayList<Any?>()
        var c = skipSpace()
        if (c == ']'.code) return out
        while (true) {
            out.add(value(c, depth + 1))
            c = skipSpace()
            if (c == ']'.code) return out
            if (c != ','.code) throw bad("a comma was expected")
            c = skipSpace()
        }
    }

    private fun readText(): String {
        val out = StringBuilder()
        while (true) {
            val c = next()
            when {
                c == END -> throw bad("the text stops too early")
                c == '"'.code -> return out.toString()
                c == '\\'.code -> out.append(escape())
                c < ' '.code -> throw bad("a control character inside a string")
                else -> out.append(c.toChar())
            }
        }
    }

    private fun escape(): Char = when (next()) {
        '"'.code -> '"'
        '\\'.code -> '\\'
        '/'.code -> '/'
        'b'.code -> '\b'
        'f'.code -> '\u000C'
        'n'.code -> '\n'
        'r'.code -> '\r'
        't'.code -> '\t'
        'u'.code -> {
            var code = 0
            repeat(4) {
                val c = next()
                val digit = when (c) {
                    in '0'.code..'9'.code -> c - '0'.code
                    in 'a'.code..'f'.code -> c - 'a'.code + 10
                    in 'A'.code..'F'.code -> c - 'A'.code + 10
                    else -> throw bad("a wrong \\u escape")
                }
                code = code * 16 + digit
            }
            code.toChar()
        }
        else -> throw bad("a wrong escape")
    }

    private fun word(text: String, value: Any?): Any? {
        for (i in 1 until text.length) if (next() != text[i].code) throw bad("$text was expected")
        return value
    }

    private fun readNumber(first: Int): Number {
        val out = StringBuilder()
        var c = first
        while (c != END && isNumberChar(c)) {
            if (out.length > 40) throw bad("a number is too long")
            out.append(c.toChar())
            c = next()
        }
        if (c != END) back()
        val text = out.toString()
        if (!NUMBER.matches(text)) throw bad("a value was expected")
        return text.toLongOrNull() ?: text.toDoubleOrNull() ?: throw bad("a wrong number")
    }

    private fun isNumberChar(c: Int) =
        c in '0'.code..'9'.code || c == '-'.code || c == '+'.code || c == '.'.code || c == 'e'.code || c == 'E'.code

    private fun bad(why: String) = JsonException("Bad JSON on line $line: $why")

    private companion object {
        const val END = -1
        const val MAX_DEPTH = 40
        val NUMBER = Regex("-?(0|[1-9][0-9]*)(\\.[0-9]+)?([eE][+-]?[0-9]+)?")
    }
}

fun JsonMap.text(key: String): String? = this[key] as? String

fun JsonMap.flag(key: String): Boolean? = this[key] as? Boolean

fun JsonMap.whole(key: String): Int? = wholeNumber(this[key])

fun JsonMap.long(key: String): Long? = (this[key] as? Number)?.toLong()

fun JsonMap.list(key: String): List<Any?>? = this[key] as? List<Any?>

fun JsonMap.map(key: String): JsonMap? = Json.asMap(this[key])

/** 450 and 450.0 are whole, 450.5 and "450" are not. */
fun wholeNumber(value: Any?): Int? = when (value) {
    is Int -> value
    is Long -> if (value in Int.MIN_VALUE.toLong()..Int.MAX_VALUE.toLong()) value.toInt() else null
    is Double -> if (value == Math.floor(value) && Math.abs(value) < 1e9) value.toInt() else null
    else -> null
}
