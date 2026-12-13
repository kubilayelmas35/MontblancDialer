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
import android.util.TypedValue
import android.view.Gravity
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.core.app.ActivityCompat
import androidx.wear.widget.BoxInsetLayout
import com.google.android.gms.wearable.DataClient
import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.Wearable
import org.json.JSONObject

class WatchActivity : Activity(), DataClient.OnDataChangedListener {
    private lateinit var root: LinearLayout
    private var de = false
    private var raw = ""
    private var page = "home"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val inset = BoxInsetLayout(this)
        val scroll = ScrollView(this).apply { isFillViewport = true }
        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(4), dp(2), dp(4), dp(18))
        }
        scroll.addView(root, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        val boxed = BoxInsetLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        boxed.boxedEdges = BoxInsetLayout.LayoutParams.BOX_ALL
        inset.addView(scroll, boxed)
        inset.setBackgroundColor(INK)
        setContentView(inset)
        if (Build.VERSION.SDK_INT >= 33 && ActivityCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 41)
        }
        paint()
    }

    override fun onResume() {
        super.onResume()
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
        root.addView(nav(floor))
        when (page) {
            "appts" -> paintAppts(data)
            "news" -> paintNews(data)
            "camps" -> paintCamps(data)
            "settings" -> if (floor) paintSettings(data) else paintHome(data, false)
            else -> paintHome(data, floor)
        }
    }

    private fun paintHome(data: JSONObject, floor: Boolean) {
        if (!floor) {
            val next = data.optJSONArray("appts")?.optJSONObject(0)
            if (next == null) {
                root.addView(muted(if (de) "Kein Termin in der Reihe" else "Sırada randevu yok"))
            } else {
                root.addView(apptCard(next.optString("when"), next.optString("who"), next.optString("camp")))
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
        items.chunked(3).forEach { group ->
            val line = row()
            group.forEach { (title, key) ->
                line.addView(chip(title, page == key) {
                    page = key
                    paint()
                })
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
            setTextColor(if (on) Color.WHITE else GOLD)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            background = pillBg(if (on) BLUE else CARD)
            setPadding(dp(10), dp(6), dp(10), dp(6))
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
                setTextColor(GOLD)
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
        return centerText("callin", 13f, GOLD, true).apply { letterSpacing = 0.14f }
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
        private val GOLD = Color.parseColor("#E8B84A")
        private val MUTED = Color.parseColor("#9AA6BD")
    }
}
