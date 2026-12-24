package com.badshah.golocal.logic

import com.badshah.golocal.logic.Kit.wed
import java.util.concurrent.CountDownLatch
import kotlin.concurrent.thread
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Buttons that he presses while the app is closed must never get lost and never count twice. */
class TapsTest {
    @get:Rule
    val folder = TemporaryFolder()

    private val store by lazy { KvStore(folder.root) }
    private val box by lazy { TapBox(store) }

    private fun words(text: String? = store.get(TapBox.KEY)) =
        (Json.parse(text ?: "[]") as List<*>).map { Json.asMap(it)!! }.map { it.text("what") + (it.text("tripId")?.let { id -> ":$id" } ?: "") }

    private fun tap(what: String, trip: String? = null, at: Int = 430) = Tap(wed, at, what, trip)

    @Test
    fun theShapeIsTheOneOfTheWebPart() {
        assertTrue(box.isEmpty())
        assertNull(box.give())
        assertTrue(box.add(tap(Tap.LEFT)))
        assertTrue(box.add(tap(Tap.ON, "98029", 443)))
        assertEquals("[{\"date\":\"2026-12-23\",\"at\":430,\"what\":\"left\"},{\"date\":\"2026-12-23\",\"at\":443,\"what\":\"on\",\"tripId\":\"98029\"}]", store.get("answers"))
        assertFalse(box.isEmpty())
    }

    @Test
    fun twoFastTapsAreOneAnswer() {
        box.add(tap(Tap.OFF, "99018", 509))
        box.add(tap(Tap.OFF, "99018", 509))
        box.add(tap(Tap.EASY, "99018", 513))
        assertEquals(listOf("off:99018", "easy:99018"), words())
    }

    @Test
    fun aTapWhileThePageReadsStays() {
        box.add(tap(Tap.LEFT))
        assertEquals(listOf("left"), words(box.give()))
        box.add(tap(Tap.ON, "98029"))
        box.put("[]")
        assertEquals("only what the page has seen is gone", listOf("on:98029"), words())
        assertEquals(listOf("on:98029"), words(box.give()))
        box.put("[]")
        assertTrue(box.isEmpty())
        // The same words once more, read once, written twice.
        box.add(tap(Tap.LEFT))
        box.put("[]")
        assertEquals("the page never saw this one", listOf("left"), words())
    }

    @Test
    fun manyThreadsLoseNothing() {
        val start = CountDownLatch(1)
        val seen = ArrayList<String>()
        val writers = (1..4).map { n -> thread { start.await(); for (i in 1..8) box.add(tap(Tap.ON, "$n-$i")) } }
        val page = thread {
            start.await()
            repeat(20) {
                seen.addAll(words(box.give()))
                box.put("[]")
            }
        }
        start.countDown()
        (writers + page).forEach { it.join() }
        seen.addAll(words(box.give()))
        assertEquals("each one exactly once", (1..4).flatMap { n -> (1..8).map { "on:$n-$it" } }.sorted(), seen.sorted())
    }

    @Test
    fun oldAndBrokenThingsGo() {
        store.set("answers", "{broken")
        assertTrue(box.add(tap(Tap.LEFT)))
        assertEquals(listOf("left"), words())
        box.add(Tap(wed.plusDays(1), 430, Tap.LEFT))
        assertEquals("yesterday is over", 1, words().size)
        assertTrue(store.get("answers")!!.contains("2026-12-24"))
        for (i in 1..60) box.add(Tap(wed.plusDays(1), 430, Tap.ON, "$i"))
        assertEquals("it does not grow for ever", 40, words().size)
    }

    // ---- sounds ----

    @Test
    fun howEachAlertCalls() {
        val sounds = Sounds.parse(Json.obj("""{"leave":"vibrate","board":"silent","down":"ring","late":"loud"}"""))
        assertEquals(mapOf("leave" to Sound.VIBRATE, "board" to Sound.SILENT, "down" to Sound.RING), sounds)
        val week = Kit.week.copy(sounds = sounds)
        assertEquals(Voice(Sound.VIBRATE), week.voice(Alert.Kind.LEAVE))
        assertEquals("his reminder is the same alert", Voice(Sound.VIBRATE), week.voice(Alert.Kind.REMINDER))
        assertEquals(Voice(Sound.SILENT), week.voice(Alert.Kind.BOARD))
        assertEquals(Voice(Sound.RING), week.voice(Alert.Kind.DOWN))
        assertEquals("a word that nobody knows", Voice(Sound.VIBRATE), week.voice(Alert.Kind.SIGN))
        assertEquals(Voice(Sound.SILENT), week.voice(Alert.Kind.ASK))
        assertEquals("news about the timetable", Voice(null), week.voice(Alert.Kind.UPDATE))
    }

    /** The app updates itself at night. The 7:10 must sound as before until he opens the app. */
    @Test
    fun aPlanFromBeforeTheUpdateSoundsAsBefore() {
        val old = Kit.week.copy(vibrate = false)
        for (kind in listOf(Alert.Kind.LEAVE, Alert.Kind.BOARD, Alert.Kind.LATE)) assertEquals(Voice(null, false), old.voice(kind))
        assertEquals("missing his station is worse than a sound", Sound.RING, old.voice(Alert.Kind.DOWN).sound)
        assertEquals(Sound.SILENT, old.voice(Alert.Kind.ASK).sound)
        assertNull(Sounds.parse(null))
        assertNull(Sounds.parse(Json.obj("{}")))
    }

    @Test
    fun patternsCanBeToldApart() {
        assertEquals(Sounds.IDS.size, Sounds.IDS.map { Sounds.pattern(it).toList() }.toSet().size)
        // Android reads it as wait, buzz, wait, buzz: it must end with a buzz.
        for (id in Sounds.IDS) assertTrue(id, Sounds.pattern(id).size % 2 == 0)
    }

    @Test
    fun anAlertSurvivesTheAlarmThatEndsTheRinging() {
        val e = Kit.engine()
        for (id in Sounds.IDS) {
            val alert = e.sample(id, wed)
            assertEquals("settings-alerts", alert.screen)
            assertEquals("a try is no answer", emptyList<Button>(), alert.buttons)
            assertTrue(alert.text, alert.text.endsWith(" This is a test."))
            assertEquals(id, alert.kind.sound)
        }
        val alert = Alert(Alert.Kind.DOWN, "a \"b\"", "c", "main", 0, "9", listOf(Button("I got down", Tap.OFF, "9"), Button("x", Tap.LEFT)))
        assertEquals(alert, Alert.parse(alert.toJson()))
        for (bad in listOf(null, "", "{}", "{\"kind\":\"NOPE\",\"title\":\"a\",\"text\":\"b\"}")) assertNull(Alert.parse(bad))
    }
}
