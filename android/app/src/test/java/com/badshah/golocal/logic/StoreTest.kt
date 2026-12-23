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

    private fun leg(id: String, from: String = "KLMG", dep: Int = 443) = "{\"tripId\":\"$id\",\"line\":\"trans\",\"from\":\"$from\",\"to\":\"DIGH\",\"dep\":$dep,\"arr\":${dep + 57}}"

    private fun v1(date: String, dir: String, leg: String) =
        "{\"v\":1,\"dir\":\"$dir\",\"date\":$date,\"legs\":[$leg],\"changeMin\":5,\"lateAlertMin\":10,\"leaveLeadMin\":20,\"alerts\":true,\"vibrate\":false}"

    private fun day(date: String, dir: String, legs: String) =
        "{\"date\":$date,\"on\":true,\"dir\":\"$dir\",\"legs\":[$legs],\"next\":{\"dep\":452,\"to\":\"PNVL\"},\"sample\":[{\"tripId\":\"S\",\"line\":\"trans\"}]," +
            "\"leaveAt\":430,\"windowFrom\":425,\"windowUntil\":570,\"reachPlace\":521,\"extra\":[\"Today is Christmas.\"],\"holiday\":\"Christmas\"}"

    private fun week(days: String, routine: String) =
        "{\"v\":2,\"days\":[$days],\"routine\":$routine,\"changeMin\":5,\"lateAlertMin\":5,\"leaveLeadMin\":13,\"lastCallMin\":7,\"alerts\":true,\"vibrate\":true," +
            "\"lockStep\":false,\"location\":\"always\",\"walkEndMin\":{\"office\":12,\"home\":6}}"

    @Test
    fun theFilesOfVersionOneStillRing() {
        val s = store()
        s.set("watch", "whatever")
        s.set("watch_morning", v1("null", "office", leg("A")))
        s.set("watch_trip", v1("\"2026-12-23\"", "home", leg("E", "DIGH", 1099)))
        val w = Watches.week(s, null)
        assertEquals("A", w.routine.legs.single().tripId)
        assertEquals("20 minutes before the train", 423, w.routine.leaveAt)
        assertEquals(listOf(10, false), listOf(w.lateAlertMin, w.vibrate))
        assertEquals(LocalDate.of(2026, 12, 23), w.days.single().date)
        assertNull(w.days.single().leaveAt)
        // The first plan of version 2 replaces them.
        Watches.save(s, week("", day("null", "office", leg("N"))))
        assertEquals("N", Watches.week(s, null).routine.legs.single().tripId)
        for (key in listOf("watch", "watch_morning", "watch_trip")) assertNull(key, s.get(key))
    }

    @Test
    fun withoutAnyPlanTheUsualTrainsRing() {
        val s = store()
        for (broken in listOf(null, "", "{", "[]", "{\"v\":2}", "{\"v\":1,\"dir\":\"office\",\"date\":\"soon\",\"legs\":[]}")) {
            if (broken != null) for (key in listOf("week", "watch_morning", "watch_trip")) s.set(key, broken)
            val w = Watches.week(s, Kit.table)
            assertEquals("$broken", listOf("98029", "99018"), w.routine.legs.map { it.tripId })
            assertEquals(430, w.routine.leaveAt)
        }
        s.set("timetable", Kit.table.toJson())
        val wed = LocalDate.of(2026, 12, 23)
        assertEquals(wed.atTime(7, 10), Watches.engine(s).alarms(wed.atTime(3, 0), 0L, AlertState(wed), null, false).leave)
    }

    @Test
    fun readsTheWeek() {
        val s = store()
        Watches.save(s, week(day("\"2026-12-23\"", "home", leg("E", "DIGH", 1099)) + "," + day("\"soon\"", "home", leg("X")) + ",5", day("null", "office", leg("U"))))
        val w = Watches.week(s, null)
        assertEquals("a day with a broken date is left out", 1, w.days.size)
        assertEquals(listOf(7, false, "always", 12, 6), listOf(w.lastCallMin, w.lockStep, w.location, w.walkOffice, w.walkHome))
        assertEquals(NextTrain(452, "PNVL"), w.routine.next)
        assertEquals(listOf(TrainRef("S", "trans")), w.routine.sample)
        assertEquals(listOf("Today is Christmas."), w.routine.extra)
        assertEquals("Christmas", w.routine.holiday)
    }

    @Test
    fun aBadPlanNeverWipesTheMorning() {
        val s = store()
        Watches.save(s, week("", day("null", "office", leg("U"))))
        Watches.save(s, "{broken")
        Watches.save(s, "{\"v\":2,\"days\":[]}")
        assertEquals("U", Watches.week(s, null).routine.legs.single().tripId)
        Watches.save(s, week(day("\"2026-12-23\"", "home", leg("E", "DIGH", 1099)), day("null", "office", "")))
        assertEquals("an empty morning keeps the old one", "U", Watches.week(s, null).routine.legs.single().tripId)
        assertEquals("E", Watches.week(s, null).days.single().legs.single().tripId)
        Watches.save(s, "")
        assertEquals("the trip is over", 0, Watches.week(s, null).days.size)
        assertEquals("U", Watches.week(s, null).routine.legs.single().tripId)
    }
}
