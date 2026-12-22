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
import com.google.android.gms.wearable.Wearable
import org.json.JSONObject

class WatchActivity : Activity(), DataClient.OnDataChangedListener {
    private lateinit var root: LinearLayout
    private lateinit var scroll: ScrollView
    private var de = false
    private var raw = ""
    private var page = "home"
    private var rotaryAcc = 0f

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
        scroll.requestFocus()
        val demo = intent?.getStringExtra("demo")
        if (!demo.isNullOrBlank() && (applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            raw = demo
            paint()
        }
        Wearable.getDataClient(this).addListener(this)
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
        Wearable.getDataClient(this).removeListener(this)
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
        if (!floor && page == "settings") page = "home"
        root.removeAllViews()
        root.addView(header(data))
        if (raw.isBlank()) {
            root.addView(muted(if (de) "Wartet auf das Telefon" else "Telefon bağlanınca hesap burada"))
            return
        }
        val home = page != "appts" && page != "news" && page != "camps" && !(floor && page == "settings")
        if (!home) root.addView(nav(floor))
        when (page) {
            "appts" -> paintAppts(data)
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
                root.addView(apptCard(next.optString("when"), next.optString("who"), next.optString("camp")))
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
        for (i in 0 until list.length()) {
            val row = list.optJSONObject(i) ?: continue
            root.addView(apptCard(row.optString("when"), row.optString("who"), row.optString("camp")))
        }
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

    private fun pickCamp(data: JSONObject, id: String, name: String) {
        sendCamp(id)
        data.put("camp", JSONObject().put("id", id).put("name", name))
        raw = data.toString()
        Toast.makeText(this, if (de) "Auf dem Telefon geöffnet" else "Telefonda açılıyor", Toast.LENGTH_SHORT).show()
        paint()
    }

    private fun sendCamp(id: String) {
        val bytes = id.toByteArray(Charsets.UTF_8)
        val saved = getSharedPreferences("callin-watch", MODE_PRIVATE).getString("phone", "").orEmpty()
        val client = Wearable.getMessageClient(this)
        if (saved.isNotBlank()) {
            client.sendMessage(saved, "/callin/camp", bytes)
            return
        }
        Wearable.getNodeClient(this).connectedNodes.addOnSuccessListener { nodes ->
            nodes.forEach { node -> client.sendMessage(node.id, "/callin/camp", bytes) }
        }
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

    private fun apptCard(whenText: String, who: String, camp: String): LinearLayout {
        val card = card(false)
        if (whenText.isNotBlank()) {
            card.addView(TextView(this).apply {
                text = whenText
                setTextColor(ACCENT)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                typeface = Typeface.DEFAULT_BOLD
                gravity = Gravity.CENTER_HORIZONTAL
            })
        }
        card.addView(TextView(this).apply {
            text = who.ifBlank { if (de) "Termin" else "Randevu" }
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER_HORIZONTAL
        })
        if (camp.isNotBlank()) {
            card.addView(TextView(this).apply {
                text = camp
                setTextColor(MUTED)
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

    private fun wordmark(): TextView {
        return centerText("callin", 13f, ACCENT, true).apply { letterSpacing = 0.14f }
    }

    private fun pill(text: String): TextView {
        return TextView(this).apply {
            this.text = text
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            background = pillBg(BLUE)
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
    }
}
