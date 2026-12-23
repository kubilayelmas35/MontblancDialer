package one.callin.wear

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.text.TextUtils
import android.text.format.DateUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.InputDevice
import android.view.MotionEvent
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextClock
import android.widget.TextView
import android.widget.Toast
import androidx.core.app.ActivityCompat
import androidx.core.view.ViewConfigurationCompat
import com.google.android.gms.wearable.DataClient
import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.MessageClient
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import org.json.JSONObject

class WatchActivity : Activity(), DataClient.OnDataChangedListener, MessageClient.OnMessageReceivedListener {
    private lateinit var root: LinearLayout
    private lateinit var scroll: ScrollView
    private var de = false
    private var raw = ""
    private var page = "home"
    private var rotaryAcc = 0f
    private var draft: MutableSet<String>? = null
    private var draftAuto: Boolean? = null
    private var calDay: java.time.LocalDate? = null
    private var shown = false
    private val pinger = android.os.Handler(android.os.Looper.getMainLooper())

    // Canlı sayfa açıkken telefona 30 sn'de bir "bakıyorum" der; telefon yalnız bu sürede canlı veriyi çeker.
    private val ping = object : Runnable {
        override fun run() {
            if (!shown || page != "live") return
            sendToPhone("/callin/live", "1")
            pinger.postDelayed(this, 30_000L)
        }
    }

    private fun livePing() {
        if (page != "live" || !shown) {
            pinger.removeCallbacks(ping)
            return
        }
        if (!pinger.hasCallbacks(ping)) pinger.post(ping)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val frame = FrameLayout(this).apply { setBackgroundColor(INK) }
        scroll = ScrollView(this).apply {
            isFillViewport = true
            isVerticalScrollBarEnabled = true
            isFocusable = true
            isFocusableInTouchMode = true
            overScrollMode = ScrollView.OVER_SCROLL_NEVER
        }
        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
        }
        scroll.addView(root, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        frame.addView(scroll, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(frame)
        fitRound()
        scroll.setOnScrollChangeListener { _, _, _, _, _ -> curveEdges() }
        scroll.setOnGenericMotionListener { _, ev -> rotary(ev) }
        if (Build.VERSION.SDK_INT >= 33 && ActivityCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 41)
        }
        paint()
    }

    // Yuvarlak ekran: yatay boşluk çapın ~%9'u, üst/alt boşluk ilk/son kart ortaya kayabilsin diye büyük.
    private fun fitRound() {
        val dm = resources.displayMetrics
        val round = resources.configuration.isScreenRound
        val side = if (round) (dm.widthPixels * 0.09f).toInt() else dp(6)
        val top = if (round) (dm.heightPixels * 0.11f).toInt() else dp(6)
        val bottom = if (round) (dm.heightPixels * 0.30f).toInt() else dp(18)
        root.setPadding(side, top, side, bottom)
    }

    // Kenara yaklaşan kartlar küçülür ve solar (Wear OS listelerindeki gibi), yuvarlak kenara taşmaz.
    private fun curveEdges() {
        if (!resources.configuration.isScreenRound) return
        val h = scroll.height.toFloat()
        if (h <= 0f) return
        val mid = h / 2f
        val y0 = scroll.scrollY
        for (i in 0 until root.childCount) {
            val v = root.getChildAt(i)
            val c = v.top + v.height / 2f - y0
            val d = kotlin.math.abs(c - mid) / mid
            val k = ((d - 0.55f) / 0.45f).coerceIn(0f, 1f)
            val s = 1f - 0.2f * k
            v.scaleX = s
            v.scaleY = s
            v.alpha = 1f - 0.55f * k
        }
    }

    private fun rotary(ev: MotionEvent): Boolean {
        if (ev.action != MotionEvent.ACTION_SCROLL || !ev.isFromSource(InputDevice.SOURCE_ROTARY_ENCODER)) return false
        val factor = ViewConfigurationCompat.getScaledVerticalScrollFactor(android.view.ViewConfiguration.get(this), this)
        val delta = -ev.getAxisValue(MotionEvent.AXIS_SCROLL) * factor
        scroll.smoothScrollBy(0, delta.toInt())
        rotaryAcc += kotlin.math.abs(delta)
        if (rotaryAcc >= dp(36)) {
            rotaryAcc = 0f
            scroll.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
        }
        return true
    }

    override fun onGenericMotionEvent(event: MotionEvent): Boolean {
        return rotary(event) || super.onGenericMotionEvent(event)
    }

    override fun onResume() {
        super.onResume()
        shown = true
        scroll.requestFocus()
        livePing()
        val demo = intent?.getStringExtra("demo")
        if (!demo.isNullOrBlank() && (applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            raw = demo
            paint()
        }
        Wearable.getDataClient(this).addListener(this)
        Wearable.getMessageClient(this).addListener(this)
        Wearable.getDataClient(this).dataItems.addOnSuccessListener { buffer ->
            try {
                for (item in buffer) {
                    if (item.uri.path != "/callin/floor") continue
                    rememberPhone(item.uri.host)
                    val json = DataMapItem.fromDataItem(item).dataMap.getString("json")
                    if (!json.isNullOrBlank()) {
                        raw = json
                        paint()
                    }
                }
            } finally {
                buffer.release()
            }
        }
    }

    override fun onPause() {
        shown = false
        pinger.removeCallbacks(ping)
        Wearable.getDataClient(this).removeListener(this)
        Wearable.getMessageClient(this).removeListener(this)
        super.onPause()
    }

    override fun onDataChanged(events: DataEventBuffer) {
        try {
            for (event in events) {
                if (event.type != DataEvent.TYPE_CHANGED) continue
                if (event.dataItem.uri.path != "/callin/floor") continue
                rememberPhone(event.dataItem.uri.host)
                val json = DataMapItem.fromDataItem(event.dataItem).dataMap.getString("json") ?: continue
                runOnUiThread {
                    raw = json
                    paint()
                }
            }
        } finally {
            events.release()
        }
    }

    private fun paint() {
        val data = parse()
        de = data.optBoolean("de")
        val floor = data.optBoolean("floor")
        if (!floor && (page == "settings" || page == "live")) page = "home"
        livePing()
        root.removeAllViews()
        root.addView(header(data))
        if (raw.isBlank()) {
            root.addView(muted(if (de) "Wartet auf das Telefon" else "Telefon bağlanınca hesap burada"))
            return
        }
        val home = page != "appts" && page != "news" && page != "camps" && page != "cal" && !(floor && (page == "settings" || page == "live"))
        if (!home) root.addView(nav(floor))
        when (page) {
            "appts" -> paintAppts(data)
            "cal" -> paintCal(data)
            "live" -> paintLive(data)
            "news" -> paintNews(data)
            "camps" -> paintCamps(data)
            "settings" -> if (floor) paintSettings(data) else paintHome(data, false)
            else -> paintHome(data, floor)
        }
        if (home) root.addView(nav(floor))
        root.addView(freshness(data.optLong("at")))
        scroll.post { curveEdges() }
    }

    private fun freshness(at: Long): TextView {
        val txt = if (at <= 0L) "" else {
            val now = System.currentTimeMillis()
            val ago = DateUtils.getRelativeTimeSpanString(minOf(at, now), now, DateUtils.MINUTE_IN_MILLIS).toString()
            if (de) "Aktualisiert $ago" else "Güncellendi: $ago"
        }
        val stale = at > 0L && System.currentTimeMillis() - at > 5 * 60_000L
        return centerText(txt, 10f, if (stale) Color.parseColor("#fbbf24") else MUTED, false).apply {
            (layoutParams as LinearLayout.LayoutParams).topMargin = dp(10)
        }
    }

    private fun go(next: String) {
        if (page == next) return
        page = next
        if (next == "camps") {
            draft = null
            draftAuto = null
        }
        if (next == "cal") calDay = null
        paint()
        scroll.scrollTo(0, 0)
        scroll.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
    }

    private fun paintHome(data: JSONObject, floor: Boolean) {
        if (!floor) {
            val list = data.optJSONArray("appts")
            val next = list?.optJSONObject(0)
            if (next == null) {
                root.addView(muted(if (de) "Kein Termin in der Reihe" else "Sırada randevu yok"))
            } else {
                root.addView(section(if (de) "Nächster Termin" else "Sıradaki randevu"))
                root.addView(apptCard(next))
                val more = (list.length() - 1).coerceAtLeast(0)
                if (more > 0) {
                    root.addView(campRow(if (de) "+$more weitere Termine" else "+$more randevu daha", false) { go("appts") })
                }
            }
            return
        }
        val face = WatchPrefs.load(this)
        val slots = if (face.custom) face.slots else readSlots(data)
        val colors = if (face.custom) face.colors else readColors(data)
        val shown = slots.filter { it != "off" && WatchPrefs.METRICS.contains(it) }
        if (shown.isEmpty()) {
            root.addView(muted(if (de) "Keine Zahl gewählt" else "Seçili sayı yok"))
            return
        }
        val scale = data.optInt("textSize", 2)
        shown.chunked(3).forEach { rowKeys ->
            val row = row()
            rowKeys.forEach { key ->
                row.addView(tile(label(key), number(data, key), colorOf(colors, key), scale, shown.size > 6))
            }
            root.addView(row)
        }
    }

    private fun paintAppts(data: JSONObject) {
        val list = data.optJSONArray("appts")
        if (list == null || list.length() == 0) {
            root.addView(muted(if (de) "Kein Termin in der Reihe" else "Sırada randevu yok"))
            return
        }
        val down = (0 until list.length()).count { list.optJSONObject(it)?.optBoolean("down") == true }
        var headed = false
        for (i in 0 until list.length()) {
            val row = list.optJSONObject(i) ?: continue
            if (row.optBoolean("down") && !headed) {
                headed = true
                root.addView(downHead(down))
            }
            root.addView(apptCard(row))
        }
    }

    // Günlük takvim: varsayılan sonraki iş günü (Cuma → Pazartesi), ‹ › iş günleri arasında gezer.
    private fun paintCal(data: JSONObject) {
        val cal = data.optJSONObject("cal")
        if (cal == null) {
            root.addView(muted(if (de) "Kalender kommt vom Telefon…" else "Takvim telefondan geliyor…"))
            return
        }
        val today = try { java.time.LocalDate.parse(cal.optString("from")) } catch (_: Exception) { java.time.LocalDate.now() }
        val first = try { java.time.LocalDate.parse(cal.optString("back")) } catch (_: Exception) { today }
        val last = today.plusDays(9)
        val day = (calDay ?: workday(today, 1)).let { if (it.isAfter(last)) last else if (it.isBefore(first)) first else it }
        calDay = day
        val loc = if (de) java.util.Locale.GERMAN else java.util.Locale("tr")
        val name = day.dayOfWeek.getDisplayName(java.time.format.TextStyle.FULL, loc).replaceFirstChar { it.titlecase(loc) }
        val tag = when (day) {
            today -> if (de) "Heute" else "Bugün"
            today.plusDays(1) -> if (de) "Morgen" else "Yarın"
            today.minusDays(1) -> if (de) "Gestern" else "Dün"
            else -> ""
        }

        val bar = row()
        bar.addView(chip("‹", false) {
            calDay = workday(day, -1).let { if (it.isBefore(first)) first else it }
            paint()
        })
        bar.addView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            setOnClickListener {
                calDay = null
                paint()
            }
            addView(centerText(name, 14f, Color.WHITE, true))
            addView(centerText(listOf("%02d.%02d".format(day.dayOfMonth, day.monthValue), tag).filter { it.isNotBlank() }.joinToString(" · "), 11f, ACCENT, false))
        })
        bar.addView(chip("›", false) {
            calDay = workday(day, 1).let { if (it.isAfter(last)) last else it }
            paint()
        })
        root.addView(bar)

        var list: org.json.JSONArray? = null
        val days = cal.optJSONArray("days")
        for (i in 0 until (days?.length() ?: 0)) {
            val d = days?.optJSONObject(i) ?: continue
            if (d.optString("d") == day.toString()) list = d.optJSONArray("rows")
        }
        val n = list?.length() ?: 0
        if (n == 0) {
            root.addView(muted(if (de) "Keine Termine an diesem Tag" else "Bu gün randevu yok"))
        } else {
            val down = (0 until n).count { list?.optJSONObject(it)?.optBoolean("x") == true }
            root.addView(section(if (de) "$n Termine" else "$n randevu"))
            var headed = false
            for (i in 0 until n) {
                val r = list?.optJSONObject(i) ?: continue
                if (r.optBoolean("x") && !headed) {
                    headed = true
                    root.addView(downHead(down))
                }
                val sub = listOf(r.optString("r"), r.optString("c"), r.optString("a")).filter { it.isNotBlank() }.joinToString(" · ")
                root.addView(calRow(r.optString("t"), r.optString("w"), sub, r.optString("k")))
            }
        }
        root.addView(chip(if (de) "Jetzt aktualisieren" else "Şimdi güncelle", true) {
            if (sendToPhone("/callin/cal", "1")) {
                say(if (de) "Wird aktualisiert…" else "Güncelleniyor…")
                scroll.performHapticFeedback(HapticFeedbackConstants.CONFIRM)
            } else {
                say(if (de) "Telefon nicht verbunden" else "Telefon bağlı değil")
            }
        }.apply {
            minHeight = dp(40)
            layoutParams = wide().apply { topMargin = dp(10) }
        })
        val at = cal.optLong("at", 0L)
        if (at > 0) {
            val time = java.text.SimpleDateFormat("HH:mm", java.util.Locale.ROOT).format(java.util.Date(at))
            root.addView(centerText((if (de) "Stand: " else "Güncellendi: ") + time, 10f, MUTED, false).apply { setPadding(0, dp(4), 0, 0) })
        }
    }

    private fun workday(from: java.time.LocalDate, step: Long): java.time.LocalDate {
        var d = from.plusDays(step)
        while (d.dayOfWeek == java.time.DayOfWeek.SATURDAY || d.dayOfWeek == java.time.DayOfWeek.SUNDAY) d = d.plusDays(step)
        return d
    }

    // Web takvimi gibi: kart, randevu sonucunun rengiyle dolu; yazı zemine göre koyu ya da beyaz.
    private fun calRow(time: String, who: String, sub: String, fill: String = ""): LinearLayout {
        val bg = hex(fill)
        val ink = if (bg == null) Color.WHITE else ink(bg)
        val row = card(false).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            if (bg != null) (background as GradientDrawable).setColor(bg)
        }
        row.addView(TextView(this).apply {
            text = time
            setTextColor(if (bg == null) ACCENT else ink)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            typeface = Typeface.DEFAULT_BOLD
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { marginEnd = dp(8) }
        })
        val text = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        text.addView(TextView(this).apply {
            this.text = who.ifBlank { if (de) "Termin" else "Randevu" }
            setTextColor(ink)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            typeface = Typeface.DEFAULT_BOLD
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        })
        if (sub.isNotBlank()) {
            text.addView(TextView(this).apply {
                this.text = sub
                setTextColor(if (bg == null) MUTED else (ink and 0x00FFFFFF) or 0xD0000000.toInt())
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                maxLines = 1
                ellipsize = TextUtils.TruncateAt.END
            })
        }
        row.addView(text)
        return row
    }

    private fun hex(raw: String): Int? = try {
        if (raw.matches(Regex("#[0-9a-fA-F]{6}"))) Color.parseColor(raw) else null
    } catch (_: Exception) {
        null
    }

    private fun ink(color: Int): Int {
        fun lin(c: Int): Double = (c / 255.0).let { if (it <= 0.03928) it / 12.92 else Math.pow((it + 0.055) / 1.055, 2.4) }
        val lum = 0.2126 * lin(Color.red(color)) + 0.7152 * lin(Color.green(color)) + 0.0722 * lin(Color.blue(color))
        return if (1.05 / (lum + 0.05) < 3.1) Color.parseColor("#111827") else Color.WHITE
    }

    private fun downHead(n: Int): TextView =
        section(if (de) "↓ Nach unten verschoben ($n)" else "↓ Alta alınanlar ($n)")

    private fun paintLive(data: JSONObject) {
        val board = data.optJSONObject("board")
        val age = System.currentTimeMillis() - (board?.optLong("now") ?: 0L)
        if (board == null || age > 120_000L) {
            root.addView(muted(if (de) "Live-Daten werden geladen…" else "Canlı veri yükleniyor…"))
            if (board == null) return
        }
        fun num(key: String): String = if (board.isNull(key) || !board.has(key)) "—" else board.optInt(key).toString()
        val tiles = listOf(
            Triple(if (de) "Kamp." else "Kamp.", num("open"), ACCENT),
            Triple(if (de) "Klingelt" else "Çalan", num("ring"), Color.parseColor("#fbbf24")),
            Triple(if (de) "Ziel" else "Hedef", num("target"), Color.parseColor("#a78bfa")),
            Triple(if (de) "Gespräch" else "Görüşme", num("oncall"), GREEN),
            Triple(if (de) "Pool" else "Havuz", num("pool"), Color.WHITE),
            Triple(if (de) "Abbruch" else "Düşen", num("abandon"), Color.parseColor("#f87171")),
        )
        tiles.chunked(3).forEach { group ->
            val row = row()
            group.forEach { (name, value, tint) -> row.addView(tile(name, value, tint, 1, true)) }
            root.addView(row)
        }
        val agents = board.optJSONArray("agents")
        val n = agents?.length() ?: 0
        root.addView(section(if (de) "$n Agenten online" else "$n temsilci çevrimiçi"))
        for (i in 0 until n) agents?.optJSONObject(i)?.let { root.addView(agentRow(it)) }
    }

    private fun agentRow(a: JSONObject): LinearLayout {
        val status = a.optString("status")
        val (label, tint) = when (status) {
            "on_call" -> (if (de) "Im Gespräch" else "Görüşmede") to GREEN
            "calling" -> (if (de) "Wählt" else "Arıyor") to Color.parseColor("#fbbf24")
            "wrapping" -> (if (de) "Nachbearbeitung" else "Sonuç yazıyor") to Color.parseColor("#fb923c")
            "break" -> (if (de) "Pause" else "Mola") to Color.parseColor("#f87171")
            "ready" -> (if (de) "Bereit" else "Hazır") to ACCENT
            else -> status to MUTED
        }
        val row = card(false).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        row.addView(TextView(this).apply {
            text = "●"
            setTextColor(tint)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { marginEnd = dp(6) }
        })
        val text = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        text.addView(TextView(this).apply {
            this.text = a.optString("name").ifBlank { "—" }
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            typeface = Typeface.DEFAULT_BOLD
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        })
        val brk = a.optString("brk")
        val sub = listOf(if (status == "break" && brk.isNotBlank()) "$label · $brk" else label, a.optString("camp")).filter { it.isNotBlank() }.joinToString(" · ")
        text.addView(TextView(this).apply {
            this.text = sub
            setTextColor(tint)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        })
        row.addView(text)
        val since = a.optLong("since")
        if (since > 0L) {
            row.addView(android.widget.Chronometer(this).apply {
                base = android.os.SystemClock.elapsedRealtime() - (System.currentTimeMillis() - since).coerceAtLeast(0L)
                setTextColor(tint)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                start()
            })
        }
        return row
    }

    private fun paintNews(data: JSONObject) {
        val face = WatchPrefs.load(this)
        val events = data.optJSONArray("events")
        var any = false
        if (events != null) {
            for (i in 0 until events.length()) {
                val row = events.optJSONObject(i) ?: continue
                if (data.optBoolean("floor") && !WatchPrefs.allows(face, row.optString("key"))) continue
                any = true
                root.addView(eventCard(row.optString("title"), row.optString("body"), eventColor(row.optString("key"))))
            }
        }
        if (!any) root.addView(muted(if (de) "Noch kein Hinweis" else "Henüz bildirim yok"))
    }

    private fun paintCamps(data: JSONObject) {
        if (data.optBoolean("floor") && data.has("pool")) {
            paintWork(data)
            return
        }
        val list = data.optJSONArray("camps")
        val current = data.optJSONObject("camp")?.optString("id").orEmpty()
        if (list == null || list.length() == 0) {
            root.addView(muted(if (de) "Keine Kampagne auf dem Telefon" else "Telefonda kampanya yok"))
            return
        }
        for (i in 0 until list.length()) {
            val row = list.optJSONObject(i) ?: continue
            val id = row.optString("id")
            val name = row.optString("name")
            if (id.isBlank() || name.isBlank()) continue
            root.addView(campRow(name, id == current) {
                pickCamp(data, id, name)
            })
        }
    }

    private fun paintSettings(data: JSONObject) {
        val face = currentFace(data)
        root.addView(section(if (de) "Zahlen" else "Sayılar"))
        face.slots.forEachIndexed { index, key ->
            root.addView(settingRow("${index + 1}", label(key), colorOf(face.colors, key.ifBlank { "live" })) {
                val next = cycle(key)
                val slots = face.slots.toMutableList()
                slots[index] = next
                val colors = face.colors.toMutableMap()
                if (next != "off" && !colors.containsKey(next)) colors[next] = WatchPrefs.fallback(next)
                WatchPrefs.save(this, face.copy(custom = true, slots = slots, colors = colors))
                paint()
            })
        }
        root.addView(section(if (de) "Farben" else "Renkler"))
        WatchPrefs.METRICS.forEach { key ->
            root.addView(settingRow(label(key), "", colorOf(face.colors, key)) {
                val colors = face.colors.toMutableMap()
                val now = colors[key] ?: WatchPrefs.fallback(key)
                val at = WatchPrefs.PALETTE.indexOf(now).let { if (it < 0) 0 else it }
                colors[key] = WatchPrefs.PALETTE[(at + 1) % WatchPrefs.PALETTE.size]
                WatchPrefs.save(this, face.copy(custom = true, colors = colors))
                paint()
            })
        }
        root.addView(section(if (de) "Hinweise" else "Bildirimler"))
        WatchPrefs.EVENTS.forEach { key ->
            val on = face.events[key] != false
            root.addView(settingRow(eventLabel(key), if (on) if (de) "An" else "Açık" else if (de) "Aus" else "Kapalı", if (on) Color.parseColor("#22c55e") else Color.parseColor("#64748b")) {
                val events = face.events.toMutableMap()
                events[key] = !on
                WatchPrefs.save(this, face.copy(custom = true, events = events))
                paint()
            })
        }
    }

    private fun header(data: JSONObject): LinearLayout {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            layoutParams = wide()
        }
        box.addView(TextClock(this).apply {
            format12Hour = "HH:mm"
            format24Hour = "HH:mm"
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            layoutParams = wide()
        })
        box.addView(wordmark())
        val who = data.optJSONObject("who")
        val name = who?.optString("name").orEmpty()
        if (name.isNotBlank()) box.addView(centerText(name, 16f, Color.WHITE, true))
        val sub = listOf(who?.optString("role").orEmpty(), who?.optString("firm").orEmpty()).filter { it.isNotBlank() }.joinToString(" · ")
        if (sub.isNotBlank()) box.addView(centerText(sub, 11f, MUTED, false))
        val camp = data.optJSONObject("camp")?.optString("name").orEmpty()
        if (camp.isNotBlank()) box.addView(pill(camp))
        return box
    }

    private fun nav(floor: Boolean): LinearLayout {
        val items = ArrayList<Pair<String, String>>()
        items.add((if (floor) if (de) "Zahlen" else "Sayılar" else if (de) "Ich" else "Ben") to "home")
        items.add((if (de) "Termine" else "Randevu") to "appts")
        items.add((if (de) "Kalender" else "Takvim") to "cal")
        if (floor) items.add((if (de) "Live" else "Canlı") to "live")
        items.add((if (de) "Hinweise" else "Olay") to "news")
        items.add((if (de) "Kampagne" else "Kampanya") to "camps")
        if (floor) items.add((if (de) "Einst." else "Ayar") to "settings")
        val wrap = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            layoutParams = wide().apply { topMargin = dp(6) }
        }
        items.chunked(2).forEach { group ->
            val line = row()
            group.forEach { (title, key) ->
                line.addView(chip(title, page == key) { go(key) }.apply {
                    setPadding(dp(6), dp(7), dp(6), dp(7))
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                        marginStart = dp(3)
                        marginEnd = dp(3)
                    }
                })
            }
            if (group.size == 1) {
                line.setPadding(wrapInset(), 0, wrapInset(), 0)
            }
            wrap.addView(line)
        }
        return wrap
    }

    // Yönetici: web "Çalışılacak kampanyalar" paneli. Seç, otomatik geçir, Bildir.
    private fun paintWork(data: JSONObject) {
        val pool = data.optJSONArray("pool")
        val work = data.optJSONObject("work")
        val live = ArrayList<String>()
        work?.optJSONArray("ids")?.let { arr -> for (i in 0 until arr.length()) arr.optString(i).takeIf { it.isNotBlank() }?.let(live::add) }
        val pick = draft ?: live.toMutableSet().also { draft = it }
        val auto = draftAuto ?: (work?.optBoolean("auto") == true).also { draftAuto = it }
        val names = HashMap<String, String>()
        for (i in 0 until (pool?.length() ?: 0)) {
            val row = pool?.optJSONObject(i) ?: continue
            names[row.optString("id")] = row.optString("name")
        }

        root.addView(section(if (de) "Jetzt aktiv" else "Şu an çalışılan"))
        val active = live.mapNotNull { names[it] }
        if (active.isEmpty()) {
            root.addView(centerText(if (de) "Keine Vorgabe" else "Seçili kampanya yok", 12f, MUTED, false))
        } else {
            active.forEach { root.addView(pill(it, GREEN_DARK)) }
        }

        root.addView(section(if (de) "Kampagnen wählen" else "Kampanya seç"))
        if (pool == null || pool.length() == 0) {
            root.addView(muted(if (de) "Keine offene Kampagne" else "Açık kampanya yok"))
        }
        for (i in 0 until (pool?.length() ?: 0)) {
            val row = pool?.optJSONObject(i) ?: continue
            val id = row.optString("id")
            if (id.isBlank()) continue
            val left = if (row.isNull("left")) null else row.optInt("left")
            val agents = row.optInt("agents")
            root.addView(workRow(row.optString("name"), left, agents, id in pick, id in live) {
                if (!pick.add(id)) pick.remove(id)
                paint()
            })
        }

        root.addView(settingRow(
            if (de) "Automatisch wechseln" else "Otomatik geçir",
            if (auto) if (de) "An" else "Açık" else if (de) "Aus" else "Kapalı",
            if (auto) GREEN else Color.parseColor("#64748b"),
        ) {
            draftAuto = !auto
            paint()
        })
        root.addView(centerText(
            if (de) "Alle wechseln zur Auswahl. Laufende Gespräche bleiben." else "Herkes seçilene geçer. Açık görüşme kapanmaz.",
            10f, MUTED, false,
        ).apply { setPadding(dp(8), dp(2), dp(8), 0) })

        val tools = row()
        tools.addView(chip(if (de) "Alle" else "Tümü", false) {
            for (j in 0 until (pool?.length() ?: 0)) pool?.optJSONObject(j)?.optString("id")?.takeIf { it.isNotBlank() }?.let(pick::add)
            paint()
        })
        tools.addView(chip(if (de) "Leeren" else "Temizle", false) {
            pick.clear()
            paint()
        })
        root.addView(tools)
        val n = pick.size
        root.addView(chip(if (de) "Senden ($n)" else "Bildir ($n)", true) { sendWork(pick.toList(), auto) }.apply {
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            minHeight = dp(44)
            layoutParams = wide().apply { topMargin = dp(8) }
        })
        val by = work?.optString("by").orEmpty()
        if (by.isNotBlank()) root.addView(centerText((if (de) "Zuletzt: " else "Son bildiren: ") + by, 10f, MUTED, false).apply { setPadding(0, dp(4), 0, 0) })
    }

    private fun workRow(name: String, left: Int?, agents: Int, on: Boolean, live: Boolean, tap: () -> Unit): LinearLayout {
        val row = card(on).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setOnClickListener { tap() }
        }
        row.addView(TextView(this).apply {
            text = if (on) "✓" else ""
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                if (on) setColor(BLUE) else setStroke(dp(2), MUTED)
            }
            layoutParams = LinearLayout.LayoutParams(dp(20), dp(20)).apply { marginEnd = dp(8) }
        })
        val text = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        text.addView(TextView(this).apply {
            this.text = name
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            typeface = Typeface.DEFAULT_BOLD
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.END
        })
        val bits = ArrayList<String>()
        if (left != null) bits.add(if (de) "%,d Daten".format(left).replace(',', '.') else "%,d veri".format(left).replace(',', '.'))
        if (agents > 0) bits.add(if (de) "$agents Pers." else "$agents kişi")
        if (live) bits.add(if (de) "aktiv" else "çalışılıyor")
        text.addView(TextView(this).apply {
            this.text = bits.joinToString(" · ").ifBlank { if (de) "Offen" else "Açık" }
            setTextColor(if (live) GREEN else MUTED)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        })
        row.addView(text)
        return row
    }

    private fun sendWork(ids: List<String>, auto: Boolean) {
        val arr = org.json.JSONArray()
        ids.forEach { arr.put(it) }
        val body = JSONObject().put("ids", arr).put("auto", auto).toString()
        if (!sendToPhone("/callin/work", body)) {
            say(if (de) "Telefon nicht verbunden" else "Telefon bağlı değil")
            return
        }
        say(if (de) "Wird gesendet…" else "Gönderiliyor…")
        scroll.performHapticFeedback(HapticFeedbackConstants.CONFIRM)
    }

    private fun pickCamp(data: JSONObject, id: String, name: String) {
        if (!sendToPhone("/callin/camp", id)) {
            say(if (de) "Telefon nicht verbunden" else "Telefon bağlı değil")
            return
        }
        data.put("camp", JSONObject().put("id", id).put("name", name))
        raw = data.toString()
        say(if (de) "Wird gewechselt…" else "Geçiliyor…")
        paint()
    }

    private fun sendToPhone(path: String, text: String): Boolean {
        val bytes = text.toByteArray(Charsets.UTF_8)
        val saved = getSharedPreferences("callin-watch", MODE_PRIVATE).getString("phone", "").orEmpty()
        val client = Wearable.getMessageClient(this)
        if (saved.isNotBlank()) {
            client.sendMessage(saved, path, bytes)
            return true
        }
        Wearable.getNodeClient(this).connectedNodes.addOnSuccessListener { nodes ->
            if (nodes.isEmpty()) say(if (de) "Telefon nicht verbunden" else "Telefon bağlı değil")
            nodes.forEach { node -> client.sendMessage(node.id, path, bytes) }
        }
        return true
    }

    override fun onMessageReceived(event: MessageEvent) {
        if (event.path != "/callin/ack") return
        val json = try {
            JSONObject(String(event.data, Charsets.UTF_8))
        } catch (_: Exception) {
            return
        }
        val ok = json.optBoolean("ok")
        val work = json.optString("kind") == "work"
        runOnUiThread {
            val msg = when {
                work && ok -> if (de) "An das Team gesendet" else "Personele bildirildi"
                work -> if (de) "Nicht gesendet" else "Gönderilemedi"
                ok -> if (de) "Kampagne gewechselt" else "Kampanyaya geçildi"
                else -> if (de) "callin auf dem Telefon öffnen" else "Telefonda callin'i aç"
            }
            say(msg)
            scroll.performHapticFeedback(if (ok) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.REJECT)
            if (work && ok) {
                val data = parse()
                val ids = org.json.JSONArray()
                draft?.forEach { ids.put(it) }
                data.put("work", JSONObject().put("ids", ids).put("auto", draftAuto == true).put("by", data.optJSONObject("who")?.optString("name").orEmpty()))
                raw = data.toString()
                paint()
            }
        }
    }

    private fun say(text: String) {
        Toast.makeText(this, text, Toast.LENGTH_SHORT).show()
    }

    private fun rememberPhone(host: String?) {
        if (host.isNullOrBlank()) return
        getSharedPreferences("callin-watch", MODE_PRIVATE).edit().putString("phone", host).apply()
    }

    private fun currentFace(data: JSONObject): WatchPrefs.Face {
        val saved = WatchPrefs.load(this)
        if (saved.custom) return saved
        return saved.copy(slots = readSlots(data), colors = readColors(data))
    }

    private fun chip(text: String, on: Boolean, tap: () -> Unit): TextView {
        return TextView(this).apply {
            this.text = text
            setTextColor(if (on) Color.WHITE else ACCENT)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            background = pillBg(if (on) BLUE else CARD)
            minHeight = dp(34)
            setPadding(dp(12), dp(7), dp(12), dp(7))
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                marginStart = dp(3)
                marginEnd = dp(3)
            }
            setOnClickListener { tap() }
        }
    }

    private fun settingRow(title: String, value: String, tint: Int, tap: () -> Unit): LinearLayout {
        val row = card(false).apply { setOnClickListener { tap() } }
        row.orientation = LinearLayout.HORIZONTAL
        row.gravity = Gravity.CENTER_VERTICAL
        row.addView(TextView(this).apply {
            text = title
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        })
        if (value.isNotBlank()) {
            row.addView(TextView(this).apply {
                text = value
                setTextColor(MUTED)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setPadding(dp(6), 0, dp(6), 0)
            })
        }
        row.addView(TextView(this).apply {
            text = " "
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(tint)
            }
            layoutParams = LinearLayout.LayoutParams(dp(12), dp(12))
        })
        return row
    }

    private fun tile(name: String, value: String, tint: Int, scale: Int, tight: Boolean): LinearLayout {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            background = pillBg(CARD)
            setPadding(dp(4), dp(8), dp(4), dp(8))
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginStart = dp(3)
                marginEnd = dp(3)
            }
        }
        val num = when (scale) { 1 -> 18f; 3 -> 26f; else -> 22f }
        val lbl = when (scale) { 1 -> 11f; 3 -> 13f; else -> 12f }
        box.addView(TextView(this).apply {
            text = value
            setTextColor(tint)
            gravity = Gravity.CENTER
            setTextSize(TypedValue.COMPLEX_UNIT_SP, if (tight) num - 4f else num)
            typeface = Typeface.DEFAULT_BOLD
        })
        box.addView(TextView(this).apply {
            text = name
            setTextColor(MUTED)
            gravity = Gravity.CENTER
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            setTextSize(TypedValue.COMPLEX_UNIT_SP, if (tight) lbl - 1f else lbl)
        })
        return box
    }

    private fun apptCard(row: JSONObject): LinearLayout {
        val sub = listOf(row.optString("res"), row.optString("camp")).filter { it.isNotBlank() }.joinToString(" · ")
        return apptCard(row.optString("when"), row.optString("who"), sub, row.optString("col"))
    }

    private fun apptCard(whenText: String, who: String, camp: String, fill: String = ""): LinearLayout {
        val bg = hex(fill)
        val ink = if (bg == null) Color.WHITE else ink(bg)
        val card = card(false)
        if (bg != null) (card.background as GradientDrawable).setColor(bg)
        if (whenText.isNotBlank()) {
            card.addView(TextView(this).apply {
                text = whenText
                setTextColor(if (bg == null) ACCENT else ink)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                typeface = Typeface.DEFAULT_BOLD
                gravity = Gravity.CENTER_HORIZONTAL
            })
        }
        card.addView(TextView(this).apply {
            text = who.ifBlank { if (de) "Termin" else "Randevu" }
            setTextColor(ink)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER_HORIZONTAL
        })
        if (camp.isNotBlank()) {
            card.addView(TextView(this).apply {
                text = camp
                setTextColor(if (bg == null) MUTED else (ink and 0x00FFFFFF) or 0xD0000000.toInt())
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                gravity = Gravity.CENTER_HORIZONTAL
                maxLines = 1
                ellipsize = TextUtils.TruncateAt.END
            })
        }
        return card
    }

    private fun campRow(name: String, on: Boolean, tap: () -> Unit): LinearLayout {
        val row = card(on).apply {
            gravity = Gravity.CENTER
            setOnClickListener { tap() }
        }
        row.addView(TextView(this).apply {
            text = name
            setTextColor(if (on) Color.WHITE else Color.parseColor("#E8EEF8"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.END
        })
        return row
    }

    private fun eventCard(title: String, body: String, tint: Int): LinearLayout {
        val card = card(false)
        card.addView(TextView(this).apply {
            text = title
            setTextColor(tint)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER_HORIZONTAL
        })
        if (body.isNotBlank()) {
            card.addView(TextView(this).apply {
                text = body
                setTextColor(Color.parseColor("#D5DCE8"))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                gravity = Gravity.CENTER_HORIZONTAL
            })
        }
        return card
    }

    private fun card(selected: Boolean): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            background = GradientDrawable().apply {
                cornerRadius = dp(14).toFloat()
                setColor(CARD)
                if (selected) setStroke(dp(2), BLUE)
            }
            setPadding(dp(10), dp(8), dp(10), dp(8))
            layoutParams = wide().apply { topMargin = dp(6) }
        }
    }

    // Uygulama ikonundaki iki hap (lacivert + mavi) beyaz rozet üstünde, yanında callin.one.
    private fun wordmark(): LinearLayout {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            layoutParams = wide().apply { topMargin = dp(2) }
        }
        box.addView(LogoMark(this), LinearLayout.LayoutParams(dp(22), dp(22)).apply { marginEnd = dp(6) })
        val word = android.text.SpannableString("callin.one").apply {
            setSpan(android.text.style.ForegroundColorSpan(ACCENT), 6, 10, android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
        box.addView(TextView(this).apply {
            text = word
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            typeface = Typeface.create("sans-serif", Typeface.BOLD)
            letterSpacing = -0.01f
            includeFontPadding = false
        })
        return box
    }

    private class LogoMark(ctx: android.content.Context) : android.view.View(ctx) {
        private val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG)
        private val rect = android.graphics.RectF()

        override fun onDraw(canvas: android.graphics.Canvas) {
            val s = minOf(width, height).toFloat()
            val cx = width / 2f
            val cy = height / 2f
            paint.color = Color.WHITE
            canvas.drawCircle(cx, cy, s / 2f, paint)
            val k = s / 64f
            canvas.save()
            canvas.rotate(-38f, cx, cy)
            canvas.translate(cx - 32f * k, cy - 32f * k)
            paint.color = NAVY
            rect.set(12f * k, 18f * k, 28f * k, 46f * k)
            canvas.drawRoundRect(rect, 8f * k, 8f * k, paint)
            paint.color = BRAND
            rect.set(36f * k, 18f * k, 52f * k, 46f * k)
            canvas.drawRoundRect(rect, 8f * k, 8f * k, paint)
            canvas.restore()
        }
    }

    private fun pill(text: String, color: Int = BLUE): TextView {
        return TextView(this).apply {
            this.text = text
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            background = pillBg(color)
            setPadding(dp(10), dp(4), dp(10), dp(4))
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                topMargin = dp(4)
            }
        }
    }

    private fun centerText(text: String, size: Float, color: Int, bold: Boolean): TextView {
        return TextView(this).apply {
            this.text = text
            setTextColor(color)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
            if (bold) typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.END
            layoutParams = wide()
        }
    }

    private fun section(text: String): TextView {
        return TextView(this).apply {
            this.text = text
            setTextColor(MUTED)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            gravity = Gravity.CENTER
            layoutParams = wide().apply { topMargin = dp(8) }
        }
    }

    private fun muted(text: String): TextView {
        return centerText(text, 13f, MUTED, false).apply { setPadding(0, dp(12), 0, 0) }
    }

    private fun wrapInset(): Int = resources.displayMetrics.widthPixels / 5

    private fun row(): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            layoutParams = wide().apply { topMargin = dp(6) }
        }
    }

    private fun wide(): LinearLayout.LayoutParams {
        return LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
    }

    private fun pillBg(color: Int): GradientDrawable {
        return GradientDrawable().apply {
            cornerRadius = dp(14).toFloat()
            setColor(color)
        }
    }

    private fun parse(): JSONObject {
        return try {
            if (raw.isBlank()) JSONObject() else JSONObject(raw)
        } catch (_: Exception) {
            JSONObject()
        }
    }

    private fun readSlots(data: JSONObject): List<String> {
        val arr = data.optJSONArray("slots")
        if (arr != null && arr.length() > 0) {
            return List(10) { index ->
                val value = arr.optString(index)
                if (value == "off" || WatchPrefs.METRICS.contains(value)) value else "off"
            }
        }
        return WatchPrefs.METRICS
    }

    private fun readColors(data: JSONObject): Map<String, String> {
        val colors = data.optJSONObject("colors") ?: JSONObject()
        return WatchPrefs.METRICS.associateWith { key ->
            val value = colors.optString(key)
            if (value.startsWith("#") && value.length == 7) value else WatchPrefs.fallback(key)
        }
    }

    private fun number(data: JSONObject, key: String): String {
        if (!data.has(key) || data.isNull(key)) return "–"
        return data.optInt(key).toString()
    }

    private fun label(key: String): String {
        return when (key) {
            "off" -> if (de) "Leer" else "Boş"
            "ring" -> if (de) "Klingelt" else "Çalıyor"
            "talk" -> if (de) "Gespräch" else "Görüşme"
            "calling" -> if (de) "Anruf" else "Arama"
            "ready" -> if (de) "Bereit" else "Hazır"
            "wrap" -> if (de) "Abschluss" else "Sonuç"
            "pause" -> if (de) "Pause" else "Mola"
            "busy" -> if (de) "Belegt" else "Meşgul"
            "today" -> if (de) "Heute" else "Bugün"
            "hour" -> if (de) "Stunde" else "Saat"
            else -> if (de) "Live" else "Canlı"
        }
    }

    private fun eventLabel(key: String): String {
        return when (key) {
            "pick" -> "Slot"
            "book" -> if (de) "Termin" else "Randevu"
            "drop" -> if (de) "Abbruch" else "Slot iptal"
            "clear" -> if (de) "Gelöscht" else "Silindi"
            "move" -> if (de) "Uhrzeit" else "Saat değişti"
            "online" -> if (de) "Bereit" else "Hazır oldu"
            "offline" -> if (de) "Offline" else "Düştü"
            else -> if (de) "Gespräch" else "Görüşme"
        }
    }

    private fun colorOf(colors: Map<String, String>, key: String): Int {
        val raw = colors[key] ?: WatchPrefs.fallback(key)
        return try {
            Color.parseColor(raw)
        } catch (_: Exception) {
            Color.parseColor(WatchPrefs.fallback(key))
        }
    }

    private fun eventColor(key: String): Int {
        val name = when {
            key.startsWith("book") -> "#60a5fa"
            key.startsWith("pick") -> "#c084fc"
            key.startsWith("drop") || key.startsWith("clear") -> "#fb7185"
            key.startsWith("move") -> "#fbbf24"
            key.startsWith("online") -> "#4ade80"
            key.startsWith("offline") -> "#94a3b8"
            else -> "#fb923c"
        }
        return Color.parseColor(name)
    }

    private fun cycle(current: String): String {
        val all = listOf("off") + WatchPrefs.METRICS
        val at = all.indexOf(current).let { if (it < 0) 0 else it }
        return all[(at + 1) % all.size]
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()
    }

    companion object {
        private val INK = Color.parseColor("#0B1220")
        private val CARD = Color.parseColor("#152033")
        private val BLUE = Color.parseColor("#2F6BFF")
        private val ACCENT = Color.parseColor("#60A5FA")
        private val MUTED = Color.parseColor("#9AA6BD")
        private val GREEN = Color.parseColor("#4ADE80")
        private val GREEN_DARK = Color.parseColor("#166534")
        private val BRAND = Color.parseColor("#2563EB")
        private val NAVY = Color.parseColor("#0F172A")
    }
}
