package one.callin.dialer

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject

/** Widget verisi: LiveNotifService her turda yazar, tüm widget'lar aynı kaynaktan okur. */
class WData(private val o: JSONObject, private val t: JSONObject) {
    val de: Boolean = o.optBoolean("de")
    val floor: Boolean = o.optBoolean("floor")
    val has: Boolean = o.length() > 0
    val title: String = o.optString("title").ifBlank { "callin.one" }
    val at: String = o.optString("at")
    val next: String = o.optString("next")

    fun n(key: String): Int = o.optInt(key, -1)
    fun task(key: String): Int = t.optInt(key, -1)
    fun count(): Int = o.optInt("count", 0)

    fun appt(i: Int): Triple<String, String, String>? {
        val row = o.optJSONArray("appts")?.optJSONObject(i) ?: return null
        return Triple(row.optString("when"), row.optString("who"), row.optString("camp"))
    }

    fun res(i: Int): Pair<String, String> {
        val row = o.optJSONArray("appts")?.optJSONObject(i) ?: return "" to ""
        return row.optString("res") to row.optString("col")
    }

    fun tr(tr: String, de: String): String = if (this.de) de else tr
    fun num(key: String): String = n(key).let { if (it < 0) "–" else it.toString() }
}

object Widgets {
    private val providers = listOf(
        CallinWidget::class.java,
        WidgetLive::class.java,
        WidgetToday::class.java,
        WidgetNext::class.java,
        WidgetList::class.java,
        WidgetStrip::class.java,
        WidgetGrid::class.java,
        WidgetTasks::class.java,
        WidgetQuick::class.java,
    )

    fun data(ctx: Context): WData {
        val main = try { JSONObject(Store.widget(ctx) ?: "{}") } catch (_: Exception) { JSONObject() }
        val tasks = try { JSONObject(Store.widgetTasks(ctx) ?: "{}") } catch (_: Exception) { JSONObject() }
        return WData(main, tasks)
    }

    fun refresh(ctx: Context) {
        val manager = AppWidgetManager.getInstance(ctx)
        providers.forEach { cls ->
            val ids = manager.getAppWidgetIds(ComponentName(ctx, cls))
            if (ids.isNotEmpty()) (cls.getDeclaredConstructor().newInstance() as BaseWidget).paint(ctx, manager, ids)
        }
        if (Store.session(ctx)?.isFloorAdmin() != true) Board.paintHub(ctx)
    }

    // Yönetici widget'ları temsilcinin widget listesinde hiç görünmez. Oturum kapanınca dokunulmaz: yöneticinin yerleşik widget'ı silinmesin.
    fun gate(ctx: Context) {
        val session = Store.session(ctx) ?: return
        val want = if (session.isFloorAdmin()) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED
        val pm = ctx.packageManager
        listOf(WidgetCal::class.java, WidgetWork::class.java, WidgetFloor::class.java).forEach { cls ->
            val name = ComponentName(ctx, cls)
            try {
                if (pm.getComponentEnabledSetting(name) != want) pm.setComponentEnabledSetting(name, want, PackageManager.DONT_KILL_APP)
            } catch (_: Exception) {
            }
        }
    }

    fun open(ctx: Context, code: Int, page: String): PendingIntent {
        val intent = Intent(ctx, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(MainActivity.EXTRA_PAGE, page)
        }
        return PendingIntent.getActivity(ctx, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
}

abstract class BaseWidget : AppWidgetProvider() {
    abstract val layout: Int
    abstract val code: Int
    abstract fun bind(ctx: Context, v: RemoteViews, d: WData)
    open fun page(d: WData): String = if (d.floor) "supervisor" else "takvim"

    override fun onUpdate(ctx: Context, manager: AppWidgetManager, ids: IntArray) {
        paint(ctx, manager, ids)
    }

    override fun onAppWidgetOptionsChanged(ctx: Context, manager: AppWidgetManager, id: Int, newOptions: android.os.Bundle?) {
        paint(ctx, manager, intArrayOf(id))
    }

    fun build(ctx: Context, d: WData): RemoteViews {
        colorCtx = ctx
        val v = RemoteViews(ctx.packageName, layout)
        v.setOnClickPendingIntent(R.id.w_root, Widgets.open(ctx, code, page(d)))
        if (layout != R.layout.widget_strip && layout != R.layout.widget_quick) {
            v.setTextViewText(R.id.w_title, d.title)
            v.setTextViewText(R.id.w_at, d.at)
        }
        bind(ctx, v, d)
        return v
    }

    fun paint(ctx: Context, manager: AppWidgetManager, ids: IntArray) {
        val d = Widgets.data(ctx)
        ids.forEach { id -> manager.updateAppWidget(id, build(ctx, d)) }
    }

    protected fun RemoteViews.text(id: Int, value: String, color: Int? = null) {
        setTextViewText(id, value)
        if (color != null) setTextColor(id, ctxColor(color))
    }

    private var colorCtx: Context? = null
    private fun ctxColor(res: Int): Int = colorCtx!!.getColor(res)

    protected fun hint(d: WData): String = d.tr("Uygulamayı açıp giriş yapın", "App öffnen und anmelden")
}

/** Genel bakış 3x2: görüşme / hazır / bugün + sıradaki randevu. */
class CallinWidget : BaseWidget() {
    override val layout = R.layout.widget_callin
    override val code = 61

    override fun bind(ctx: Context, v: RemoteViews, d: WData) {
        if (d.floor) {
            v.text(R.id.w_a, d.num("talk")); v.text(R.id.w_a_l, d.tr("Görüşme", "Gespräch"))
            v.text(R.id.w_b, d.num("ready")); v.text(R.id.w_b_l, d.tr("Hazır", "Bereit"))
            v.text(R.id.w_c, d.num("today")); v.text(R.id.w_c_l, d.tr("Bugün", "Heute"))
        } else {
            v.text(R.id.w_a, d.num("today")); v.text(R.id.w_a_l, d.tr("Bugün", "Heute"))
            v.text(R.id.w_b, d.num("hour")); v.text(R.id.w_b_l, d.tr("Bu saat", "Diese Std."))
            v.text(R.id.w_c, d.count().toString()); v.text(R.id.w_c_l, d.tr("Sırada", "Offen"))
        }
        val label = d.tr("Sıradaki randevu", "Nächster Termin")
        v.setTextViewText(
            R.id.w_next,
            if (!d.has) hint(d)
            else if (d.next.isBlank()) d.tr("Sırada randevu yok", "Kein Termin in der Reihe")
            else "$label: ${d.next}",
        )
    }

    companion object {
        fun push(ctx: Context, session: Session, view: FloorView) {
            val o = JSONObject()
                .put("de", session.lang == "de")
                .put("floor", view.floor)
                .put("title", session.firmName.ifBlank { session.name.ifBlank { "callin.one" } })
                .put("at", java.time.LocalTime.now().format(java.time.format.DateTimeFormatter.ofPattern("HH:mm")))
            fun put(k: String, n: Int?) { o.put(k, n ?: -1) }
            put("live", view.live); put("ring", view.ring); put("talk", view.talk); put("calling", view.calling)
            put("ready", view.ready); put("wrap", view.wrap); put("pause", view.pause); put("busy", view.busy)
            put("today", view.today); put("hour", view.hour)
            val rows = org.json.JSONArray()
            view.appts.take(6).forEach { a ->
                rows.put(
                    JSONObject().put("when", a.whenText).put("who", a.who).put("camp", a.camp)
                        .put("res", a.res).put("col", a.color).put("down", a.down),
                )
            }
            o.put("appts", rows)
            view.appts.firstOrNull()?.let { next ->
                o.put("next", listOf(next.whenText, next.who).filter { it.isNotBlank() }.joinToString(" · "))
            }
            o.put("count", view.appts.size)
            Store.saveWidget(ctx, o.toString())
            Widgets.refresh(ctx)
        }

        fun pushTasks(ctx: Context, tasks: List<DeskTask>) {
            val o = JSONObject()
                .put("qc", tasks.count { it.kind == "qc" })
                .put("leave", tasks.count { it.kind == "leave" })
                .put("ops", tasks.count { it.kind == "ops" })
            Store.saveWidgetTasks(ctx, o.toString())
            Widgets.refresh(ctx)
        }
    }
}

/** Canlı salon 2x2 (temsilcide: bugünkü randevu). */
class WidgetLive : BaseWidget() {
    override val layout = R.layout.widget_big
    override val code = 62
    override fun page(d: WData) = if (d.floor) "supervisor" else "dialer"

    override fun bind(ctx: Context, v: RemoteViews, d: WData) {
        if (d.floor) {
            v.text(R.id.w_big, d.num("live"), R.color.w_live)
            v.text(R.id.w_big_l, d.tr("Canlı temsilci", "Live-Agenten"))
            v.text(R.id.w_sub, d.tr("Görüşmede ${d.num("talk")} · Hazır ${d.num("ready")}", "Im Gespräch ${d.num("talk")} · Bereit ${d.num("ready")}"))
        } else {
            v.text(R.id.w_big, d.num("today"), R.color.w_accent)
            v.text(R.id.w_big_l, d.tr("Bugünkü randevum", "Meine Termine heute"))
            v.text(R.id.w_sub, if (d.has) d.tr("Bu saat ${d.num("hour")}", "Diese Stunde ${d.num("hour")}") else hint(d))
        }
    }
}

/** Bugünkü randevu sayısı 2x2. */
class WidgetToday : BaseWidget() {
    override val layout = R.layout.widget_big
    override val code = 63
    override fun page(d: WData) = "randevular"

    override fun bind(ctx: Context, v: RemoteViews, d: WData) {
        v.text(R.id.w_big, d.num("today"), R.color.w_accent)
        v.text(R.id.w_big_l, d.tr("Bugünkü randevu", "Termine heute"))
        v.text(R.id.w_sub, if (d.has) d.tr("Bu saat ${d.num("hour")} · Sırada ${d.count()}", "Diese Std. ${d.num("hour")} · Offen ${d.count()}") else hint(d))
    }
}

/** Sıradaki randevu 4x2. */
class WidgetNext : BaseWidget() {
    override val layout = R.layout.widget_next
    override val code = 64
    override fun page(d: WData) = "takvim"

    override fun bind(ctx: Context, v: RemoteViews, d: WData) {
        v.setTextViewText(R.id.w_lbl, d.tr("Sıradaki randevu", "Nächster Termin"))
        val a = d.appt(0)
        if (a == null) {
            v.setTextViewText(R.id.w_when, "–")
            v.setTextViewText(R.id.w_who, if (d.has) d.tr("Sırada randevu yok", "Kein Termin in der Reihe") else hint(d))
            v.setTextViewText(R.id.w_camp, "")
        } else {
            v.setTextViewText(R.id.w_when, a.first.ifBlank { "–" })
            v.setTextViewText(R.id.w_who, a.second.ifBlank { d.tr("İsimsiz", "Ohne Name") })
            val more = d.count() - 1
            val tail = if (more > 0) d.tr("+$more randevu daha", "+$more weitere Termine") else ""
            v.setTextViewText(R.id.w_camp, listOf(a.third, tail).filter { it.isNotBlank() }.joinToString(" · "))
        }
    }
}

/** Randevu listesi 4x3. */
class WidgetList : BaseWidget() {
    override val layout = R.layout.widget_list
    override val code = 65
    override fun page(d: WData) = "takvim"

    override fun bind(ctx: Context, v: RemoteViews, d: WData) {
        val rows = listOf(
            Triple(R.id.r1, R.id.rt1, Pair(R.id.rn1, R.id.rc1)),
            Triple(R.id.r2, R.id.rt2, Pair(R.id.rn2, R.id.rc2)),
            Triple(R.id.r3, R.id.rt3, Pair(R.id.rn3, R.id.rc3)),
            Triple(R.id.r4, R.id.rt4, Pair(R.id.rn4, R.id.rc4)),
        )
        var shown = 0
        rows.forEachIndexed { i, (row, t, nc) ->
            val a = d.appt(i)
            if (a == null) {
                v.setViewVisibility(row, View.GONE)
            } else {
                shown++
                v.setViewVisibility(row, View.VISIBLE)
                val (res, col) = d.res(i)
                v.setTextViewText(t, a.first)
                v.setTextColor(t, if (col.isBlank()) ctx.getColor(R.color.w_accent) else Board.color(col))
                v.setTextViewText(nc.first, a.second.ifBlank { d.tr("İsimsiz", "Ohne Name") })
                v.setTextViewText(nc.second, listOf(res, a.third).filter { it.isNotBlank() }.joinToString(" · "))
                v.setTextColor(nc.second, if (col.isBlank()) ctx.getColor(R.color.w_muted) else Board.color(col))
            }
        }
        v.setViewVisibility(R.id.r_empty, if (shown == 0) View.VISIBLE else View.GONE)
        v.setTextViewText(R.id.r_empty, if (d.has) d.tr("Sırada randevu yok", "Kein Termin in der Reihe") else hint(d))
    }
}

/** Görüşme şeridi 4x1. */
class WidgetStrip : BaseWidget() {
    override val layout = R.layout.widget_strip
    override val code = 66

    override fun bind(ctx: Context, v: RemoteViews, d: WData) {
        val cells = if (d.floor) {
            listOf(
                Triple(d.num("ring"), d.tr("Arıyor", "Wählt"), R.color.w_ring),
                Triple(d.num("talk"), d.tr("Görüşme", "Gespräch"), R.color.w_talk),
                Triple(d.num("wrap"), d.tr("Bitiriyor", "Nachbearb."), R.color.w_ready),
                Triple(d.num("pause"), d.tr("Mola", "Pause"), R.color.w_pause),
            )
        } else {
            listOf(
                Triple(d.num("today"), d.tr("Bugün", "Heute"), R.color.w_accent),
                Triple(d.num("hour"), d.tr("Bu saat", "Diese Std."), R.color.w_ready),
                Triple(d.count().toString(), d.tr("Sırada", "Offen"), R.color.w_live),
                Triple(d.appt(0)?.first?.substringAfterLast(' ')?.ifBlank { "–" } ?: "–", d.tr("Sıradaki", "Nächster"), R.color.w_pause),
            )
        }
        val ids = listOf(R.id.s1 to R.id.sl1, R.id.s2 to R.id.sl2, R.id.s3 to R.id.sl3, R.id.s4 to R.id.sl4)
        ids.forEachIndexed { i, (n, l) ->
            v.text(n, cells[i].first, cells[i].third)
            v.setTextViewText(l, cells[i].second)
        }
    }
}

/** Temsilci durumları 3x2 (temsilcide: bugünlük özet). */
class WidgetGrid : BaseWidget() {
    override val layout = R.layout.widget_grid
    override val code = 67

    override fun bind(ctx: Context, v: RemoteViews, d: WData) {
        val cells = if (d.floor) {
            listOf(
                Triple(d.num("live"), d.tr("Canlı", "Live"), R.color.w_live),
                Triple(d.num("ready"), d.tr("Hazır", "Bereit"), R.color.w_ready),
                Triple(d.num("talk"), d.tr("Görüşme", "Gespräch"), R.color.w_talk),
                Triple(d.num("ring"), d.tr("Arıyor", "Wählt"), R.color.w_ring),
                Triple(d.num("wrap"), d.tr("Bitiriyor", "Nachbearb."), R.color.w_accent),
                Triple(d.num("pause"), d.tr("Mola", "Pause"), R.color.w_pause),
            )
        } else {
            listOf(
                Triple(d.num("today"), d.tr("Bugün", "Heute"), R.color.w_accent),
                Triple(d.num("hour"), d.tr("Bu saat", "Diese Std."), R.color.w_ready),
                Triple(d.count().toString(), d.tr("Sırada", "Offen"), R.color.w_live),
                Triple(d.appt(0)?.first?.substringAfterLast(' ')?.ifBlank { "–" } ?: "–", d.tr("Sıradaki", "Nächster"), R.color.w_pause),
                Triple("", "", R.color.w_accent),
                Triple("", "", R.color.w_accent),
            )
        }
        val ids = listOf(
            R.id.g1 to R.id.gl1, R.id.g2 to R.id.gl2, R.id.g3 to R.id.gl3,
            R.id.g4 to R.id.gl4, R.id.g5 to R.id.gl5, R.id.g6 to R.id.gl6,
        )
        v.setViewVisibility(R.id.g_row2, if (d.floor) View.VISIBLE else View.GONE)
        ids.forEachIndexed { i, (n, l) ->
            v.text(n, cells[i].first, cells[i].third)
            v.setTextViewText(l, cells[i].second)
        }
    }
}

/** Bekleyenler 2x2: kalite kontrol, izin, sistem. */
class WidgetTasks : BaseWidget() {
    override val layout = R.layout.widget_tasks
    override val code = 68
    override fun page(d: WData) = if (d.task("qc") > 0) "qc" else if (d.task("leave") > 0) "leave" else if (d.task("ops") > 0) "stall" else "supervisor"

    override fun bind(ctx: Context, v: RemoteViews, d: WData) {
        fun cell(n: Int, l: Int, key: String, label: String) {
            val c = d.task(key)
            v.text(n, if (c < 0) "–" else if (c >= 5) "5+" else c.toString(), if (c > 0) R.color.w_ring else R.color.w_accent)
            v.setTextViewText(l, label)
        }
        cell(R.id.t1, R.id.tl1, "qc", d.tr("Kalite", "Qualität"))
        cell(R.id.t2, R.id.tl2, "leave", d.tr("İzin", "Urlaub"))
        cell(R.id.t3, R.id.tl3, "ops", d.tr("Sistem", "System"))
    }
}

/** Hızlı eylemler 4x1. */
class WidgetQuick : BaseWidget() {
    override val layout = R.layout.widget_quick
    override val code = 69

    override fun bind(ctx: Context, v: RemoteViews, d: WData) {
        val items = listOf(
            Triple(R.id.q1, R.id.q1_l, "dialer" to d.tr("Dialer", "Dialer")),
            Triple(R.id.q2, R.id.q2_l, "takvim" to d.tr("Takvim", "Kalender")),
            Triple(R.id.q3, R.id.q3_l, "randevular" to d.tr("Randevular", "Termine")),
            Triple(R.id.q4, R.id.q4_l, "wiedervorlage" to d.tr("Hatırlat", "Wiedervorl.")),
        )
        items.forEachIndexed { i, (box, label, pageName) ->
            v.setTextViewText(label, pageName.second)
            v.setOnClickPendingIntent(box, Widgets.open(ctx, 90 + i, pageName.first))
        }
    }
}
