package com.badshah.golocal.logic

import com.badshah.golocal.logic.Kit.at
import com.badshah.golocal.logic.Kit.wed
import java.io.StringReader
import java.time.LocalDate
import java.time.ZoneOffset
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LiveTest {
    @Test
    fun readsLiveAnswers() {
        val now = at(10, 5).toInstant(ZoneOffset.UTC).toEpochMilli()
        fun body(delay: String, updated: String = "2026-12-23T10:04:10.677Z", id: String = "\"99026\"") =
            "{\"source\":\"Mobond m-Tracker\",\"updatedAt\":\"$updated\",\"trains\":[{\"id\":$id,\"line\":\"trans\",\"lastStop\":\"KHARGHAR - BELPADA\"," +
                "\"status\":\"At KHARGHAR\",\"lat\":null,\"lng\":null,\"delayMinutes\":$delay,\"positionKind\":\"at-station\",\"nextStop\":null}]}"
        fun read(status: Int, text: String) = LiveReport.parse("99026", status, text, now).let { it.delay to it.reason }
        assertEquals(6 to "ok", read(200, body("6")))
        assertEquals(0 to "ok", read(200, body("-2")))
        assertEquals(6 to "ok", read(200, body("6", id = "99026")))
        assertEquals(null to "no-report", read(200, body("null")))
        assertEquals(null to "no-report", read(200, body("6", id = "\"99028\"")))
        assertEquals(null to "stale", read(200, body("6", updated = "2026-12-23T09:59:59Z")))
        assertEquals("the age of an old report is kept", now - 301_000L, LiveReport.parse("99026", 200, body("6", updated = "2026-12-23T09:59:59Z"), now).updatedAt)
        assertEquals(null to "stale", read(200, body("6", updated = "soon")))
        assertEquals(null to "not-available", read(503, "{\"message\":\"A fresh live update is unavailable from the provider.\"}"))
        assertEquals(null to "no-report", read(404, "{\"message\":\"The provider has no real-time report for this train.\"}"))
        assertEquals(null to "error", read(502, "<html>"))
        assertEquals(null to "offline", read(0, ""))
        assertEquals(null to "blocked", read(403, "{\"message\":\"no\"}"))
        assertEquals(null to "error", read(429, "{}"))
    }

    // ---- line status ----

    private val noon = Kit.ms(at(12, 30))

    private fun article(title: String, content: String, date: String = "2026-12-23", more: String = "") =
        "{\"id\":\"a\",\"title\":${Json.quote(title)},\"content\":${Json.quote(content)},\"richContent\":\"<b>x</b>\",\"date\":\"$date\",\"image\":null$more}"

    private fun read(vararg articles: String, now: Long = noon) =
        LineInfo.read(StringReader("{\"source\":\"m\",\"fetchedAt\":\"x\",\"articles\":[${articles.joinToString(",")}]}"), now, wed)

    private fun status(content: String, title: String = "Mumbai Local Status: 23 Dec, 12:27 PM") = read(article(title, content))!!

    @Test
    fun readsTheStatusOfTheHarbourLine() {
        val s = status("CSMT-KALYAN: Fast 7min, Slow 16min late\nCSMT-PANVEL: 8min late\nPANVEL-CSMT 4min late\nTHANE-VASHI: On time")
        assertEquals(LineInfo(4, 8, 0, false, Kit.ms(at(12, 27))), s)
        assertNull("all is well", s.words())
        assertEquals("the colon is optional, slow counts", 16, status("CSMT-PANVEL Fast 7min, Slow 16min late").harbourDown)
        assertEquals("Harbour line 16 min late", status("CSMT-PANVEL Fast 7min, Slow 16min late").words())
        assertEquals(0, status("CSMT-PANVEL: Running normal").harbourDown)
        assertEquals(null, status("CSMT-PANVEL: not normal").harbourDown)
        assertEquals("an hour and more", 75, status("CSMT - PANVEL : 1 hr 15 min late").harbourDown)
        assertEquals("both ways", 25, status("Harbour line: 25 min late").harbourUp)
        assertTrue(status("Harbour line: 25 min late").isBad)
        val stopped = status("CSMT-PANVEL: services suspended")
        assertTrue(stopped.isBad)
        assertEquals("Trains may not be running on your line", stopped.alert()!!.title)
        assertFalse("running again", status("CSMT-PANVEL: suspended earlier, now restored").stopped)
        assertFalse("another line", status("CSMT-KALYAN: stopped\nCHG-VIRAR: 40min late").isBad)
        assertEquals("HTML and bold letters", 22, status("<p>\uD835\uDC02\uD835\uDC12\uD835\uDC0C\uD835\uDC13-PANVEL:&nbsp;22 mins late</p>").harbourDown)
        assertEquals("early is not late", 0, status("CSMT-PANVEL: 3 min early").harbourDown)
    }

    @Test
    fun onlyAFreshStatusOfTodayCounts() {
        val late = "CSMT-PANVEL: 30min late"
        fun late(title: String, now: Long = noon, date: String = "2026-12-23") = read(article(title, late, date), now = now)!!.harbourDown
        assertEquals(30, late("Mumbai Local Status: 23 Dec, 12:27 PM"))
        assertEquals(30, late("Mumbai Local Status: Dec 23, 12:27 PM", date = "23-12-2026"))
        assertEquals("an hour old", null, late("Mumbai Local Status: 23 Dec, 11:29 AM"))
        assertEquals("yesterday", null, late("Mumbai Local Status: 22 Dec, 12:27 PM"))
        assertEquals("no day", null, late("Mumbai Local Status: 12:27 PM"))
        assertEquals("from the future", null, late("Mumbai Local Status: 23 Dec, 12:45 PM"))
        assertEquals("no status", null, late("Mega block on Sunday 23 Dec, 12:27 PM"))
        assertEquals("the newest wins", 5, read(article("Mumbai Local Status: 23 Dec, 11:50 AM", late), article("Mumbai Local Status: 23 Dec, 12:27 PM", "CSMT-PANVEL: 5min late"))!!.harbourDown)
        val morning = LocalDate.of(2027, 1, 1)
        val newYear = LineInfo.read(StringReader("{\"articles\":[${article("Mumbai Local Status: 1 Jan, 7:01 AM", late, "2027-01-01")}]}"), Kit.ms(morning.atTime(7, 5)), morning)
        assertEquals("the year is worked out", 30, newYear!!.harbourDown)
    }

    @Test
    fun aHugeOrStrangeAnswerDoesNoHarm() {
        for (bad in listOf("", "null", "[]", "<html>", "{\"articles\":[", "{\"articles\":[{\"title\":}]}")) assertNull(bad, LineInfo.read(StringReader(bad), noon, wed))
        assertEquals(LineInfo(), LineInfo.read(StringReader("{\"message\":\"busy\"}"), noon, wed))
        assertEquals(LineInfo(), read("null", "5", "{\"title\":5,\"content\":{\"a\":[1,\"\\\\\"]},\"date\":[]}"))
        // Pages and pictures are passed over, also with quotes and brackets in them.
        val junk = ",\"image\":\"${"A".repeat(300_000)}\",\"richContent\":\"<a href=\\\"x\\\">]}\\\\\",\"megablock\":false,\"deep\":[[{\"a\":[1,2,{\"b\":null}]}]]"
        val big = read(article("x", "y", more = junk), article("Mumbai Local Status: 23 Dec, 12:27 PM", "CSMT-PANVEL: 9min late", more = junk))
        assertEquals(9, big!!.harbourDown)
    }

    @Test
    fun theThaneLineIsJudgedByItsTrains() {
        fun ok(d: Int) = LiveReport(d, 1L, "ok")
        val none = LiveReport(null, 0L, "no-report")
        assertEquals("one report says nothing", null, LineInfo().withSample(listOf(ok(20), none, none)).thane)
        assertEquals(12, LineInfo().withSample(listOf(ok(30), ok(12), ok(2))).thane)
        assertEquals("between two", 11, LineInfo().withSample(listOf(ok(10), ok(11))).thane)
        assertEquals("Harbour line normal, Thane line about 12 min late", LineInfo(2, 3).withSample(listOf(ok(12), ok(12))).words())
        assertEquals("Thane line is about 24 min late", LineInfo(2, 3, 24).alert()!!.title)
        assertNull(LineInfo(9, 3, 8).words())
        assertTrue(LineInfo(10, 3).isSlow)
        assertFalse(LineInfo(20, 3).isSlow)
    }

    // ---- health ----

    @Test
    fun twoBadDaysInARowMeanTrouble() {
        val bad = listOf(LiveReport(null, 0, "error"))
        val mon = LocalDate.of(2026, 12, 21)
        fun Health.rounds(day: LocalDate, n: Int, r: List<LiveReport> = bad) = (1..n).fold(this) { h, _ -> Health.parse(h.after(day, r).toJson()) }
        val one = Health().rounds(mon, 3)
        assertEquals(listOf(mon), one.badDays)
        assertNull(one.brokenSince(mon))
        assertEquals("two rounds are not enough", 1, one.rounds(mon.plusDays(1), 2).badDays.size)
        val two = one.rounds(mon.plusDays(1), 3)
        assertEquals(mon, two.brokenSince(mon.plusDays(2)))
        assertNull("one good report clears it", two.after(mon.plusDays(2), listOf(bad[0], LiveReport(0, 1, "ok"))).brokenSince(mon.plusDays(2)))
        assertEquals("a phone without internet says nothing", emptyList<LocalDate>(), Health().rounds(mon, 9, listOf(LiveReport(null, 0, "offline"))).badDays)
        assertNull("long ago", two.brokenSince(mon.plusDays(12)))
        for (junk in listOf(null, "", "{\"badDays\":[1,\"x\"],\"lastOkDay\":3}")) assertEquals(Health(), Health.parse(junk))
    }

    // ---- places ----

    @Test
    fun judgesThePlace() {
        assertEquals("Khandeshwar to Panvel", 3390.0, Places.metres(19.00735 to 73.09528, 18.98917 to 73.12122), 60.0)
        assertEquals("still", Places.judge(Fix(19.0150, 73.0953, 100.0), "KLMG"))
        assertEquals("unknown", Places.judge(Fix(19.0185, 73.0953, 100.0), "KLMG"))
        assertEquals("left", Places.judge(Fix(19.0215, 73.0953, 100.0), "KLMG"))
        assertEquals("unknown", Places.judge(Fix(19.0215, 73.0953, null), "KLMG"))
        assertEquals("unknown", Places.judge(Fix(19.0215, 73.0953, 10.0), "XXX"))
        assertEquals("he never left home", "KLMG", Places.stillAt(Fix(19.0080, 73.0955, 30.0), listOf("KLMG", "PNVL"), 1))
        assertNull("the next station does not count", Places.stillAt(Fix(18.9893, 73.1213, 30.0), listOf("KLMG", "PNVL"), 0))
    }

    @Test
    fun placeFilesHoldNoCoordinates() {
        var text: String? = null
        for (i in 0..50) text = Places.add(text, PlaceCheck(wed.minusDays(i.toLong()), "98029", "KLMG", "left", 448))
        assertEquals(40, Places.parse(text).size)
        text = Places.add(null, PlaceCheck(wed, "98029", "KLMG", "still", 448))
        assertEquals("[{\"date\":\"2026-12-23\",\"tripId\":\"98029\",\"station\":\"KLMG\",\"result\":\"still\",\"at\":448}]", text)
        val said = Places.answered(text, wed, "98029", "on")!!
        assertEquals("on", Places.parse(said).single().answer)
        assertNull(Places.answered(text, wed.plusDays(1), "98029", "on"))
        for (bad in listOf(null, "", "{", "{}", "[1,null,{}]")) assertTrue(Places.parse(bad).isEmpty())
    }

    // ---- wake log, update ----

    @Test
    fun theWakeLogKeepsSixty() {
        var text: String? = "{broken"
        for (i in 1L..70L) text = Wake.add(text, Wake(i, Wake.CHECK, 2, 900))
        val list = Json.parse(text!!) as List<*>
        assertEquals(60, list.size)
        assertEquals("{\"at\":70,\"why\":\"check\",\"net\":2,\"ms\":900}", Json.write(list.first()))
    }

    @Test
    fun onlyHisOwnReleaseIsAccepted() {
        val sha = "ab".repeat(32)
        fun file(apk: String = Update.FOLDER + "GoLocal.apk", code: String = "9", hash: String = sha, size: String = "6000000") =
            "{\"versionCode\":$code,\"versionName\":\"2.0.9\",\"apk\":\"$apk\",\"sha256\":\"$hash\",\"size\":$size,\"notes\":[\" New \",5,\"\"]}"
        val u = Update.parse(file())!!
        assertEquals(Update(9, "2.0.9", Update.FOLDER + "GoLocal.apk", sha, 6_000_000, listOf("New")), u)
        assertEquals("kept in the store and read again", u, Update.parse(u.toJson()))
        assertTrue(u.isNewer(8))
        assertFalse("the same version", u.isNewer(9))
        assertEquals("{\"available\":false,\"versionCode\":9,\"versionName\":\"2.0.9\",\"notes\":[\"New\"],\"size\":6000000,\"error\":null}", u.event(9))
        for (apk in listOf(
            "http://raw.githubusercontent.com/atharva26mane/GoLocal/release/GoLocal.apk", "https://raw.githubusercontent.com/atharva26mane/GoLocal/main/GoLocal.apk",
            "https://raw.githubusercontent.com/someone/GoLocal/release/GoLocal.apk", "https://example.com/GoLocal.apk", Update.FOLDER + "../main/GoLocal.apk",
            Update.FOLDER + "a/GoLocal.apk", Update.FOLDER + "GoLocal.apk?x=1", Update.FOLDER + "%2e%2e.apk", Update.FOLDER + "GoLocal.zip", Update.FOLDER, "not an address",
        )) assertNull(apk, Update.parse(file(apk)))
        for (bad in listOf(file(code = "0"), file(code = "\"9\""), file(hash = "abc"), file(size = "5"), file(size = "900000000"), "", "{}", "404: Not Found")) assertNull(bad, Update.parse(bad))
    }
}
