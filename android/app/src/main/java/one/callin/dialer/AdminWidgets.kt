package one.callin.dialer

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.View
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.TextStyle
import java.util.Locale

/** Yönetici widget'ları (takvim + kampanya değiştir): durum SharedPreferences'ta, veri FloorPoller'dan. */
object Board {
    private val zone = ZoneId.of("Europe/Berlin")
    private const val CAMP = "wcal_camp"
    private const val DAY = "wcal_day"
    private const val CAL = "wcal"
    private const val WORK = "wwork"
    private const val DRAFT = "wdraft"
    private const val FLOOR = "wfloor"

    fun admin(ctx: Context): Session? = Store.session(ctx)?.takeIf { it.isFloorAdmin() }
    fun de(ctx: Context): Boolean = Store.session(ctx)?.lang == "de"
    fun tr(ctx: Context, tr: String, de: String): String = if (de(ctx)) de else tr

    fun today(): LocalDate = LocalDate.now(zone)

    fun camp(ctx: Context): String = Store.str(ctx, CAMP)

    fun day(ctx: Context): LocalDate {
        val raw = Store.str(ctx, DAY)
        return try { if (raw.isBlank()) today() else LocalDate.parse(raw) } catch (_: Exception) { today() }
    }

    fun setDay(ctx: Context, day: LocalDate?) {
        Store.putStr(ctx, DAY, day?.takeIf { it != today() }?.toString())
    }

    fun setCamp(ctx: Context, id: String) {
        Store.putStr(ctx, CAMP, id.ifBlank { null })
    }

    fun cal(ctx: Context): JSONObject = read(Store.str(ctx, CAL))
    fun work(ctx: Context): JSONObject = read(Store.str(ctx, WORK))

    private fun read(raw: String): JSONObject = try { if (raw.isBlank()) JSONObject() else JSONObject(raw) } catch (_: Exception) { JSONObject() }

    fun pool(ctx: Context): List<Pair<String, String>> {
        val arr = work(ctx).optJSONArray("camps") ?: return emptyList()
        return (0 until arr.length()).mapNotNull { i ->
            val row = arr.optJSONObject(i) ?: return@mapNotNull null
            val id = row.optString("id")
            if (id.isBlank()) null else id to row.optString("name")
        }
    }

    fun live(ctx: Context): Set<String> = ids(work(ctx).optJSONArray("ids"))

    private fun ids(arr: JSONArray?): MutableSet<String> {
        val out = LinkedHashSet<String>()
        if (arr != null) for (i in 0 until arr.length()) arr.optString(i).takeIf { it.isNotBlank() }?.let(out::add)
        return out
    }

    /** Seçim taslağı yoksa firmanın şu anki seçimi. */
    fun draft(ctx: Context): Pair<MutableSet<String>, Boolean> {
        val d = read(Store.str(ctx, DRAFT))
        if (d.has("ids")) return ids(d.optJSONArray("ids")) to d.optBoolean("auto")
        val w = work(ctx)
        return ids(w.optJSONArray("ids")) to w.optBoolean("auto")
    }

    fun dirty(ctx: Context): Boolean = Store.str(ctx, DRAFT).isNotBlank()

    fun saveDraft(ctx: Context, ids: Set<String>, auto: Boolean) {
        val arr = JSONArray()
        ids.forEach { arr.put(it) }
        Store.putStr(ctx, DRAFT, JSONObject().put("ids", arr).put("auto", auto).toString())
    }

    fun clearDraft(ctx: Context) = Store.putStr(ctx, DRAFT, null)

    fun saveWork(ctx: Context, work: WorkView) {
        val ids = JSONArray()
        work.ids.forEach { ids.put(it) }
        val camps = JSONArray()
        work.camps.take(60).forEach { c ->
            camps.put(JSONObject().put("id", c.id).put("name", c.name).put("left", c.left ?: JSONObject.NULL).put("agents", c.agents))
        }
        Store.putStr(ctx, WORK, JSONObject().put("ids", ids).put("auto", work.auto).put("by", work.by).put("camps", camps).put("at", stamp()).toString())
    }

    fun has(ctx: Context, cls: Class<*>): Boolean =
        AppWidgetManager.getInstance(ctx).getAppWidgetIds(ComponentName(ctx, cls)).isNotEmpty()

    fun any(ctx: Context): Boolean = has(ctx, WidgetCal::class.java) || has(ctx, WidgetWork::class.java) || has(ctx, WidgetFloor::class.java)

    fun floor(ctx: Context): JSONObject = read(Store.str(ctx, FLOOR))

    fun loadFloor(ctx: Context, session: Session, poller: FloorPoller) {
        val board = poller.pollBoard(session) ?: return
        Store.putStr(ctx, FLOOR, board.put("at", stamp()).toString())
    }

    /** Ağ: kampanya havuzu + seçili günün slotları + canlı ekran. Arka plan iş parçacığında çağrılır. */
    fun sync(ctx: Context, poller: FloorPoller = FloorPoller(), work: Boolean = true) {
        val session = admin(ctx) ?: return
        if (work || pool(ctx).isEmpty()) poller.pollWork(session)?.let { saveWork(ctx, it) }
        if (has(ctx, WidgetCal::class.java)) loadCal(ctx, session, poller)
        if (has(ctx, WidgetFloor::class.java)) loadFloor(ctx, session, poller)
        paint(ctx)
    }

    fun loadCal(ctx: Context, session: Session, poller: FloorPoller) {
        var camp = camp(ctx)
        if (camp.isNotBlank() && pool(ctx).isNotEmpty() && pool(ctx).none { it.first == camp }) {
            camp = ""
            setCamp(ctx, "")
        }
        val day = day(ctx).toString()
        val rows = poller.dayBoard(session, camp, day) ?: return
        Store.putStr(ctx, CAL, JSONObject().put("camp", camp).put("day", day).put("rows", rows).put("at", stamp()).toString())
    }

    fun paint(ctx: Context) {
        val manager = AppWidgetManager.getInstance(ctx)
        listOf(WidgetCal::class.java to R.id.c_list, WidgetWork::class.java to R.id.k_list, WidgetFloor::class.java to R.id.f_list).forEach { (cls, list) ->
            val ids = manager.getAppWidgetIds(ComponentName(ctx, cls))
            if (ids.isEmpty()) return@forEach
            (cls.getDeclaredConstructor().newInstance() as AdminWidget).paint(ctx, manager, ids)
            manager.notifyAppWidgetViewDataChanged(ids, list)
        }
    }

    fun dayLabel(ctx: Context, day: LocalDate): String {
        val loc = if (de(ctx)) Locale.GERMAN else Locale("tr")
        val name = day.dayOfWeek.getDisplayName(TextStyle.FULL, loc).replaceFirstChar { it.titlecase(loc) }
        return "$name %02d.%02d".format(day.dayOfMonth, day.monthValue)
    }

    fun nextWorkday(from: LocalDate): LocalDate {
        var d = from.plusDays(1)
        while (d.dayOfWeek == DayOfWeek.SATURDAY || d.dayOfWeek == DayOfWeek.SUNDAY) d = d.plusDays(1)
        return d
    }

    private fun stamp(): String = java.time.LocalTime.now(zone).format(java.time.format.DateTimeFormatter.ofPattern("HH:mm"))

    fun action(ctx: Context, op: String, code: Int): PendingIntent {
        val intent = Intent(ctx, BoardAction::class.java).setAction("$ACTION.$op")
        return PendingIntent.getBroadcast(ctx, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    fun openApp(ctx: Context, code: Int, page: String, camp: String = "", day: String = ""): PendingIntent {
        val intent = Intent(ctx, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(MainActivity.EXTRA_PAGE, page)
            if (camp.isNotBlank()) putExtra(MainActivity.EXTRA_CAMP, camp)
            if (day.isNotBlank()) putExtra(MainActivity.EXTRA_DAY, day)
        }
        return PendingIntent.getActivity(ctx, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    /** Liste satırı şablonu: fill-in ekstraları birleşebilsin diye mutable. */
    fun template(ctx: Context, code: Int, page: String): PendingIntent {
        val intent = Intent(ctx, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(MainActivity.EXTRA_PAGE, page)
        }
        val mutable = if (android.os.Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
        return PendingIntent.getActivity(ctx, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or mutable)
    }

    fun rows(ctx: Context, kind: String, widget: Int): Intent =
        Intent(ctx, BoardRows::class.java).apply {
            putExtra("kind", kind)
            putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget)
            data = Uri.parse("callin://board/$kind/$widget")
        }

    const val ACTION = "one.callin.dialer.board"
}

abstract class AdminWidget : AppWidgetProvider() {
    abstract fun build(ctx: Context, id: Int): RemoteViews

    override fun onUpdate(ctx: Context, manager: AppWidgetManager, ids: IntArray) {
        paint(ctx, manager, ids)
        if (Board.admin(ctx) == null) return
        val pending = goAsync()
        Thread {
            try { Board.sync(ctx) } catch (_: Exception) {} finally { pending.finish() }
        }.start()
    }

    override fun onAppWidgetOptionsChanged(ctx: Context, manager: AppWidgetManager, id: Int, newOptions: android.os.Bundle?) {
        paint(ctx, manager, intArrayOf(id))
    }

    fun paint(ctx: Context, manager: AppWidgetManager, ids: IntArray) {
        ids.forEach { manager.updateAppWidget(it, build(ctx, it)) }
    }

    protected fun lock(ctx: Context, v: RemoteViews, controls: List<Int>, empty: Int): Boolean {
        if (Board.admin(ctx) != null) return false
        controls.forEach { v.setViewVisibility(it, View.GONE) }
        v.setViewVisibility(empty, View.VISIBLE)
        v.setTextViewText(
            empty,
            if (Store.session(ctx) == null) Board.tr(ctx, "Uygulamayı açıp yönetici olarak giriş yapın", "App öffnen und als Admin anmelden")
            else Board.tr(ctx, "Yalnız yöneticiler kullanabilir", "Nur für Admins"),
        )
        return true
    }
}

/** Takvim 4x4: kampanya ‹ › seçimi, gün ‹ Bugün ›, web takvimi gibi slot listesi. */
class WidgetCal : AdminWidget() {
    override fun build(ctx: Context, id: Int): RemoteViews {
        val v = RemoteViews(ctx.packageName, R.layout.widget_cal)
        v.setTextViewText(R.id.c_title, Board.tr(ctx, "Takvim", "Kalender"))
        if (lock(ctx, v, listOf(R.id.c_camp_row, R.id.c_day_row, R.id.c_sum, R.id.c_list), R.id.c_empty)) {
            v.setOnClickPendingIntent(R.id.w_root, Board.openApp(ctx, 71, "takvim"))
            return v
        }
        val camp = Board.camp(ctx)
        val day = Board.day(ctx)
        val pool = Board.pool(ctx)
        val live = Board.live(ctx)
        val name = if (camp.isBlank()) Board.tr(ctx, "Tüm kampanyalar", "Alle Kampagnen") else pool.firstOrNull { it.first == camp }?.second ?: "…"
        v.setTextViewText(R.id.c_camp, name)
        val state = when {
            camp.isBlank() && live.isEmpty() -> Board.tr(ctx, "Çalışılan kampanya seçilmedi", "Keine Kampagne vorgegeben")
            camp.isBlank() -> Board.tr(ctx, "● ${live.size} kampanya çalışılıyor", "● ${live.size} Kampagnen aktiv")
            camp in live -> Board.tr(ctx, "● Şu an çalışılıyor", "● Wird gerade bearbeitet")
            else -> Board.tr(ctx, "Beklemede", "Pausiert")
        }
        v.setTextViewText(R.id.c_state, state)
        v.setTextColor(R.id.c_state, ctx.getColor(if (camp in live || (camp.isBlank() && live.isNotEmpty())) R.color.w_live else R.color.w_muted))
        v.setTextViewText(R.id.c_day, Board.dayLabel(ctx, day))
        v.setTextViewText(R.id.c_today, Board.tr(ctx, "Bugün", "Heute"))
        v.setViewVisibility(R.id.c_today, if (day == Board.today()) View.GONE else View.VISIBLE)

        val cal = Board.cal(ctx)
        val fresh = cal.optString("camp") == camp && cal.optString("day") == day.toString()
        val rows = if (fresh) cal.optJSONArray("rows") else null
        v.setTextViewText(R.id.w_at, if (fresh) cal.optString("at") else "…")
        if (rows != null) {
            var bos = 0; var dolu = 0; var kilit = 0
            for (i in 0 until rows.length()) when (rows.optJSONObject(i)?.optString("k")) {
                "bos" -> bos++
                "kilit" -> kilit++
                else -> dolu++
            }
            val parts = ArrayList<String>()
            parts.add(Board.tr(ctx, "$dolu randevu", "$dolu Termine"))
            if (camp.isNotBlank()) parts.add(Board.tr(ctx, "$bos boş", "$bos frei"))
            if (kilit > 0) parts.add(Board.tr(ctx, "$kilit seçili", "$kilit gewählt"))
            v.setTextViewText(R.id.c_sum, parts.joinToString(" · "))
        } else {
            v.setTextViewText(R.id.c_sum, Board.tr(ctx, "Yükleniyor…", "Wird geladen…"))
        }
        v.setRemoteAdapter(R.id.c_list, Board.rows(ctx, "cal", id))
        v.setEmptyView(R.id.c_list, R.id.c_empty)
        v.setTextViewText(
            R.id.c_empty,
            if (rows == null) "" else if (camp.isBlank()) Board.tr(ctx, "Bu gün randevu yok", "Keine Termine an diesem Tag")
            else Board.tr(ctx, "Bu gün slot yok", "Keine Slots an diesem Tag"),
        )
        v.setPendingIntentTemplate(R.id.c_list, rowOpen(ctx))
        v.setOnClickPendingIntent(R.id.c_head, Board.openApp(ctx, 72, "takvim", camp, day.toString()))
        v.setOnClickPendingIntent(R.id.c_camp_prev, Board.action(ctx, "camp_prev", 73))
        v.setOnClickPendingIntent(R.id.c_camp_next, Board.action(ctx, "camp_next", 74))
        v.setOnClickPendingIntent(R.id.c_camp_box, Board.action(ctx, "camp_next", 74))
        v.setOnClickPendingIntent(R.id.c_prev, Board.action(ctx, "day_prev", 75))
        v.setOnClickPendingIntent(R.id.c_next, Board.action(ctx, "day_next", 76))
        v.setOnClickPendingIntent(R.id.c_today, Board.action(ctx, "day_today", 77))
        v.setOnClickPendingIntent(R.id.c_day, Board.action(ctx, "reload", 78))
        return v
    }

    private fun rowOpen(ctx: Context): PendingIntent {
        val intent = Intent(ctx, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(MainActivity.EXTRA_PAGE, "takvim")
        }
        val mutable = if (android.os.Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
        return PendingIntent.getActivity(ctx, 79, intent, PendingIntent.FLAG_UPDATE_CURRENT or mutable)
    }
}

/** Kampanya değiştir 4x3: web "Çalışılacak kampanyalar" paneli gibi seç, otomatik geçir, Bildir. */
class WidgetWork : AdminWidget() {
    override fun build(ctx: Context, id: Int): RemoteViews {
        val v = RemoteViews(ctx.packageName, R.layout.widget_work)
        v.setTextViewText(R.id.k_title, Board.tr(ctx, "Kampanya değiştir", "Kampagne wechseln"))
        if (lock(ctx, v, listOf(R.id.k_live, R.id.k_list, R.id.k_tools), R.id.k_empty)) {
            v.setOnClickPendingIntent(R.id.w_root, Board.openApp(ctx, 81, "supervisor"))
            return v
        }
        val work = Board.work(ctx)
        val pool = Board.pool(ctx)
        val live = Board.live(ctx)
        val (pick, auto) = Board.draft(ctx)
        v.setTextViewText(R.id.w_at, work.optString("at"))
        val names = live.mapNotNull { idv -> pool.firstOrNull { it.first == idv }?.second }
        v.setTextViewText(
            R.id.k_live,
            if (names.isEmpty()) Board.tr(ctx, "Şu an: seçili kampanya yok", "Jetzt: keine Vorgabe")
            else Board.tr(ctx, "Şu an: ", "Jetzt: ") + names.joinToString(", "),
        )
        v.setTextColor(R.id.k_live, ctx.getColor(if (names.isEmpty()) R.color.w_muted else R.color.w_live))
        v.setTextViewText(R.id.k_auto, Board.tr(ctx, if (auto) "Otomatik: Açık" else "Otomatik: Kapalı", if (auto) "Auto: An" else "Auto: Aus"))
        v.setTextColor(R.id.k_auto, ctx.getColor(if (auto) R.color.w_live else R.color.w_muted))
        v.setTextViewText(R.id.k_all, Board.tr(ctx, "Tümü", "Alle"))
        v.setTextViewText(R.id.k_clear, Board.tr(ctx, "Temizle", "Leeren"))
        val changed = Board.dirty(ctx) && (pick != live || auto != work.optBoolean("auto"))
        v.setTextViewText(R.id.k_send, Board.tr(ctx, "Bildir (${pick.size})", "Senden (${pick.size})"))
        v.setInt(R.id.k_send, "setBackgroundResource", if (changed) R.drawable.widget_btn else R.drawable.widget_chip)
        v.setRemoteAdapter(R.id.k_list, Board.rows(ctx, "work", id))
        v.setEmptyView(R.id.k_list, R.id.k_empty)
        v.setTextViewText(R.id.k_empty, if (work.has("camps")) Board.tr(ctx, "Açık kampanya yok", "Keine offene Kampagne") else Board.tr(ctx, "Yükleniyor…", "Wird geladen…"))
        v.setPendingIntentTemplate(R.id.k_list, toggle(ctx))
        v.setOnClickPendingIntent(R.id.k_head, Board.openApp(ctx, 82, "supervisor"))
        v.setOnClickPendingIntent(R.id.k_auto, Board.action(ctx, "auto", 83))
        v.setOnClickPendingIntent(R.id.k_all, Board.action(ctx, "all", 84))
        v.setOnClickPendingIntent(R.id.k_clear, Board.action(ctx, "clear", 85))
        v.setOnClickPendingIntent(R.id.k_send, Board.action(ctx, "send", 86))
        return v
    }

    private fun toggle(ctx: Context): PendingIntent {
        val intent = Intent(ctx, BoardAction::class.java).setAction("${Board.ACTION}.toggle")
        val mutable = if (android.os.Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
        return PendingIntent.getBroadcast(ctx, 87, intent, PendingIntent.FLAG_UPDATE_CURRENT or mutable)
    }
}

/** Canlı ekran 4x4: Özet'teki "Canlı temsilci durumu" — altı sayaç + süresi canlı akan temsilci listesi. */
class WidgetFloor : AdminWidget() {
    override fun build(ctx: Context, id: Int): RemoteViews {
        val v = RemoteViews(ctx.packageName, R.layout.widget_floor)
        v.setTextViewText(R.id.f_title, Board.tr(ctx, "Canlı ekran", "Live-Ansicht"))
        if (lock(ctx, v, listOf(R.id.f_pills, R.id.f_sub, R.id.f_list), R.id.f_empty)) {
            v.setOnClickPendingIntent(R.id.w_root, Board.openApp(ctx, 91, "dashboard"))
            return v
        }
        val f = Board.floor(ctx)
        fun num(key: String): String = if (!f.has(key) || f.isNull(key)) "–" else "%,d".format(f.optInt(key)).replace(',', '.')
        val cells = listOf(
            Triple(R.id.f_open, R.id.f_open_l, "open" to Board.tr(ctx, "Açık kampanya", "Offene Kamp.")),
            Triple(R.id.f_ring, R.id.f_ring_l, "ring" to Board.tr(ctx, "Çalıyor", "Klingelt")),
            Triple(R.id.f_target, R.id.f_target_l, "target" to Board.tr(ctx, "Hedef hat", "Ziel-Leitungen")),
            Triple(R.id.f_wait, R.id.f_wait_l, "oncall" to Board.tr(ctx, "Hatta", "Im Gespräch")),
            Triple(R.id.f_pool, R.id.f_pool_l, "pool" to Board.tr(ctx, "Kalan numara", "Offene Nummern")),
            Triple(R.id.f_ab, R.id.f_ab_l, "abandon" to Board.tr(ctx, "Bağlanamadan kapanan", "Ohne Verbindung")),
        )
        cells.forEach { (n, l, kv) ->
            v.setTextViewText(n, num(kv.first))
            v.setTextViewText(l, kv.second)
        }
        v.setTextViewText(R.id.w_at, f.optString("at").ifBlank { "…" })
        val agents = f.optJSONArray("agents")?.length() ?: 0
        v.setTextViewText(
            R.id.f_sub,
            if (!f.has("open")) Board.tr(ctx, "Yükleniyor…", "Wird geladen…")
            else Board.tr(ctx, "${num("oncall")} kişi görüşmede · ${num("ready")} hazır · $agents canlı", "${num("oncall")} im Gespräch · ${num("ready")} bereit · $agents live"),
        )
        v.setRemoteAdapter(R.id.f_list, Board.rows(ctx, "floor", id))
        v.setEmptyView(R.id.f_list, R.id.f_empty)
        v.setTextViewText(R.id.f_empty, if (f.has("open")) Board.tr(ctx, "Aktif temsilci yok", "Keine aktiven Agenten") else "")
        v.setPendingIntentTemplate(R.id.f_list, Board.template(ctx, 92, "supervisor"))
        v.setOnClickPendingIntent(R.id.f_head, Board.openApp(ctx, 93, "dashboard"))
        v.setOnClickPendingIntent(R.id.f_pills, Board.openApp(ctx, 93, "dashboard"))
        v.setOnClickPendingIntent(R.id.f_reload, Board.action(ctx, "floor_reload", 94))
        return v
    }
}

class BoardAction : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val op = intent.action?.substringAfterLast('.') ?: return
        Board.admin(ctx) ?: return
        var fetchCal = false
        var send = false
        when (op) {
            "camp_prev", "camp_next" -> {
                val list = listOf("") + Board.pool(ctx).map { it.first }
                val at = list.indexOf(Board.camp(ctx)).coerceAtLeast(0)
                val step = if (op == "camp_next") 1 else -1
                Board.setCamp(ctx, list[(at + step + list.size) % list.size])
                fetchCal = true
            }
            "day_prev" -> { Board.setDay(ctx, Board.day(ctx).minusDays(1)); fetchCal = true }
            "day_next" -> { Board.setDay(ctx, Board.day(ctx).plusDays(1)); fetchCal = true }
            "day_today" -> { Board.setDay(ctx, null); fetchCal = true }
            "reload" -> fetchCal = true
            "floor_reload" -> {
                val pending = goAsync()
                Thread {
                    try {
                        Board.admin(ctx)?.let { Board.loadFloor(ctx, it, FloorPoller()) }
                        Board.paint(ctx)
                    } catch (_: Exception) {
                    } finally {
                        pending.finish()
                    }
                }.start()
                return
            }
            "toggle" -> {
                val id = intent.getStringExtra("id").orEmpty()
                if (id.isBlank()) return
                val (pick, auto) = Board.draft(ctx)
                if (!pick.add(id)) pick.remove(id)
                Board.saveDraft(ctx, pick, auto)
            }
            "auto" -> { val (pick, auto) = Board.draft(ctx); Board.saveDraft(ctx, pick, !auto) }
            "all" -> { val (_, auto) = Board.draft(ctx); Board.saveDraft(ctx, Board.pool(ctx).map { it.first }.toSet(), auto) }
            "clear" -> { val (_, auto) = Board.draft(ctx); Board.saveDraft(ctx, emptySet(), auto) }
            "send" -> send = true
            else -> return
        }
        Board.paint(ctx)
        if (!fetchCal && !send) return
        val pending = goAsync()
        Thread {
            try {
                val session = Board.admin(ctx)
                if (session != null) {
                    val poller = FloorPoller()
                    if (send) {
                        val (pick, auto) = Board.draft(ctx)
                        val ok = poller.sendWork(session, pick.toList(), auto)
                        if (ok) Board.clearDraft(ctx)
                        android.os.Handler(android.os.Looper.getMainLooper()).post {
                            Toast.makeText(
                                ctx,
                                if (ok) Board.tr(ctx, "Personele bildirildi", "An das Team gesendet") else Board.tr(ctx, "Gönderilemedi", "Nicht gesendet"),
                                Toast.LENGTH_SHORT,
                            ).show()
                        }
                        Board.sync(ctx, poller, work = true)
                        LiveNotifService.poke(ctx)
                    } else {
                        Board.loadCal(ctx, session, poller)
                        Board.paint(ctx)
                    }
                }
            } catch (_: Exception) {
            } finally {
                pending.finish()
            }
        }.start()
    }
}

class BoardRows : RemoteViewsService() {
    override fun onGetViewFactory(intent: Intent): RemoteViewsFactory = Factory(applicationContext, intent.getStringExtra("kind").orEmpty())

    private class Factory(private val ctx: Context, private val kind: String) : RemoteViewsFactory {
        private var rows: List<JSONObject> = emptyList()
        private var pick: Set<String> = emptySet()
        private var live: Set<String> = emptySet()
        private var camp = ""
        private var day = ""

        override fun onCreate() {}
        override fun onDestroy() {}
        override fun getLoadingView(): RemoteViews? = null
        override fun getViewTypeCount(): Int = 1
        override fun getItemId(position: Int): Long = position.toLong()
        override fun hasStableIds(): Boolean = false
        override fun getCount(): Int = rows.size

        override fun onDataSetChanged() {
            if (Board.admin(ctx) == null) {
                rows = emptyList()
                return
            }
            if (kind == "floor") {
                val arr = Board.floor(ctx).optJSONArray("agents")
                rows = if (arr == null) emptyList() else (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }
            } else if (kind == "cal") {
                val cal = Board.cal(ctx)
                camp = Board.camp(ctx)
                day = Board.day(ctx).toString()
                val fresh = cal.optString("camp") == camp && cal.optString("day") == day
                val arr = if (fresh) cal.optJSONArray("rows") else null
                rows = if (arr == null) emptyList() else (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }
            } else {
                val arr = Board.work(ctx).optJSONArray("camps")
                rows = if (arr == null) emptyList() else (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }
                pick = Board.draft(ctx).first
                live = Board.live(ctx)
            }
        }

        override fun getViewAt(position: Int): RemoteViews {
            val row = rows.getOrNull(position) ?: return RemoteViews(ctx.packageName, R.layout.widget_cal_row)
            return when (kind) {
                "cal" -> calRow(row)
                "floor" -> floorRow(row)
                else -> workRow(row)
            }
        }

        private fun floorRow(row: JSONObject): RemoteViews {
            val v = RemoteViews(ctx.packageName, R.layout.widget_floor_row)
            val status = row.optString("status")
            val (label, color) = when (status) {
                "on_call" -> Board.tr(ctx, "Görüşmede", "Im Gespräch") to R.color.w_talk
                "calling" -> Board.tr(ctx, "Arıyor", "Wählt") to R.color.w_ring
                "wrapping" -> Board.tr(ctx, "Sonuç yazıyor", "Nachbearbeitung") to R.color.w_warn
                "break" -> Board.tr(ctx, "Mola", "Pause") to R.color.w_pause
                "ready" -> Board.tr(ctx, "Hazır", "Bereit") to R.color.w_ready
                else -> status to R.color.w_muted
            }
            v.setTextViewText(R.id.fr_dot, "●")
            v.setTextColor(R.id.fr_dot, ctx.getColor(color))
            v.setTextViewText(R.id.fr_name, row.optString("name").ifBlank { "—" })
            val brk = row.optString("brk")
            v.setTextViewText(R.id.fr_sub, listOf(if (status == "break" && brk.isNotBlank()) "$label · $brk" else label, row.optString("camp")).filter { it.isNotBlank() }.joinToString(" · "))
            v.setTextColor(R.id.fr_sub, ctx.getColor(color))
            val since = row.optLong("since")
            if (since > 0L) {
                val base = android.os.SystemClock.elapsedRealtime() - (System.currentTimeMillis() - since).coerceAtLeast(0L)
                v.setChronometer(R.id.fr_time, base, null, true)
                v.setViewVisibility(R.id.fr_time, View.VISIBLE)
            } else {
                v.setViewVisibility(R.id.fr_time, View.GONE)
            }
            v.setTextColor(R.id.fr_time, ctx.getColor(color))
            v.setOnClickFillInIntent(R.id.fr_root, Intent())
            return v
        }

        private fun calRow(row: JSONObject): RemoteViews {
            val v = RemoteViews(ctx.packageName, R.layout.widget_cal_row)
            val k = row.optString("k")
            v.setTextViewText(R.id.cr_time, row.optString("t"))
            val who = row.optString("who")
            val agent = row.optString("agent")
            val campName = row.optString("camp")
            when (k) {
                "bos" -> {
                    v.setTextViewText(R.id.cr_name, Board.tr(ctx, "Boş", "Frei"))
                    v.setTextColor(R.id.cr_name, ctx.getColor(R.color.w_live))
                    v.setTextViewText(R.id.cr_sub, "")
                    v.setViewVisibility(R.id.cr_sub, View.GONE)
                    v.setInt(R.id.cr_box, "setBackgroundResource", R.drawable.wslot_bos)
                }
                "kilit" -> {
                    v.setTextViewText(R.id.cr_name, Board.tr(ctx, "Seçildi", "Gewählt"))
                    v.setTextColor(R.id.cr_name, ctx.getColor(R.color.w_accent))
                    v.setTextViewText(R.id.cr_sub, listOf(agent, campName).filter { it.isNotBlank() }.joinToString(" · "))
                    v.setViewVisibility(R.id.cr_sub, if (agent.isBlank() && campName.isBlank()) View.GONE else View.VISIBLE)
                    v.setInt(R.id.cr_box, "setBackgroundResource", R.drawable.wslot_kilit)
                }
                else -> {
                    v.setTextViewText(R.id.cr_name, who.ifBlank { Board.tr(ctx, "Randevu", "Termin") })
                    v.setTextColor(R.id.cr_name, ctx.getColor(R.color.w_text))
                    v.setTextViewText(R.id.cr_sub, listOf(campName, agent).filter { it.isNotBlank() }.joinToString(" · "))
                    v.setViewVisibility(R.id.cr_sub, if (agent.isBlank() && campName.isBlank()) View.GONE else View.VISIBLE)
                    v.setInt(R.id.cr_box, "setBackgroundResource", R.drawable.wslot_dolu)
                }
            }
            v.setOnClickFillInIntent(R.id.cr_root, Intent().putExtra(MainActivity.EXTRA_CAMP, camp).putExtra(MainActivity.EXTRA_DAY, day))
            return v
        }

        private fun workRow(row: JSONObject): RemoteViews {
            val v = RemoteViews(ctx.packageName, R.layout.widget_work_row)
            val id = row.optString("id")
            val on = id in pick
            val isLive = id in live
            v.setTextViewText(R.id.kr_mark, if (on) "✓" else "")
            v.setInt(R.id.kr_mark, "setBackgroundResource", if (on) R.drawable.wmark_on else R.drawable.wmark_off)
            v.setInt(R.id.kr_root, "setBackgroundResource", if (on) R.drawable.wrow_on else R.drawable.wrow_off)
            v.setTextViewText(R.id.kr_name, row.optString("name"))
            val bits = ArrayList<String>()
            if (!row.isNull("left")) bits.add(Board.tr(ctx, "%,d veri", "%,d Daten").format(row.optInt("left")).replace(',', '.'))
            val agents = row.optInt("agents")
            if (agents > 0) bits.add(Board.tr(ctx, "$agents kişi", "$agents Pers."))
            if (isLive) bits.add(Board.tr(ctx, "çalışılıyor", "aktiv"))
            v.setTextViewText(R.id.kr_sub, bits.joinToString(" · ").ifBlank { Board.tr(ctx, "Açık", "Offen") })
            v.setTextColor(R.id.kr_sub, ctx.getColor(if (isLive) R.color.w_live else R.color.w_muted))
            v.setOnClickFillInIntent(R.id.kr_root, Intent().putExtra("id", id))
            return v
        }
    }
}
