package one.callin.wear

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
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
    private var settings = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val inset = BoxInsetLayout(this)
        val scroll = ScrollView(this)
        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(8), dp(12), dp(16))
            setBackgroundColor(INK)
        }
        scroll.addView(root)
        inset.addView(scroll)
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
                    if (item.uri.path == "/callin/floor") {
                        val json = DataMapItem.fromDataItem(item).dataMap.getString("json")
                        if (!json.isNullOrBlank()) {
                            raw = json
                            paint()
                        }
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
        val data = try {
            if (raw.isBlank()) JSONObject() else JSONObject(raw)
        } catch (_: Exception) {
            JSONObject()
        }
        de = data.optBoolean("de")
        root.removeAllViews()
        root.addView(wordmark())
        root.addView(switcher())
        if (settings) paintSettings(data) else paintFace(data)
    }

    private fun paintFace(data: JSONObject) {
        if (raw.isBlank()) {
            root.addView(muted(if (de) "Wartet auf das Telefon" else "Telefon bağlanınca sayılar burada"))
            return
        }
        val face = WatchPrefs.load(this)
        val slots = if (face.custom) face.slots else readSlots(data)
        val colors = if (face.custom) face.colors else readColors(data)
        val shown = slots.filter { it != "off" && WatchPrefs.METRICS.contains(it) }
        if (shown.isEmpty()) {
            root.addView(muted(if (de) "Keine Zahl gewählt" else "Seçili sayı yok"))
        } else {
            shown.chunked(if (shown.size > 5) 5 else shown.size).forEach { rowKeys ->
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER
                    setPadding(0, dp(6), 0, 0)
                }
                rowKeys.forEach { key ->
                    row.addView(tile(label(key), number(data, key), colorOf(colors, key), shown.size > 4))
                }
                root.addView(row)
            }
        }
        val events = data.optJSONArray("events")
        if (events != null && events.length() > 0) {
            root.addView(section(if (de) "Zuletzt" else "Son olaylar"))
            for (i in 0 until events.length()) {
                val row = events.optJSONObject(i) ?: continue
                if (!WatchPrefs.allows(face, row.optString("key"))) continue
                root.addView(eventCard(row.optString("title"), row.optString("body"), eventColor(row.optString("key"))))
            }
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

    private fun currentFace(data: JSONObject): WatchPrefs.Face {
        val saved = WatchPrefs.load(this)
        if (saved.custom) return saved
        return saved.copy(slots = readSlots(data), colors = readColors(data))
    }

    private fun switcher(): LinearLayout {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            setPadding(0, dp(6), 0, dp(2))
        }
        row.addView(chip(if (de) "Zahlen" else "Sayılar", !settings) {
            settings = false
            paint()
        })
        row.addView(chip(if (de) "Einstellungen" else "Ayarlar", settings) {
            settings = true
            paint()
        })
        return row
    }

    private fun chip(text: String, on: Boolean, tap: () -> Unit): TextView {
        return TextView(this).apply {
            this.text = text
            setTextColor(if (on) INK else Color.parseColor("#E8B84A"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(if (on) Color.parseColor("#E8B84A") else Color.parseColor("#121826"))
            }
            setPadding(dp(10), dp(6), dp(10), dp(6))
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                marginEnd = dp(6)
            }
            setOnClickListener { tap() }
        }
    }

    private fun settingRow(title: String, value: String, tint: Int, tap: () -> Unit): LinearLayout {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(Color.parseColor("#121826"))
            }
            setPadding(dp(10), dp(8), dp(10), dp(8))
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                topMargin = dp(4)
            }
            setOnClickListener { tap() }
        }
        row.addView(TextView(this).apply {
            text = title
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        })
        if (value.isNotBlank()) {
            row.addView(TextView(this).apply {
                text = value
                setTextColor(Color.parseColor("#9AA4B8"))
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
            layoutParams = LinearLayout.LayoutParams(dp(14), dp(14))
        })
        return row
    }

    private fun tile(name: String, value: String, tint: Int, compact: Boolean): LinearLayout {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(Color.parseColor("#121826"))
            }
            val pad = if (compact) dp(4) else dp(8)
            setPadding(pad, pad, pad, pad)
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = dp(3)
            }
        }
        box.addView(TextView(this).apply {
            text = value
            setTextColor(tint)
            gravity = Gravity.CENTER
            setTextSize(TypedValue.COMPLEX_UNIT_SP, if (compact) 16f else 28f)
            typeface = Typeface.DEFAULT_BOLD
        })
        box.addView(TextView(this).apply {
            text = name
            setTextColor(Color.parseColor("#9AA4B8"))
            gravity = Gravity.CENTER
            setTextSize(TypedValue.COMPLEX_UNIT_SP, if (compact) 9f else 11f)
        })
        return box
    }

    private fun eventCard(title: String, body: String, tint: Int): LinearLayout {
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(Color.parseColor("#101826"))
            }
            setPadding(dp(10), dp(8), dp(10), dp(8))
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                topMargin = dp(6)
            }
        }
        card.addView(TextView(this).apply {
            text = title
            setTextColor(tint)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            typeface = Typeface.DEFAULT_BOLD
        })
        if (body.isNotBlank()) {
            card.addView(TextView(this).apply {
                text = body
                setTextColor(Color.parseColor("#D5DCE8"))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            })
        }
        return card
    }

    private fun wordmark(): TextView {
        return TextView(this).apply {
            text = "callin"
            setTextColor(Color.parseColor("#E8B84A"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            letterSpacing = 0.12f
        }
    }

    private fun section(text: String): TextView {
        return TextView(this).apply {
            this.text = text
            setTextColor(Color.parseColor("#7E8AA3"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            setPadding(dp(2), dp(10), 0, dp(2))
        }
    }

    private fun muted(text: String): TextView {
        return TextView(this).apply {
            this.text = text
            setTextColor(Color.parseColor("#9AA4B8"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            gravity = Gravity.CENTER
            setPadding(0, dp(16), 0, 0)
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
            "pick" -> if (de) "Slot" else "Slot"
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
        private val INK = Color.parseColor("#070B14")
    }
}
