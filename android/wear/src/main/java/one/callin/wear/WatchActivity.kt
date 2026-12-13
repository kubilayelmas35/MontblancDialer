package one.callin.wear

import android.app.Activity
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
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

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val inset = BoxInsetLayout(this)
        val scroll = ScrollView(this)
        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(10), dp(14), dp(18))
            setBackgroundColor(Color.parseColor("#070B14"))
        }
        scroll.addView(root)
        inset.addView(scroll)
        inset.setBackgroundColor(Color.parseColor("#070B14"))
        setContentView(inset)
        showWaiting()
    }

    override fun onResume() {
        super.onResume()
        Wearable.getDataClient(this).addListener(this)
        Wearable.getDataClient(this).dataItems.addOnSuccessListener { buffer ->
            try {
                for (item in buffer) {
                    if (item.uri.path == "/callin/floor") {
                        val json = DataMapItem.fromDataItem(item).dataMap.getString("json")
                        if (!json.isNullOrBlank()) render(json)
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
                runOnUiThread { render(json) }
            }
        } finally {
            events.release()
        }
    }

    private fun showWaiting() {
        root.removeAllViews()
        root.addView(wordmark())
        root.addView(muted(if (de) "Wartet auf das Telefon" else "Telefon bağlanınca sayılar burada"))
    }

    private fun render(raw: String) {
        val data = try {
            JSONObject(raw)
        } catch (_: Exception) {
            return
        }
        de = data.optBoolean("de")
        val on = data.optJSONObject("on") ?: JSONObject()
        val colors = data.optJSONObject("colors") ?: JSONObject()
        root.removeAllViews()
        root.addView(wordmark())
        root.addView(heroRow(data, colors))

        val rest = listOf("live", "ring", "talk", "calling", "ready", "wrap", "pause", "today").filter { key ->
            on.optBoolean(key) && key != data.optString("left") && key != data.optString("center") && key != data.optString("right")
        }
        if (rest.isNotEmpty()) {
            val grid = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                setPadding(0, dp(8), 0, 0)
            }
            rest.forEach { key ->
                grid.addView(tile(label(key), number(data, key), color(colors, key), true))
            }
            root.addView(grid)
        }

        val events = data.optJSONArray("events")
        if (events != null && events.length() > 0) {
            root.addView(section(if (de) "Zuletzt" else "Son olaylar"))
            for (i in 0 until events.length()) {
                val row = events.optJSONObject(i) ?: continue
                root.addView(eventCard(row.optString("title"), row.optString("body"), eventColor(row.optString("key"))))
            }
        }
    }

    private fun heroRow(data: JSONObject, colors: JSONObject): LinearLayout {
        val left = data.optString("left", "live")
        val center = data.optString("center", "calling")
        val right = data.optString("right", "today")
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(6), 0, 0)
            addView(tile(label(left), number(data, left), color(colors, left), false))
            if (center.isNotBlank() && center != "off") {
                addView(tile(label(center), number(data, center), color(colors, center), false))
            }
            addView(tile(label(right), number(data, right), color(colors, right), false))
        }
    }

    private fun tile(name: String, value: String, tint: Int, compact: Boolean): LinearLayout {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            background = GradientDrawable().apply {
                cornerRadius = dp(14).toFloat()
                setColor(Color.parseColor("#121826"))
            }
            val pad = if (compact) dp(6) else dp(10)
            setPadding(pad, pad, pad, pad)
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = dp(4)
            }
        }
        box.addView(TextView(this).apply {
            text = value
            setTextColor(tint)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, if (compact) 20f else 32f)
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
        })
        box.addView(TextView(this).apply {
            text = name
            setTextColor(Color.parseColor("#9AA4B8"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            gravity = Gravity.CENTER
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
        if (body.isNotBlank() && body != "callin.one") {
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
            setPadding(dp(2), dp(12), 0, dp(2))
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

    private fun number(data: JSONObject, key: String): String {
        if (!data.has(key) || data.isNull(key)) return "–"
        return data.optInt(key).toString()
    }

    private fun label(key: String): String {
        return when (key) {
            "ring" -> if (de) "Klingelt" else "Çalıyor"
            "talk" -> if (de) "Gespräch" else "Görüşme"
            "calling" -> if (de) "Anruf" else "Arama"
            "ready" -> if (de) "Bereit" else "Hazır"
            "wrap" -> if (de) "Abschluss" else "Sonuç"
            "pause" -> if (de) "Pause" else "Mola"
            "today" -> if (de) "Heute" else "Bugün"
            else -> if (de) "Live" else "Canlı"
        }
    }

    private fun color(colors: JSONObject, key: String): Int {
        val raw = colors.optString(key)
        return try {
            if (raw.startsWith("#") && raw.length == 7) Color.parseColor(raw) else fallback(key)
        } catch (_: Exception) {
            fallback(key)
        }
    }

    private fun fallback(key: String): Int {
        return Color.parseColor(when (key) {
            "ring" -> "#fb7185"
            "talk" -> "#ef4444"
            "calling" -> "#f97316"
            "ready" -> "#38bdf8"
            "wrap" -> "#fbbf24"
            "pause" -> "#a78bfa"
            "today" -> "#e8b84a"
            else -> "#22c55e"
        })
    }

    private fun eventColor(key: String): Int {
        val name = when {
            key.startsWith("book") -> "#60a5fa"
            key.startsWith("pick") -> "#c084fc"
            key.startsWith("drop") -> "#fb7185"
            key.startsWith("clear") -> "#fb7185"
            key.startsWith("move") -> "#fbbf24"
            key.startsWith("online") -> "#4ade80"
            key.startsWith("offline") -> "#94a3b8"
            key.startsWith("talk") -> "#fb923c"
            else -> "#e8b84a"
        }
        return Color.parseColor(name)
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()
    }
}
