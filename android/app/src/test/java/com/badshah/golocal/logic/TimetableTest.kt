package com.badshah.golocal.logic

import java.io.File
import java.io.StringReader
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class TimetableTest {
    @Test
    fun seedHoldsHisUsualTrains() {
        val seed = seed()
        assertTrue(seed.trips.size > 150)
        assertEquals(1, seed.trips.count { it.goes("KLMG", "PNVL") && it.stop("KLMG")!!.time == 443 })
        assertEquals(1, seed.trips.count { it.goes("PNVL", "DIGH") && it.stop("PNVL")!!.time == 463 && it.stops.first().code == "PNVL" })
        val again = Timetable.parse(seed.toJson())!!
        assertEquals(seed.trips, again.trips)
        assertEquals(seed.fetchedAt, again.fetchedAt)
    }

    @Test
    fun theShippedTimetableIsUsable() {
        val shipped = Timetable.parse(File(System.getProperty("golocal.seed") ?: "../../web/src/core/seed.json").readText())!!
        assertTrue(shipped.trips.count { it.goes("KLMG", "PNVL") } > 20)
        assertTrue(shipped.trips.count { it.goes("PNVL", "DIGH") } > 10)
        assertTrue(shipped.trips.count { it.goes("TNA", "KLMG") } > 10)
    }

    @Test
    fun keepsOnlyUsefulTrains() {
        val kept = TimetableFilter.read(StringReader(raw()), "2026-12-24T01:00:00Z", "W/\"1\"")
        assertEquals("web", kept.source)
        assertEquals("W/\"1\"", kept.etag)
        assertTrue(kept.trips.none { it.id.startsWith("X") })
        assertTrue(kept.trips.all { it.line == "trans" || it.line == "harbour" })
        assertEquals(20, kept.trips.count { it.goes("KLMG", "DIGH") })
        val first = kept.trips.first { it.id == "T0" }
        assertEquals(1, first.stop("KLMG")!!.platform)
        assertEquals("LEFT", first.stop("KLMG")!!.side)
        assertEquals("3 Coaches for Ladies from CSMT end", first.note)
        val text = kept.toJson()
        assertFalse("extra fields are dropped", text.contains("serviceCode"))
        assertEquals(kept.trips, Timetable.parse(text)!!.trips)
    }

    @Test
    fun refusesFilesThatLookWrong() {
        fun read(text: String) = TimetableFilter.read(StringReader(text), "x", null)
        for (bad in listOf("", "{}", "[]", "<html></html>", "{\"message\":\"busy\"}", raw().dropLast(200), raw() + "]")) {
            assertThrows(BadTimetable::class.java) { read(bad) }
        }
        assertThrows(BadTimetable::class.java) { read(raw(direct = 19)) }
        assertThrows("times in hours, not minutes", BadTimetable::class.java) { read(raw().replace(Regex("\"PNVL\",(\\d+)"), "\"PNVL\",\"$1\"")) }
        // Two broken records among many do not stop the update.
        val twoBad = raw().replaceFirst("[{", "[{\"id\":\"B1\",\"line\":\"trans\",\"direction\":\"up\",\"stops\":[[\"KLMG\",500],[\"DIGH\",400]],\"days\":[1]},{\"line\":\"harbour\"},{")
        assertTrue(read(twoBad).trips.none { it.id == "B1" })
    }

    @Test
    fun findsHisTrainAlsoWithANewNumber() {
        val old = table(trip("A", 443), trip("B", 463))
        assertEquals("A", old.find("A", "trans", "KLMG", "DIGH", 440)!!.id)
        assertEquals("same minute, new number", "B", old.find("gone", "trans", "KLMG", "DIGH", 463)!!.id)
        assertNull(old.find("gone", "trans", "KLMG", "DIGH", 464))
        assertNull("the old number now belongs to another train", old.find("A", "trans", "KLMG", "DIGH", 900))
        assertNull("wrong way", old.find("A", "trans", "DIGH", "KLMG", 443))
        val sunday = table(trip("A", 440, listOf(0)), trip("A", 443, listOf(1, 2, 3, 4, 5, 6)))
        assertEquals(443, sunday.find("A", "trans", "KLMG", "DIGH", 443, 3)!!.stop("KLMG")!!.time)
        assertEquals(440, sunday.find("A", "trans", "KLMG", "DIGH", 443, 0)!!.stop("KLMG")!!.time)
    }

    @Test
    fun saysWhatChangedForHim() {
        val legs = listOf(WatchLeg("A", "trans", "KLMG", "DIGH", 443, 500), WatchLeg("B", "trans", "KLMG", "DIGH", 463, 520))
        val old = table(trip("A", 443), trip("B", 463))
        fun text(new: Timetable) = TimetableDiff.alert(TimetableDiff.of(old, new, legs))?.let { it.title + " / " + it.text }
        assertNull(text(old))
        assertNull(text(table(trip("A2", 443), trip("B", 463))))
        assertEquals("Timetable changed / Your 7:43 is now 7:40.", text(table(trip("A", 443), trip("B", 460))))
        assertEquals(
            "Timetable changed / Your 7:43 is not in the timetable now. Open GoLocal to see today's plan.",
            text(table(trip("A", 443))),
        )
        assertEquals(
            "Timetable changed / Your 7:23 is now 7:20. Your 7:43 is not in the timetable now. Open GoLocal to see today's plan.",
            text(table(trip("A", 440))),
        )
        assertEquals(
            mapOf("tripId" to "B", "from" to "KLMG", "oldDep" to 463, "newDep" to null),
            TimetableDiff.of(old, table(trip("A", 443)), legs).single().toMap(),
        )
    }

    @Test
    fun aNewerShippedTimetableReplacesAnOldOne() {
        fun at(t: String) = Timetable("seed", t, null, listOf(trip("A", 443)))
        assertTrue(Timetable.isNewer(at("2026-12-23T04:30:00Z"), null))
        assertTrue(Timetable.isNewer(at("2026-12-24T04:30:00Z"), at("2026-12-23T04:30:00.000Z")))
        assertFalse(Timetable.isNewer(at("2026-12-23T04:30:00Z"), at("2026-12-24T00:40:11.120Z")))
        assertFalse(Timetable.isNewer(at("2026-12-23T04:30:00Z"), at("2026-12-23T04:30:00Z")))
        assertNull(Timetable.parse("{\"trips\":[]}"))
        assertNotNull(Timetable.parse(at("x").toJson()))
    }

    @Test
    fun syncLogKeepsTheNewestChangesFirst() {
        val one = SyncLog().ok(1000L, "a", listOf(TrainChange("B", "PNVL", 463, 460)))
        val two = one.failed(2000L, "offline")
        val three = SyncLog.parse(two.toJson()).ok(3000L, "b", listOf(TrainChange("A", "KLMG", 443, null)))
        assertEquals(1000L, two.lastOkAt)
        assertEquals("offline", SyncLog.parse(two.toJson()).error)
        assertNull(three.error)
        assertEquals(listOf("A", "B"), SyncLog.parse(three.toJson()).changes.map { it["tripId"] })
        assertEquals(3000L, three.changes.first()["at"])
        assertEquals(SyncLog(), SyncLog.parse("nonsense"))
    }

    companion object {
        /** A copy that never changes. The shipped file is renewed by the build and may have other times some day. */
        fun seed(): Timetable = Timetable.parse(TimetableTest::class.java.getResource("/seed-2026-12-23.json")!!.readText())!!

        fun table(vararg trips: Trip) = Timetable("web", "2026-12-23T04:30:00Z", null, trips.toList())

        fun trip(id: String, dep: Int, days: List<Int> = (0..6).toList()) = Trip(
            id, "trans", "Slow", "up",
            listOf(Stop("PNVL", dep - 5, null, 2, null), Stop("KLMG", dep, null, 1, null), Stop("DIGH", dep + 57, null, 3, null), Stop("TNA", dep + 62, null, null, null)),
            days, null, false,
        )

        /** A file like the real one: other lines, extra fields, and enough trains to pass the checks. */
        fun raw(direct: Int = 20): String {
            val out = ArrayList<String>()
            fun add(id: String, line: String, vararg stops: String) {
                val note = if (id == "T0") ",\"note\":\"3 Coaches for Ladies from CSMT end\"" else ""
                out.add(
                    "{\"id\":\"$id\",\"number\":\"$id\",\"serviceCode\":\"PL-$id\",\"line\":\"$line\",\"type\":\"Slow\",\"direction\":\"up\"," +
                        "\"stops\":[${stops.joinToString(",")}],\"days\":[0,1,2,3,4,5,6]$note}",
                )
            }
            for (i in 0 until direct) add("T$i", "trans", "[\"PNVL\",${300 + i}]", "[\"KLMG\",${305 + i},null,1,\"LEFT\"]", "[\"NEU\",${320 + i}]", "[\"DIGH\",${350 + i}]", "[\"TNA\",${355 + i}]")
            for (i in 0 until 20) add("D$i", "trans", "[\"TNA\",${600 + i}]", "[\"DIGH\",${605 + i}]", "[\"KLMG\",${650 + i}]", "[\"PNVL\",${655 + i},${655 + i}]")
            for (i in 0 until 40) add("P$i", "harbour", "[\"CSMT\",${600 + i}]", "[\"NEU\",${650 + i}]", "[\"KLMG\",${680 + i}]", "[\"PNVL\",${685 + i}]")
            for (i in 0 until 40) add("N$i", "harbour", "[\"KLMG\",${600 + i}]", "[\"NEU\",${620 + i}]")
            for (i in 0 until 20) add("S$i", "trans", "[\"DIGH\",${600 + i}]", "[\"TNA\",${605 + i}]")
            add("X1", "western", "[\"CCG\",600]", "[\"BVI\",660]")
            add("X2", "harbour", "[\"CSMT\",600]", "[\"BA\",630]")
            add("X3", "trans", "[\"VSH\",600]", "[\"TNA\",630]")
            return out.joinToString(",\n", "[", "]")
        }
    }
}
