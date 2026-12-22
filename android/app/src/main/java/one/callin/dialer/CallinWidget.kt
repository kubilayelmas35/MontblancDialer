package one.callin.dialer

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.time.LocalTime
import java.time.format.DateTimeFormatter

class CallinWidget : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, manager: AppWidgetManager, ids: IntArray) {
        paint(ctx, manager, ids)
    }

    companion object {
        fun push(ctx: Context, session: Session, view: FloorView) {
            val de = session.lang == "de"
            val o = JSONObject()
                .put("de", de)
                .put("floor", view.floor)
                .put("title", session.firmName.ifBlank { session.name.ifBlank { "callin.one" } })
                .put("at", LocalTime.now().format(DateTimeFormatter.ofPattern("HH:mm")))
            if (view.floor) {
                o.put("a", view.talk ?: -1).put("b", view.ready ?: -1).put("c", view.today ?: -1)
            }
            val next = view.appts.firstOrNull()
            if (next != null) {
                o.put("next", listOf(next.whenText, next.who).filter { it.isNotBlank() }.joinToString(" · "))
                o.put("nextCamp", next.camp)
            }
            o.put("count", view.appts.size)
            Store.saveWidget(ctx, o.toString())
            val manager = AppWidgetManager.getInstance(ctx)
            val ids = manager.getAppWidgetIds(ComponentName(ctx, CallinWidget::class.java))
            if (ids.isNotEmpty()) paint(ctx, manager, ids)
        }

        private fun paint(ctx: Context, manager: AppWidgetManager, ids: IntArray) {
            val data = try {
                JSONObject(Store.widget(ctx) ?: "{}")
            } catch (_: Exception) {
                JSONObject()
            }
            val de = data.optBoolean("de")
            val floor = data.optBoolean("floor")
            val v = RemoteViews(ctx.packageName, R.layout.widget_callin)
            v.setTextViewText(R.id.w_title, data.optString("title").ifBlank { "callin.one" })
            v.setTextViewText(R.id.w_at, data.optString("at"))
            fun num(k: String): String = data.optInt(k, -1).let { if (it < 0) "–" else it.toString() }
            if (floor) {
                v.setViewVisibility(R.id.w_nums, View.VISIBLE)
                v.setTextViewText(R.id.w_a, num("a"))
                v.setTextViewText(R.id.w_b, num("b"))
                v.setTextViewText(R.id.w_c, num("c"))
                v.setTextViewText(R.id.w_a_l, if (de) "Gespräch" else "Görüşme")
                v.setTextViewText(R.id.w_b_l, if (de) "Bereit" else "Hazır")
                v.setTextViewText(R.id.w_c_l, if (de) "Heute" else "Bugün")
            } else {
                v.setViewVisibility(R.id.w_nums, View.GONE)
            }
            val next = data.optString("next")
            val label = if (de) "Nächster Termin" else "Sıradaki randevu"
            v.setTextViewText(
                R.id.w_next,
                if (next.isBlank()) (if (de) "Kein Termin in der Reihe" else "Sırada randevu yok") else "$label: $next",
            )
            val open = Intent(ctx, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                if (floor) putExtra(MainActivity.EXTRA_PAGE, "supervisor") else putExtra(MainActivity.EXTRA_PAGE, "takvim")
            }
            v.setOnClickPendingIntent(R.id.w_root, PendingIntent.getActivity(ctx, 61, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
            ids.forEach { manager.updateAppWidget(it, v) }
        }
    }
}
