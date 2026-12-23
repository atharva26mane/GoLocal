package com.badshah.golocal.logic

import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SavedTripTest {
    private val wed = LocalDate.of(2026, 12, 23)
    private val trip = "{\"date\":\"2026-12-23\",\"dir\":\"office\",\"option\":{\"reachPlace\":521,\"legs\":[{\"tripId\":\"98029\",\"dep\":443}]},\"missed\":[],\"done\":false}"

    @Test
    fun theWidgetTellsTheSavedTrip() {
        val off = SavedTrip.switched(trip, wed, 420, false)!!
        assertEquals(true, Json.obj(off)!!["off"])
        assertEquals("nothing else changes", Json.obj(trip), Json.obj(off)!! - "off")
        assertNull("already marked", SavedTrip.switched(off, wed, 421, false))
        assertEquals("on again at once", Json.obj(trip), Json.obj(SavedTrip.switched(off, wed, 425, true)))
        assertNull("on again in the evening: this trip was not taken", SavedTrip.switched(off, wed, 1080, true))
    }

    @Test
    fun otherTripsStayAsTheyAre() {
        assertNull(SavedTrip.switched(trip, wed.plusDays(1), 420, false))
        assertNull(SavedTrip.switched(trip.replace("\"done\":false", "\"done\":true"), wed, 420, false))
        assertNull(SavedTrip.switched(trip, wed, 420, true))
        for (nothing in listOf(null, "", "null", "{", "[]")) assertNull(SavedTrip.switched(nothing, wed, 420, false))
    }
}
