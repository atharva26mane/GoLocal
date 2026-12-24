package com.badshah.golocal.logic

import com.badshah.golocal.logic.Kit.at
import com.badshah.golocal.logic.Kit.ms
import com.badshah.golocal.logic.Kit.plan
import com.badshah.golocal.logic.Kit.wed
import com.badshah.golocal.logic.Kit.words
import java.time.LocalDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The bag on the rack, and changing on the way: the 18:15 home, out at Juinagar for a CSMT train that is late. */
class HopTest {
    private val mine = WatchLeg("99", "trans", "DIGH", "JNJ", 1095, 1115, 1090, false, "PNVL")
    private val other = WatchLeg("98", "harbour", "JNJ", "KLMG", 1107, 1128, 1050, false, "PNVL")
    private val stay = "Stay in this train. It reaches Khandeshwar too, 6:56 by the timetable."
    private val day = WatchDay(
        wed, true, "home", listOf(mine, other), windowFrom = 1080, windowUntil = 1230, down = Down("KLMG"), ask = true,
        hops = listOf(Hop("99", stay, stay, 1136)), gap = 2, bag = "99", said = setOf("on:99"),
    )
    private val alone = day.copy(legs = listOf(mine.copy(to = "KLMG", arr = 1136)), hops = emptyList(), gap = null, down = Down("KLMG", true))

    private fun engine(d: WatchDay = day) = Kit.engine(Kit.week.copy(days = listOf(d)), tt = null)

    private fun state(late: Int, own: Int = 0) =
        AlertState(wed, lineDone = true, lastCheck = 1100, seen = mapOf("98" to AlertState.Seen(late, 0L), "99" to AlertState.Seen(own, 0L)))

    private fun WatchEngine.says(now: LocalDateTime, s: AlertState) = words(speak(now, s))

    @Test
    fun theBagRingsFiveMinutesBefore() {
        val e = engine(alone)
        assertEquals(at(18, 51), e.plan(at(18, 40), state(0)).leave)
        val out = e.speak(at(18, 51), state(0))
        assertEquals(listOf("Take your bag from the rack / Khandeshwar in 5 min."), words(out))
        assertEquals(listOf(Button("I have it", Tap.BAG, "99")), out.alerts.single().buttons)
        assertEquals(Sound.RING, e.voice(Alert.Kind.BAG).sound)
        assertEquals("then the last call, which says it again", at(18, 54), e.plan(at(18, 51), out.state).leave)
        assertEquals(listOf("Get down: Khandeshwar is next / In 2 min. Go to the door. Take your bag from the rack."), e.says(at(18, 54), out.state))
        val taken = e.told(at(18, 52), out.state, Tap.BAG, "99")
        assertEquals("he has it", listOf("Get down: Khandeshwar is next / In 2 min. Go to the door."), e.says(at(18, 54), taken))
        assertEquals("9 min late, also without net", at(19, 0), e.plan(at(18, 45), state(0, 9)).leave)
        assertEquals("no bag", at(18, 54), engine(alone.copy(bag = null)).plan(at(18, 40), state(0)).leave)
        assertEquals("he took it before", at(18, 54), e.plan(at(18, 40), state(0).copy(said = setOf("bag:99"))).leave)
        assertEquals("get down comes early enough itself", at(18, 50), Kit.engine(Kit.week.copy(days = listOf(alone), downHome = 6), tt = null).plan(at(18, 40), state(0)).leave)
        assertEquals("kept in the file", out.state, AlertState.parse(out.state.toJson(), wed))
    }

    @Test
    fun changeOnTheWay() {
        val e = engine()
        val s = state(11)
        assertEquals("a look before it", at(18, 27), e.plan(at(18, 25), s.copy(lastCheck = 1105)).check)
        assertEquals("bag first", at(18, 30), e.plan(at(18, 25), s).leave)
        val bag = e.speak(at(18, 30), s)
        assertEquals(listOf("Take your bag from the rack / Juinagar in 5 min."), words(bag))
        assertEquals(at(18, 33), e.plan(at(18, 30), bag.state).leave)
        val out = e.speak(at(18, 33), e.told(at(18, 31), bag.state, Tap.BAG, "99"))
        assertEquals(listOf("Get down: Juinagar is next / In 2 min. Go to the door. Then the 6:27 to Panvel, 11 min late."), words(out))
        assertEquals(listOf("I got down", "I stay in"), out.alerts.single().buttons.map { it.words })
        val off = e.told(at(18, 35), out.state, Tap.OFF, "99")
        assertEquals(Reply("Now catch the 6:27", "Look at the indicator for the Panvel train.", true), e.reply(at(18, 35), Tap.OFF, "99"))
        assertEquals("then at Khandeshwar, with the delay", at(18, 57), e.plan(at(18, 36), off).leave)
        assertEquals("SWITCH 6:38", e.note(at(18, 36), ms(at(18, 36)), off)?.title)
        assertEquals("the ringing ends when he taps in the app", true, Tap.HOP in e.settled(at(18, 35), off))
    }

    @Test
    fun theOtherTrainIsLost() {
        val e = engine()
        val out = e.speak(at(18, 33), state(7).copy(bagDone = "99 JNJ"))
        assertEquals(listOf("Don’t change at Juinagar / You can’t catch the 6:27 any more. $stay"), words(out))
        // He is not carried past his station: now it is his own train that counts, and the bag still lies there.
        assertEquals(at(18, 51), e.plan(at(18, 40), out.state).leave)
        assertEquals(listOf("Take your bag from the rack / Khandeshwar in 5 min."), e.says(at(18, 51), out.state))
        val s = out.state.copy(bagDone = "99 KLMG")
        assertEquals("Get down: Khandeshwar is next / In 2 min. Go to the door. Take your bag from the rack.", e.says(at(18, 54), s).single())
        assertEquals("STAY 6:56", e.note(at(18, 40), ms(at(18, 40)), s)?.title)
    }

    @Test
    fun heStaysInByHimself() {
        val e = engine()
        val s = e.told(at(18, 34), state(11).copy(hopDone = setOf("99"), bagDone = "99 JNJ"), Tap.STUCK, "99")
        assertEquals(Reply("Stay in this train", stay, true), e.reply(at(18, 34), Tap.STUCK, "99"))
        assertEquals(at(18, 51), e.plan(at(18, 40), s).leave)
        assertEquals("he got down after all", at(18, 57), e.plan(at(18, 40), e.told(at(18, 36), s, Tap.OFF, "99")).leave)
    }

    /** Nerul in the morning: no way to go on in the same train. */
    @Test
    fun aNormalChange() {
        val d = day.copy(hops = listOf(Hop("99", "Get down at Nerul 6:39.")), gap = null, bag = null)
        val e = engine(d)
        assertEquals(listOf("Get down: Juinagar is next / In 2 min. Go to the door. Then the 6:27 to Panvel, 11 min late."), e.says(at(18, 33), state(11)))
        val lost = e.speak(at(18, 33), state(5))
        assertEquals(listOf("Get down: Juinagar is next / In 2 min. Go to the door. The 6:27 is gone by then. Tap to choose the next one."), words(lost))
        assertEquals("choose", lost.alerts.single().screen)
        assertEquals("Get down at Nerul 6:39.", e.reply(at(18, 34), Tap.STUCK, "99").text)
        assertEquals("he is in the second one", 0, e.speak(at(18, 33), state(11).copy(said = setOf("on:98"))).alerts.size)
        assertNull("an older plan knows nothing of it", engine(d.copy(hops = emptyList())).plan(at(18, 25), state(11)).leave?.takeIf { it < at(18, 57) })
    }

    @Test
    fun theWebPartWritesIt() {
        val json = """{"dir":"home","legs":[{"tripId":"99","line":"trans","from":"DIGH","to":"JNJ","dep":1095,"arr":1115}],"gap":2,"bag":"99",
            "hops":[{"tripId":"99","stuck":"a","stay":null,"stayArr":null},{"x":1},{"tripId":98,"stuck":null,"stay":"b","stayArr":1136}]}"""
        val d = WatchDay.parse(Json.obj(json))!!
        assertEquals(listOf(Hop("99", "a"), Hop("98", null, "b", 1136)), d.hops)
        assertEquals(2, d.gap)
        assertEquals("99", d.bag)
    }
}
