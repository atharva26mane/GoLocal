package com.badshah.golocal.logic

import com.badshah.golocal.logic.Kit.at
import com.badshah.golocal.logic.Kit.engine
import com.badshah.golocal.logic.Kit.first
import com.badshah.golocal.logic.Kit.plan
import com.badshah.golocal.logic.Kit.wed
import com.badshah.golocal.logic.Kit.words
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** "Panvel: read the board", one minute before his first train comes in. */
class BoardTest {
    private val text = "It can go to Goregaon 7:39 or Thane 7:43."
    private val week = Kit.week.copy(routine = Kit.week.routine.copy(board = text), days = emptyList())
    private val riding = AlertState(wed, leaveDone = true, lastCallDone = true)

    @Test
    fun ringsOnceWhenTheTrainComesIn() {
        val e = engine(week)
        assertEquals(at(7, 27), e.plan(at(7, 24), riding).leave)
        assertEquals(0, e.speak(at(7, 26), riding).alerts.size)
        val out = e.speak(at(7, 27), riding)
        assertEquals(listOf("Panvel: read the board / $text"), words(out))
        assertEquals("never twice", 0, e.speak(at(7, 28), out.state).alerts.size)
        assertEquals("kept in the file", first.tripId, AlertState.parse(out.state.toJson(), wed).boardDone)
        assertEquals("then tomorrow morning", at(7, 10, 0, wed.plusDays(1)), e.plan(at(7, 28), out.state).leave)
    }

    @Test
    fun waitsForALateTrain() {
        val late = riding.copy(seen = mapOf(first.tripId to AlertState.Seen(6, 0L)))
        assertEquals(at(7, 33), engine(week).plan(at(7, 24), late).leave)
        val lost = riding.copy(seen = mapOf(first.tripId to AlertState.Seen(30, 0L)))
        assertEquals("the change is lost, there is another alert for that", 0, engine(week).speak(at(7, 44), lost).alerts.size)
    }

    @Test
    fun silentWhenThereIsNothingToAsk() {
        assertEquals(0, engine().speak(at(7, 27), riding).alerts.size)
        assertEquals(0, engine(week.copy(alerts = false)).speak(at(7, 27), riding).alerts.size)
        assertNull(WatchDay.parse(Json.obj("""{"dir":"office","legs":[],"windowFrom":0,"board":" "}"""))?.board)
    }
}
