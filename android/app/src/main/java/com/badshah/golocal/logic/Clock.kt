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
    // Where his trains can end. Needed for "7:43 to Thane".
    "SNCR" to "Sanpada", "SNPD" to "Sanpada", "VSH" to "Vashi", "MNKD" to "Mankhurd", "CLA" to "Kurla",
    "VDLR" to "Wadala Road", "WDL" to "Wadala Road", "CSMT" to "CSMT", "CSTM" to "CSMT", "THN" to "Thane", "TUH" to "Turbhe",
    "BA" to "Bandra", "ADH" to "Andheri", "GMN" to "Goregaon",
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

/** What he marked in the calendar ("days" in the store): leave, holiday or a working day. */
data class DayMark(val kind: String) {
    val on: Boolean get() = kind == WORK

    companion object {
        const val LEAVE = "leave"
        const val HOLIDAY = "holiday"
        const val WORK = "work"

        fun parseAll(json: String?): Map<LocalDate, DayMark> {
            val out = HashMap<LocalDate, DayMark>()
            Json.obj(json)?.forEach { (key, value) ->
                val date = parseDate(key)
                val kind = Json.asMap(value)?.text("kind")
                if (date != null && (kind == LEAVE || kind == HOLIDAY || kind == WORK)) out[date] = DayMark(kind)
            }
            return out
        }
    }
}

/** The switch of today first, then the calendar, then Monday to Friday. A public holiday alone switches nothing off. */
fun isScheduleOn(date: LocalDate, override: TodayOverride?, marks: Map<LocalDate, DayMark> = emptyMap()): Boolean =
    if (override != null && override.date == date) override.on else marks[date]?.on ?: !isWeekend(date)

/** What the home-screen widget says. */
data class WidgetText(val on: Boolean, val title: String, val sub: String, val spoken: String) {
    companion object {
        /** [holiday]: the name of the public holiday on that date. */
        fun of(date: LocalDate, override: TodayOverride?, marks: Map<LocalDate, DayMark> = emptyMap(), holiday: String? = null): WidgetText {
            val mark = marks[date]?.takeIf { override == null || override.date != date }
            return when {
                isScheduleOn(date, override, marks) ->
                    WidgetText(true, "Schedule on", weekdayName(date), "Today's schedule is on. Tap for leave today")
                mark?.kind == DayMark.HOLIDAY -> WidgetText(false, "Holiday", holiday ?: "No alerts", OFF)
                mark == null && isWeekend(date) -> WidgetText(false, "Start today's schedule", weekdayName(date) + ", off by itself", OFF)
                else -> WidgetText(false, "Leave today", "No alerts", OFF)
            }
        }

        private const val OFF = "Schedule is off. Tap to start today"
    }
}

/** The daily timetable update belongs to the day that starts at 6:00. */
object SyncDue {
    private const val START_HOUR = 6L

    /** So many days ahead an alarm may lie. */
    const val LOOK_AHEAD = 10L

    fun isDue(lastOk: LocalDateTime?, now: LocalDateTime): Boolean = lastOk == null || lastOk < dayStart(now) || lastOk > now.plusHours(1)

    fun dayStart(now: LocalDateTime): LocalDateTime {
        val six = now.toLocalDate().atStartOfDay().plusHours(START_HOUR)
        return if (now < six) six.minusDays(1) else six
    }

    /**
     * A little after 6:00 on the next day that is on. Null when no day is on soon. A day whose update is already here
     * (he opened the app at 6:01) needs no alarm.
     */
    fun nextMorning(now: LocalDateTime, lastOk: LocalDateTime?, isOn: (LocalDate) -> Boolean): LocalDateTime? {
        for (i in 0L..LOOK_AHEAD) {
            val date = now.toLocalDate().plusDays(i)
            val six = date.atStartOfDay().plusHours(START_HOUR)
            val run = six.plusMinutes(2)
            val here = i == 0L && !isDue(lastOk, now) && lastOk != null && lastOk >= six
            if (now < run && !here && isOn(date)) return run
        }
        return null
    }

    fun nextMidnight(now: LocalDateTime): LocalDateTime = now.toLocalDate().plusDays(1).atStartOfDay().plusSeconds(5)
}
