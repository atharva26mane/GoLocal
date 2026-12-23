package com.badshah.golocal.logic

import java.io.File
import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class StoreTest {
    @get:Rule
    val folder = TemporaryFolder()

    private fun store() = KvStore(File(folder.root, "kv"))

    @Test
    fun keepsWhatItWasGiven() {
        val s = store()
        assertNull(s.get("settings"))
        assertTrue(s.set("settings", "{\"a\":\"\u0939\"}"))
        assertTrue(s.set("settings", "{\"a\":2}"))
        assertEquals("{\"a\":2}", store().get("settings"))
        s.remove("settings")
        assertNull(s.get("settings"))
        assertEquals("no drafts are left behind", 0, File(folder.root, "kv").list()!!.size)
    }

    @Test
    fun refusesStrangeNames() {
        val s = store()
        for (key in listOf("", "../x", "a/b", "A", "a.json", "a b", "x".repeat(41))) {
            assertFalse(key, s.set(key, "1"))
            assertNull(key, s.get(key))
        }
    }

    @Test
    fun manyWritersNeverMixTheirTexts() {
        val s = store()
        val texts = (0..7).map { "$it".repeat(20_000) }
        val threads = texts.map { t -> Thread { repeat(20) { s.set("trips", t) } } }
        threads.forEach { it.start() }
        while (threads.any { it.isAlive }) s.get("trips")?.let { assertTrue(it in texts) }
        threads.forEach { it.join() }
        assertTrue(s.get("trips") in texts)
    }

    @Test
    fun anEveningTripDoesNotWipeTheMorning() {
        val s = store()
        fun plan(date: String, legs: String = "{\"tripId\":\"A\",\"line\":\"trans\",\"from\":\"KLMG\",\"to\":\"DIGH\",\"dep\":443,\"arr\":500}") =
            "{\"v\":1,\"dir\":\"office\",\"date\":$date,\"legs\":[$legs],\"alerts\":true}"
        Watches.save(s, plan("null"))
        Watches.save(s, plan("\"2026-12-23\""))
        assertNotNull(Watches.morning(s))
        assertEquals(LocalDate.of(2026, 12, 23), WatchPlan.parse(s.get(Watches.TRIP))!!.date)
        assertEquals(plan("\"2026-12-23\""), s.get(Watches.LAST))
        Watches.save(s, "{broken")
        assertNotNull("broken text changes nothing", s.get(Watches.TRIP))
        Watches.save(s, plan("null", legs = ""))
        assertNull("the trip is over", s.get(Watches.TRIP))
        assertEquals("an empty plan does not wipe the morning", 1, Watches.morning(s)!!.legs.size)
        Watches.save(s, plan("\"2026-12-23\""))
        Watches.save(s, "")
        assertNull(s.get(Watches.TRIP))
        assertNotNull(Watches.morning(s))
    }

    @Test
    fun aRunningTripAlsoKeepsTheMorningUpToDate() {
        val s = store()
        fun plan(date: String, dir: String, id: String, from: String, lead: Int, alerts: Boolean) =
            "{\"v\":1,\"dir\":\"$dir\",\"date\":$date,\"legs\":[{\"tripId\":\"$id\",\"line\":\"trans\",\"from\":\"$from\",\"to\":\"X\",\"dep\":443,\"arr\":500}]," +
                "\"leaveLeadMin\":$lead,\"alerts\":$alerts}"
        val today = "\"2026-12-23\""
        Watches.save(s, plan(today, "home", "E", "DIGH", 13, true))
        assertNull("an evening trip is no morning plan", Watches.morning(s))
        Watches.save(s, plan(today, "office", "P", "PNVL", 13, true))
        assertNull("nor is the way on from Panvel", Watches.morning(s))
        Watches.save(s, plan(today, "office", "A", "KLMG", 13, true))
        assertEquals("first use in the morning", "A", Watches.morning(s)!!.legs.single().tripId)
        assertNull(Watches.morning(s)!!.date)
        Watches.save(s, plan("null", "office", "U", "KLMG", 13, true))
        Watches.save(s, plan(today, "office", "A", "KLMG", 13, true))
        assertEquals("the usual trains stay", "U", Watches.morning(s)!!.legs.single().tripId)
        Watches.save(s, plan(today, "home", "E", "DIGH", 20, false))
        val tomorrow = Watches.morning(s)!!
        assertEquals("new settings count tomorrow", listOf("U", 20, false), listOf(tomorrow.legs.single().tripId, tomorrow.leaveLeadMin, tomorrow.alerts))
        assertEquals("E", WatchPlan.parse(s.get(Watches.TRIP))!!.legs.single().tripId)
    }
}
