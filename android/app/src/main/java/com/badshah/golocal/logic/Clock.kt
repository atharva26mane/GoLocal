package com.badshah.golocal.logic

import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime

private val DAYS = listOf("Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday")

private val STATIONS = mapOf(
    "PNVL" to "Panvel", "KLMG" to "Khandeshwar", "MANR" to "Mansarovar", "KHAG" to "Kharghar",
    "BEPR" to "Belapur", "SWDV" to "Seawoods", "NEU" to "Nerul", "JNJ" to "Juinagar", "TAPG" to "Turbhe",
    "KPHN" to "Koparkhairane", "GNSL" to "Ghansoli", "RABE" to "Rabale", "AIRL" to "Airoli",
    "DIGH" to "Digha Gaon", "TNA" to "Thane",
)

fun stationName(code: String): String = STATIONS[code] ?: code

/** 443 -> "7:23". Built by hand, so the digits stay the same in every phone language. */
fun fmt(minutes: Int): String {
    val m = ((minutes % 1440) + 1440) % 1440
    val hour = (m / 60) % 12
    return (if (hour == 0) 12 else hour).toString() + ":" + (m % 60).toString().padStart(2, '0')
}

/** 0 = Sunday, the same as in the timetable. */
fun weekday(date: LocalDate): Int = date.dayOfWeek.value % 7

fun weekdayName(date: LocalDate): String = DAYS[weekday(date)]

fun isWeekend(date: LocalDate): Boolean = weekday(date) == 0 || weekday(date) == 6

fun atMinute(date: LocalDate, minutes: Int): LocalDateTime = date.atStartOfDay().plusMinutes(minutes.toLong())

/** Whole minutes from the start of [date] to [now]. */
fun minutesOf(date: LocalDate, now: LocalDateTime): Int =
    Math.floorDiv(Duration.between(date.atStartOfDay(), now).seconds, 60L).toInt()

fun parseDate(text: String?): LocalDate? = try {
    if (text == null) null else LocalDate.parse(text)
} catch (e: java.time.format.DateTimeParseException) {
    null
}

/** "Leave today" or "start today's schedule". Counts only on its own date. */
data class TodayOverride(val date: LocalDate, val on: Boolean) {
    fun toJson(): String = Json.write(linkedMapOf("date" to date.toString(), "mode" to if (on) "on" else "off"))

    companion object {
        fun parse(json: String?): TodayOverride? {
            val o = Json.obj(json) ?: return null
            val date = parseDate(o.text("date")) ?: return null
            return when (o.text("mode")) {
                "on" -> TodayOverride(date, true)
                "off" -> TodayOverride(date, false)
                else -> null
            }
        }
    }
}

/** Monday to Friday by itself, unless he changed that one day. */
fun isScheduleOn(date: LocalDate, override: TodayOverride?): Boolean =
    if (override != null && override.date == date) override.on else !isWeekend(date)

/** What the home-screen widget says. */
data class WidgetText(val on: Boolean, val title: String, val sub: String, val spoken: String) {
    companion object {
        fun of(date: LocalDate, override: TodayOverride?): WidgetText = when {
            isScheduleOn(date, override) ->
                WidgetText(true, "Schedule on", weekdayName(date), "Today's schedule is on. Tap for leave today")
            isWeekend(date) ->
                WidgetText(false, "Start today's schedule", weekdayName(date) + ", off by itself", "Schedule is off. Tap to start today")
            else ->
                WidgetText(false, "Leave today", "No alerts", "Schedule is off. Tap to start today")
        }
    }
}

/** The daily timetable update belongs to the day that starts at 6:00. */
object SyncDue {
    private const val START_HOUR = 6L

    fun isDue(lastOk: LocalDateTime?, now: LocalDateTime): Boolean = lastOk == null || lastOk < dayStart(now) || lastOk > now.plusHours(1)

    fun dayStart(now: LocalDateTime): LocalDateTime {
        val six = now.toLocalDate().atStartOfDay().plusHours(START_HOUR)
        return if (now < six) six.minusDays(1) else six
    }

    /** A little after 6:00, so that the update of the day is already due then. */
    fun nextMorning(now: LocalDateTime): LocalDateTime {
        val run = now.toLocalDate().atStartOfDay().plusHours(START_HOUR).plusMinutes(2)
        return if (now < run) run else run.plusDays(1)
    }

    fun nextMidnight(now: LocalDateTime): LocalDateTime = now.toLocalDate().plusDays(1).atStartOfDay().plusSeconds(5)
}
