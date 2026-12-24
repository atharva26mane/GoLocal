package com.badshah.golocal

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import com.badshah.golocal.logic.AlertState
import com.badshah.golocal.logic.Reminder
import com.badshah.golocal.logic.SavedTrip
import com.badshah.golocal.logic.Step
import com.badshah.golocal.logic.StepNote
import com.badshah.golocal.logic.TodayOverride
import com.badshah.golocal.logic.WatchWeek
import com.badshah.golocal.logic.Watches
import com.badshah.golocal.logic.WidgetText
import com.badshah.golocal.logic.isScheduleOn
import java.time.LocalDate
import java.time.LocalDateTime

/** Today's schedule on or off. Used by the widget, by the switch in the app and by the button in the alert. */
internal object Today {
    fun current(context: Context): TodayOverride? = Watches.override(Phone.store(context))

    /** Saves the text of the web part. "" or anything unreadable means: nothing special today. */
    fun write(context: Context, json: String) {
        val store = Phone.store(context)
        if (TodayOverride.parse(json) == null) store.remove(Phone.TODAY) else store.set(Phone.TODAY, json)
    }

    /** Brings widget, alarms, shown alerts and the lock screen in line with what is saved. */
    fun apply(context: Context) {
        val today = LocalDate.now()
        if (!isScheduleOn(today, current(context), Watches.marks(Phone.store(context)))) {
            // "Leave today" means everything. A reminder that he sets on a free day is another thing.
            if (current(context)?.let { it.date == today && !it.on } == true) Phone.store(context).remove(Reminder.KEY)
            Notifier.clearTrip(context)
            SyncJob.cancel(context)
        }
        SwitchWidget.refresh(context)
        AlertRunner(context).planChanged()
    }

    /** The switch on the widget. */
    fun toggle(context: Context) = switch(context, !isScheduleOn(LocalDate.now(), current(context), Watches.marks(Phone.store(context))))

    @Synchronized
    fun switch(context: Context, on: Boolean) {
        val now = LocalDateTime.now()
        val today = now.toLocalDate()
        val store = Phone.store(context)
        SavedTrip.switched(store.get(SavedTrip.KEY), today, now.hour * 60 + now.minute, on)?.let { store.set(SavedTrip.KEY, it) }
        // Like in the app: nothing is stored when it is what the day does by itself.
        val json = if (isScheduleOn(today, null, Watches.marks(store)) == on) "" else TodayOverride(today, on).toJson()
        write(context, json)
        apply(context)
        Events.send("today", json)
    }
}

/**
 * The home-screen widget. Normally it is the switch for today. During a trip it shows the step, in its colour, and the one
 * button of that step, which answers without opening the app. Tapping anything else opens the app.
 */
class SwitchWidget : AppWidgetProvider() {
    /** Reads the plan and the timetable, so not on the main thread. */
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = finishLater(context) { refresh(it) }

    /** The first widget needs the midnight alarm, and without a widget there must be none. */
    override fun onEnabled(context: Context) = Phone.inBackground { Alarms.reschedule(context.applicationContext) }

    override fun onDisabled(context: Context) = Phone.inBackground { Alarms.reschedule(context.applicationContext) }

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == TOGGLE) finishLater(context) { Today.toggle(it) } else super.onReceive(context, intent)
    }

    companion object {
        const val TOGGLE = "com.badshah.golocal.widget.TOGGLE"

        private fun ids(context: Context): IntArray =
            AppWidgetManager.getInstance(context)?.getAppWidgetIds(ComponentName(context, SwitchWidget::class.java)) ?: IntArray(0)

        fun isThere(context: Context): Boolean = ids(context).isNotEmpty()

        /** The words for today. */
        fun wordsOf(context: Context): WidgetText {
            val store = Phone.store(context)
            val today = LocalDate.now()
            return WidgetText.of(today, Watches.override(store), Watches.marks(store), WatchWeek.parse(store.get(Watches.WEEK))?.days?.firstOrNull { it.date == today }?.holiday)
        }

        /** The step of a running trip, or null. */
        private fun stepOf(context: Context): StepNote? {
            val now = LocalDateTime.now()
            val state = AlertState.parse(Phone.store(context).get(Phone.ALERT_STATE), now.toLocalDate())
            return Phone.engine(context).note(now, System.currentTimeMillis(), state)
        }

        fun refresh(context: Context) {
            if (isThere(context)) show(context, stepOf(context))
        }

        /** [note]: null when no trip is running. */
        internal fun show(context: Context, note: StepNote?) {
            val manager = AppWidgetManager.getInstance(context) ?: return
            val views = if (note == null) views(context) else stepViews(context, note)
            for (id in ids(context)) manager.updateAppWidget(id, views)
        }

        /** Asks the launcher to put the widget on the home screen. False when this launcher cannot do that. */
        fun pin(context: Context): Boolean {
            val manager = AppWidgetManager.getInstance(context) ?: return false
            if (!manager.isRequestPinAppWidgetSupported) return false
            val extras = Bundle().apply { putParcelable(AppWidgetManager.EXTRA_APPWIDGET_PREVIEW, views(context)) }
            return manager.requestPinAppWidget(ComponentName(context, SwitchWidget::class.java), extras, null)
        }

        /**
         * The colours are in the layouts and have a night version, so the launcher shows the right ones by itself
         * when the phone changes between light and dark.
         */
        internal fun views(
            context: Context,
            words: WidgetText = wordsOf(context),
        ): RemoteViews {
            val views = RemoteViews(context.packageName, if (words.on) R.layout.widget_on else R.layout.widget_off)
            views.setTextViewText(R.id.widget_title, words.title)
            views.setTextViewText(R.id.widget_sub, words.sub)
            views.setContentDescription(R.id.widget_switch, words.spoken)
            views.setOnClickPendingIntent(
                R.id.widget_switch,
                PendingIntent.getBroadcast(
                    context,
                    0,
                    Intent(context, SwitchWidget::class.java).setAction(TOGGLE),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                ),
            )
            views.setOnClickPendingIntent(android.R.id.background, Notifier.open(context, "main", OPEN_CODE))
            return views
        }

        /** One look for a widget of one row and one for a higher one. Android takes the bigger one that fits. */
        internal fun stepViews(context: Context, note: StepNote): RemoteViews = RemoteViews(
            mapOf(
                SizeF(110f, 40f) to stepView(context, note, R.layout.widget_step),
                SizeF(180f, 155f) to stepView(context, note, R.layout.widget_step_high),
            ),
        )

        internal fun stepView(context: Context, note: StepNote, layout: Int): RemoteViews {
            val views = RemoteViews(context.packageName, layout)
            val ink = note.step.ink
            views.setInt(android.R.id.background, "setBackgroundResource", card(note.step))
            views.setTextViewText(R.id.widget_title, note.step.word)
            views.setTextColor(R.id.widget_title, ink)
            views.setTextViewText(R.id.widget_sub, note.brief)
            views.setTextColor(R.id.widget_sub, ink)
            views.setOnClickPendingIntent(android.R.id.background, Notifier.open(context, note.screen, OPEN_CODE))
            val button = note.button
            views.setViewVisibility(R.id.widget_button, if (button == null) View.GONE else View.VISIBLE)
            if (button != null) {
                views.setTextViewText(R.id.widget_button, button.words)
                // The same two colours, the other way round.
                views.setInt(R.id.widget_button, "setBackgroundResource", buttonCard(note.step))
                views.setTextColor(R.id.widget_button, note.step.color)
                views.setOnClickPendingIntent(R.id.widget_button, Notifier.press(context, button, Notifier.ID_WIDGET, 0))
            }
            return views
        }

        private fun card(step: Step): Int = when (step) {
            Step.LEAVE -> R.drawable.widget_leave
            Step.WAIT -> R.drawable.widget_wait
            Step.SWITCH -> R.drawable.widget_switch
            Step.STAY -> R.drawable.widget_stay
            Step.DOWN -> R.drawable.widget_down
        }

        private fun buttonCard(step: Step): Int = when (step) {
            Step.LEAVE -> R.drawable.widget_leave_button
            Step.WAIT -> R.drawable.widget_wait_button
            Step.SWITCH -> R.drawable.widget_switch_button
            Step.STAY -> R.drawable.widget_stay_button
            Step.DOWN -> R.drawable.widget_down_button
        }

        private const val OPEN_CODE = 100
    }
}
