package com.badshah.golocal.logic

import com.badshah.golocal.logic.Kit.at
import com.badshah.golocal.logic.Kit.first
import com.badshah.golocal.logic.Kit.home2
import com.badshah.golocal.logic.Kit.main
import com.badshah.golocal.logic.Kit.ms
import com.badshah.golocal.logic.Kit.plan
import com.badshah.golocal.logic.Kit.wed
import com.badshah.golocal.logic.Kit.words
import java.time.LocalDate
import java.time.LocalDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** "Get down", the question after it, his buttons, the steps they lead to, and the widget. */
class DownTest {
    private val back = "Get down at Thane 8:36. The 8:41 brings you back to Digha Gaon, 8:46."
    private val board = "It can go to Goregaon 7:39 or Thane 7:43. Yesterday it went to Goregaon. Then the 7:43 was on platform 3."
    private val day = Kit.morning.copy(down = Down("DIGH", stuck = back), ask = true, board = board)
    private val evening = Kit.evening(wed).copy(down = Down("KLMG"), ask = true)

    private fun week(d: WatchDay = day) = if (d.date == null) Kit.week.copy(routine = d) else Kit.week.copy(days = listOf(d))

    private fun engine(d: WatchDay = day, today: TodayOverride? = null) = Kit.engine(week(d), today)

    /** In the long train, with everything before it done. */
    private val riding = AlertState(wed, leaveDone = true, lastCallDone = true, lineDone = true, boardDone = first.tripId, lastCheck = 462)

    private fun late(min: Int, leg: WatchLeg = main) = riding.copy(seen = mapOf(leg.tripId to AlertState.Seen(min, 0L)))

    private fun WatchEngine.shown(now: LocalDateTime, s: AlertState) = note(now, ms(now), s)?.let { it.title + " / " + it.text + " / " + it.button?.words }

    // ---- when it calls ----

    @Test
    fun callsTwoMinutesBeforeHisStation() {
        val e = engine()
        assertEquals("the look before it", at(8, 23), e.plan(at(7, 45), riding).check)
        assertEquals("a loud alarm", at(8, 29), e.plan(at(7, 45), riding).leave)
        assertEquals(0, e.speak(at(8, 28), riding).alerts.size)
        val out = e.speak(at(8, 29), riding)
        assertEquals(listOf("Get down: Digha Gaon is next / In 2 min. Go to the door."), words(out))
        val alert = out.alerts.single()
        assertEquals(listOf(Button("I got down", "off", main.tripId), Button("Could not", "stuck", main.tripId)), alert.buttons)
        assertEquals("never twice", 0, e.speak(at(8, 30), out.state).alerts.size)
        assertEquals("kept in the file", main.tripId, AlertState.parse(out.state.toJson(), wed).downDone)
        assertEquals("the phone woke up a minute late", "In 1 min. Go to the door.", e.speak(at(8, 30), riding).alerts.single().text)
        assertEquals("Go to the door now.", e.speak(at(8, 32), riding).alerts.single().text)
        assertEquals("much too late", 0, e.speak(at(8, 33), riding.copy(askDone = main.tripId)).alerts.size)
        assertEquals("In 2 min. Go to the door. Take your bag from the rack.", engine(day.copy(down = Down("DIGH", true))).speak(at(8, 29), riding).alerts.single().text)
    }

    @Test
    fun hisOwnMinutesForEachWay() {
        val long = Kit.week.copy(routine = day, downOffice = 10, downHome = 4)
        val e = Kit.engine(long)
        assertEquals("a look before a long lead too", at(8, 18), e.plan(at(7, 45), riding).check)
        assertEquals(at(8, 21), e.plan(at(7, 45), riding).leave)
        val home = Kit.engine(long.copy(days = listOf(evening)))
        assertEquals(at(19, 17), home.plan(at(18, 40), riding.copy(downDone = null)).leave)
        // From Panvel to Khandeshwar it is only 5 minutes: not before he has got on.
        val short = evening.copy(legs = listOf(home2.copy(from = "PNVL", dep = home2.arr - 5)), windowFrom = home2.arr - 20)
        val s = AlertState(wed)
        val p = Kit.engine(long.copy(days = listOf(short), downHome = 10), tt = null).plan(atMinute(wed, home2.arr - 18), s)
        assertEquals(atMinute(wed, home2.arr - 4), p.leave)
    }

    @Test
    fun followsTheDelay() {
        val e = engine()
        val now = at(8, 23)
        val (ask, asked) = e.ask(now, ms(now), riding)
        assertEquals("only his own train", listOf(main.tripId), ask.trains.map { it.tripId })
        assertFalse(ask.line)
        val heard = e.hear(now, ms(now), asked, ask, Answers(mapOf(main.tripId to LiveReport(6, ms(now), "ok"))))
        assertEquals("no alert about it: he sits in it", 0, heard.alerts.size)
        assertEquals(at(8, 35), e.plan(at(8, 23, 5), heard.state).leave)
        assertEquals("one more look, because it is much later now", at(8, 29), e.plan(at(8, 23, 5), heard.state).check)
        val little = e.hear(now, ms(now), asked, ask, Answers(mapOf(main.tripId to LiveReport(2, ms(now), "ok"))))
        assertEquals(at(8, 31), e.plan(at(8, 23, 5), little.state).leave)
        assertEquals("no second look for two minutes, only the question", at(8, 35), e.plan(at(8, 23, 5), little.state).check)
        assertEquals("never a third look", 0, e.ask(at(8, 35), ms(at(8, 35)), heard.state.copy(downLooks = 2, seen = late(15).seen)).first.requests)
    }

    @Test
    fun withoutInternetTheLastKnownDelayCounts() {
        val e = engine()
        val s = late(4)
        val (ask, asked) = e.ask(at(8, 27), ms(at(8, 27)), s)
        assertEquals(1, ask.requests)
        val out = e.hear(at(8, 27), ms(at(8, 27)), asked, ask, Answers(mapOf(main.tripId to LiveReport(null, 0L, "offline"))))
        assertEquals(at(8, 33), e.plan(at(8, 28), out.state).leave)
        assertEquals("the site said no: no look, but the alert comes", at(8, 29), e.plan(at(8, 10), riding.copy(quietUntil = ms(at(9, 30)))).leave)
        assertEquals(at(8, 33), e.plan(at(8, 10), riding.copy(quietUntil = ms(at(9, 30)))).check)
    }

    @Test
    fun aVeryLateTrainStillCalls() {
        // The window ends at 9:30, he arrives at 9:41.
        val s = late(70)
        assertEquals(at(9, 39), engine().plan(at(9, 35), s).leave)
        assertEquals(1, engine().speak(at(9, 39), s).alerts.size)
    }

    @Test
    fun neverWhenThereIsNothingToCallFor() {
        val now = at(8, 29)
        val tomorrow = wed.plusDays(1)
        for ((why, e, s) in listOf(
            Triple("day off", engine(today = TodayOverride(wed, false)), riding),
            Triple("marked in the calendar", Kit.engine(week(), marks = mapOf(wed to DayMark("leave"))), riding),
            Triple("alerts are off", Kit.engine(week().copy(alerts = false)), riding),
            Triple("the web part says no", engine(day.copy(down = null, ask = false)), riding),
            Triple("he is out", engine(), riding.copy(said = setOf("off:" + main.tripId))),
            Triple("he said it in the app", engine(day.copy(said = setOf("off:" + main.tripId))), riding),
            Triple("he could not", engine(), riding.copy(said = setOf("stuck:" + main.tripId))),
            Triple("he stayed at home", engine(), riding.copy(asleep = Kit.engine(week()).planFor(wed)!!.key)),
        )) {
            assertEquals(why, 0, e.speak(now, s).alerts.size)
            assertTrue(why, e.plan(at(8, 20), s).leave.let { it == null || it.toLocalDate() >= tomorrow })
        }
        assertNull("on a day off nothing waits today", engine(today = TodayOverride(wed, false)).plan(at(7, 45), riding).check?.takeIf { it.toLocalDate() == wed })
        assertNotNull("the first train alone does not end it", engine().speak(now, riding.copy(said = setOf("off:" + first.tripId))).alerts.single())
    }

    @Test
    fun aPlanFromBeforeTheUpdateCallsToo() {
        fun parsed(more: String) = WatchDay.parse(Json.obj("""{"dir":"office","legs":[{"tripId":"1","line":"trans","from":"PNVL","to":"DIGH","dep":463,"arr":511}]$more}"""))!!
        assertEquals(Down("DIGH"), parsed("").down)
        assertNull(parsed(",\"down\":null").down)
        assertEquals(Down("DIGH", true, back), parsed(",\"down\":{\"station\":\"DIGH\",\"bag\":true,\"stuck\":\"$back\"},\"ask\":true,\"said\":[\"left\"]").down)
        assertEquals(setOf("left"), parsed(",\"said\":[\"left\"]").said)
        assertNull(parsed("").said)
        assertFalse(parsed("").ask)
        assertEquals(Down("DIGH"), WatchWeek.default(null).routine.down)
        val w = WatchWeek.parse("""{"v":2,"days":[],"routine":{"dir":"office","legs":[]},"sounds":{"down":"silent"},"downLead":{"office":5,"home":99}}""")!!
        assertEquals(listOf(5, 15), listOf(w.downOffice, w.downHome))
        assertEquals(Sound.SILENT, w.voice(Alert.Kind.DOWN).sound)
    }

    // ---- the question ----

    @Test
    fun asksOnceHowItWas() {
        val e = engine()
        val down = e.speak(at(8, 29), riding).state
        assertEquals(at(8, 33), e.plan(at(8, 30), down).check)
        assertEquals("no loud alarm for a question", at(7, 10, 0, wed.plusDays(1)), e.plan(at(8, 30), down).leave)
        val out = e.speak(at(8, 33), down)
        assertEquals("Was it easy to get down?", out.alerts.single().title)
        assertEquals(listOf("easy", "push"), out.alerts.single().buttons.map { it.what })
        assertEquals(0, e.speak(at(8, 34), out.state).alerts.size)
        assertEquals("nothing more today", wed.plusDays(1), e.plan(at(8, 34), out.state).check!!.toLocalDate())
        assertEquals("he is out: it still asks", 1, e.speak(at(8, 33), down.copy(said = setOf("off:" + main.tripId))).alerts.size)
        assertEquals("he told how it was", 0, e.speak(at(8, 33), e.told(at(8, 31), down, "easy", main.tripId)).alerts.size)
        assertEquals("he could not get down", 0, e.speak(at(8, 33), e.told(at(8, 31), down, "stuck", main.tripId)).alerts.size)
        assertEquals("the web part does not want it", 0, engine(day.copy(ask = false)).speak(at(8, 33), down).alerts.size)
        assertEquals("an hour later it is too late", 0, e.speak(at(9, 5), down).alerts.size)
    }

    // ---- his buttons ----

    @Test
    fun whatHeSaysMovesTheStepOn() {
        val e = engine()
        var s = AlertState(wed, leaveDone = true)
        assertEquals("LEAVE for the 7:23 / To Panvel, platform 1. Timetable only / I left", e.shown(at(7, 11), s))
        s = e.told(at(7, 11), s, "left", null)
        assertTrue("no last call", s.answered)
        assertEquals("WAIT 7:23 / To Panvel, platform 1. Timetable only / I got on", e.shown(at(7, 11), s))
        s = e.told(at(7, 21), s, "on", first.tripId)
        assertEquals("a minute early", "STAY 7:28 / Until Panvel. Then switch to the 7:43 / null", e.shown(at(7, 21), s))
        assertEquals("nothing to wake up for at 7:23", at(7, 28), e.plan(at(7, 21), s.copy(lineDone = true, lastCheck = 455, boardDone = first.tripId)).check)
        s = e.told(at(7, 27), s, "elsewhere", first.tripId)
        assertEquals("SWITCH 7:43 / Panvel: Thane train, look at the indicator / I got on", e.shown(at(7, 27), s))
        s = e.told(at(7, 36), s, "on", main.tripId)
        assertEquals("STAY 8:31 / Until Digha Gaon. Office 8:41 / I got a seat", e.shown(at(7, 36), s))
        s = e.told(at(7, 40), s, "seat", main.tripId)
        assertEquals("STAY 8:31 / Until Digha Gaon. Office 8:41 / null", e.shown(at(7, 40), s))
        assertEquals("GET DOWN 8:31 / Digha Gaon is next. Go to the door / I got down", e.shown(at(8, 29), s))
        s = AlertState.parse(e.told(at(8, 30), s, "off", main.tripId).toJson(), wed)
        assertNull(e.shown(at(8, 30), s))
        assertEquals("the alarm for the question is all that is left", at(8, 33), e.plan(at(8, 30), s).check)
    }

    @Test
    fun theBoardHasTwoAnswers() {
        val e = engine()
        val s = AlertState(wed, leaveDone = true, lastCallDone = true)
        val alert = e.speak(at(7, 27), s).alerts.single()
        assertEquals(listOf(Button("Thane", "thane", first.tripId), Button("Something else", "elsewhere", first.tripId)), alert.buttons)
        val same = e.told(at(7, 27), s, "thane", first.tripId)
        assertEquals("STAY 8:31 / Until Digha Gaon. Office 8:41 / I got a seat", e.shown(at(7, 27), same))
        assertEquals("asked and answered", 0, e.speak(at(7, 27), same).alerts.size)
        assertEquals(Reply("Saved. Stay in this train."), e.reply(at(7, 27), "thane", first.tripId))
        assertEquals(Reply("Get down. Catch the 7:43.", "Last time it was on platform 3. Look at the indicator.", true), e.reply(at(7, 27), "elsewhere", first.tripId))
        assertEquals("Look at the indicator for the Thane train.", engine(day.copy(board = "x")).reply(at(7, 27), "elsewhere", first.tripId).text)
        assertEquals(Reply("Get down and change", "", true), e.reply(at(7, 27), "elsewhere", "?"))
        // In the evening the same question at Thane.
        val home = engine(evening.copy(board = "x"))
        assertEquals("Panvel", home.speak(atMinute(wed, Kit.home1.arr - 1), s).alerts.single().buttons.first().words)
    }

    @Test
    fun couldNotGetDown() {
        val e = engine()
        assertEquals(Reply("Could not get down", back, true), e.reply(at(8, 31), "stuck", main.tripId))
        assertTrue(engine(day.copy(down = Down("DIGH"))).reply(at(8, 31), "stuck", main.tripId).text.startsWith("Get down at the next station."))
        val s = e.told(at(8, 31), riding.copy(downDone = main.tripId), "stuck", main.tripId)
        assertNull("the old way is over", e.shown(at(8, 31), s))
        assertTrue(e.plan(at(8, 31), s).check!!.toLocalDate() > wed)
        // The app was opened and has a way back: another train, so it calls again.
        val way = day.copy(date = wed, legs = listOf(main.copy(tripId = "B", from = "TNA", dep = 521, arr = 526)), down = Down("DIGH"), leaveAt = null, board = null)
        assertEquals(at(8, 44), Kit.engine(week(way), tt = null).plan(at(8, 35), s).leave)
        assertEquals(Reply("Saved"), e.reply(at(8, 31), "off", main.tripId))
    }

    @Test
    fun wordsWithoutATrainOrWithoutSenseChangeNothing() {
        val e = engine()
        for (what in listOf("on", "off", "seat", "stuck", "easy", "thane", "elsewhere")) assertEquals(riding, e.told(at(8, 0), riding, what, null))
        assertEquals(riding, e.told(at(8, 0), riding, "nonsense", "1"))
        assertEquals("a train of yesterday", riding, e.told(at(8, 0), riding, "thane", "1"))
        val tomorrow = e.told(at(7, 11, 0, wed.plusDays(1)), riding, "left", null)
        assertEquals(setOf("left"), tomorrow.said)
        assertEquals(wed.plusDays(1), tomorrow.date)
    }

    @Test
    fun whatHeSaidInTheAppCountsAsWell() {
        val said = engine(day.copy(date = wed, said = setOf("left", "on:" + first.tripId)))
        assertTrue(said.shown(at(7, 21), AlertState(wed))!!.startsWith("STAY 7:28"))
        assertEquals("no alert to leave: he is on his way", 0, said.speak(at(7, 12), AlertState(wed)).alerts.size)
        // The page has read all buttons, and he took one back there.
        val s = AlertState(wed, said = setOf("off:" + main.tripId))
        assertEquals(emptySet<String>(), said.handedOver(at(8, 0), s).said)
        assertEquals("an older web part tells nothing", s, engine(day.copy(date = wed)).handedOver(at(8, 0), s))
    }

    /** The phone rings, and he taps in the app instead of on the alert. */
    @Test
    fun anAnswerInTheAppEndsTheAlert() {
        val now = at(8, 30)
        // The change and the bag have their own tests.
        fun WatchEngine.done(t: LocalDateTime) = settled(t, riding) - listOf(Tap.HOP, Tap.BAG)
        assertEquals("nothing said: it stays", emptyList<String>(), engine().done(now))
        assertEquals(listOf("left"), engine(day.copy(date = wed, said = setOf("left"))).done(at(7, 11)))
        assertEquals(listOf("left", "thane"), engine(day.copy(date = wed, said = setOf("on:" + main.tripId))).done(at(7, 28)))
        assertEquals(listOf("left", "thane", "off"), engine(day.copy(date = wed, said = setOf("off:" + main.tripId))).done(now))
        assertEquals("he could not", listOf("off"), engine(day.copy(date = wed, down = null)).done(now))
        assertEquals("he is there", listOf("left", "thane", "off"), engine(day.copy(date = wed, legs = emptyList())).done(now))
    }

    @Test
    fun leavingEarlySilencesTheAlertToLeave() {
        val e = engine()
        val s = e.told(at(7, 6), AlertState(wed), "left", null)
        assertEquals(0, e.speak(at(7, 10), s).alerts.size)
        assertEquals("the board is next", at(7, 27), e.plan(at(7, 6), s).leave)
        assertEquals("not on a locked phone either", wed.plusDays(1), e.nextLeaveAlert(at(7, 6), s)!!.at.toLocalDate())
    }

    @Test
    fun aTrainHeIsInIsNotLookedForAnyMore() {
        val always = Kit.engine(week().copy(location = "always"), locate = true)
        val s = AlertState(wed, leaveDone = true, lineDone = true, lastCheck = 441, said = setOf("on:" + first.tripId))
        assertNull("he said that he is in it", always.ask(at(7, 28), 0L, s).first.place)
        val on = s.copy(said = setOf("on:" + main.tripId))
        assertEquals("the first one is over", emptyList<TrainRef>(), always.ask(at(7, 15), 0L, on.copy(lastCheck = 425)).first.trains)
        val now = at(7, 20)
        val out = always.hear(now, ms(now), on, Ask(false, emptyList(), emptyList(), null), Answers(Kit.live(first.tripId to 15, now = now)))
        assertEquals("so it cannot be late for him", 0, out.alerts.size)
    }

    // ---- reports of the page ----

    @Test
    fun aReportOfTheOpenAppCountsForTheClosedOne() {
        val e = engine()
        val now = at(8, 10)
        val s = e.pageHeard(now, riding, main.tripId, LiveReport(5, ms(now), "ok"))
        assertEquals(at(8, 34), e.plan(now, s).leave)
        assertEquals("not his train", riding, e.pageHeard(now, riding, "other", LiveReport(5, ms(now), "ok")))
        assertEquals("nothing to tell", riding, e.pageHeard(now, riding, main.tripId, LiveReport(null, 0L, "stale")))
    }

    // ---- bar and widget ----

    @Test
    fun theWayAsABar() {
        val e = engine()
        val way = e.step(at(7, 28), 0L, riding.copy(boardDone = null))!!.way!!
        assertEquals("train, change, train", listOf(5, 15, 48), way.parts.map { it.minutes })
        assertEquals(listOf(5, 20), way.changes)
        assertEquals("at the change now", 5, way.at)
        assertEquals(66, e.step(at(8, 29), 0L, riding)!!.way!!.at)
        assertEquals(0, e.step(at(7, 12), 0L, riding)!!.way!!.at)
    }

    @Test
    fun theWidgetNeverWakesThePhone() {
        val e = engine()
        // Everything it shows changes together with the lock screen. Only the walk and the end have a time of their own.
        assertEquals("walking to waiting", at(7, 18), e.plan(at(7, 10), AlertState(wed, leaveDone = true, lineDone = true), widget = true).widget)
        assertEquals("the end of the trip", at(8, 32), e.plan(at(7, 45), riding, widget = true).widget)
        assertEquals("then midnight", wed.plusDays(1).atTime(0, 0, 5), e.plan(at(8, 40), riding, widget = true).widget)
        // Without the lock screen it still changes, but only when the phone is awake.
        val off = Kit.engine(week().copy(lockStep = false))
        assertEquals(at(7, 43), off.plan(at(7, 30), riding, widget = true).widget)
        assertNull(off.step(at(7, 45), 0L, riding))
        assertEquals("Digha Gaon 8:31", off.note(at(7, 45), 0L, riding)!!.brief)
        assertNull("no widget, no alarm for it", e.plan(at(7, 45), riding).widget)
        assertEquals("day off: midnight only", wed.plusDays(1).atTime(0, 0, 5), engine(today = TodayOverride(wed, false)).plan(at(7, 45), riding, widget = true).widget)
    }

    @Test
    fun theLinesOfTheWidget() {
        val e = engine()
        fun brief(now: LocalDateTime) = e.note(now, 0L, riding)!!.let { it.step.word + ": " + it.brief }
        assertEquals("LEAVE: Now, for the 7:23", brief(at(7, 10)))
        assertEquals("WAIT: 7:23, platform 1", brief(at(7, 19)))
        assertEquals("STAY: Panvel 7:28", brief(at(7, 23)))
        assertEquals("SWITCH: Thane 7:43", brief(at(7, 30)))
        assertEquals("STAY: Digha Gaon 8:31", brief(at(8, 0)))
        assertEquals("GET DOWN: Digha Gaon is next", brief(at(8, 29)))
    }

    /** What he can press is always something that the web part understands. */
    @Test
    fun everyButtonIsAnAnswer() {
        val e = engine()
        val own = setOf(Button.NOT_TODAY, Button.MISSED, Button.ON_IT)
        for (minute in 420..520) {
            val now = atMinute(wed, minute)
            for (s in listOf(AlertState(wed), riding, late(9), AlertState(wed, leaveDone = true, said = setOf("on:" + first.tripId)))) {
                val note = e.note(now, ms(now), s)
                val buttons = listOfNotNull(note?.button) + e.speak(now, s).alerts.flatMap { it.buttons }
                for (b in buttons) assertTrue("$b", b.what in Tap.ALL || b.what in own)
                if (note != null) {
                    assertFalse(note.title, '\u2013' in note.title + note.text || '\u2014' in note.title + note.text)
                    assertTrue(note.text, note.text.length <= 60)
                }
            }
        }
    }

    private fun date(d: LocalDateTime?): LocalDate? = d?.toLocalDate()

    @Test
    fun tomorrowStartsClean() {
        val s = riding.copy(downDone = main.tripId, askDone = main.tripId, downLook = 503, downLooks = 2, said = setOf("off:" + main.tripId))
        val plan = engine().plan(at(8, 40), s)
        assertEquals(wed.plusDays(1), date(plan.leave))
        val thu = wed.plusDays(1)
        assertEquals(at(8, 29, 0, thu), engine().plan(at(7, 45, 0, thu), s.on(thu).copy(leaveDone = true, lastCallDone = true, boardDone = first.tripId)).leave)
    }
}
