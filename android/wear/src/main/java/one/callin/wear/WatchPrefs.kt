package one.callin.wear

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

object WatchPrefs {
    private const val FILE = "callin-watch"
    val METRICS = listOf("live", "ring", "talk", "calling", "ready", "wrap", "pause", "busy", "today", "hour")
    val EVENTS = listOf("pick", "book", "drop", "clear", "move", "online", "offline", "talk")
    val PALETTE = listOf("#22c55e", "#38bdf8", "#f97316", "#ef4444", "#fb7185", "#a78bfa", "#60a5fa", "#fbbf24", "#2dd4bf", "#f43f5e")

    data class Face(
        val custom: Boolean,
        val slots: List<String>,
        val colors: Map<String, String>,
        val events: Map<String, Boolean>,
    )

    private fun box(ctx: Context) = ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    fun load(ctx: Context): Face {
        val raw = box(ctx).getString("face", null) ?: return defaults()
        return try {
            from(JSONObject(raw))
        } catch (_: Exception) {
            defaults()
        }
    }

    fun save(ctx: Context, face: Face) {
        box(ctx).edit().putString("face", toJson(face).toString()).apply()
    }

    fun defaults(): Face {
        return Face(
            false,
            METRICS,
            METRICS.associateWith { fallback(it) },
            EVENTS.associateWith { true },
        )
    }

    fun kind(key: String): String {
        return when {
            key.startsWith("pick") -> "pick"
            key.startsWith("book") -> "book"
            key.startsWith("drop") -> "drop"
            key.startsWith("clear") -> "clear"
            key.startsWith("move") -> "move"
            key.startsWith("online") -> "online"
            key.startsWith("offline") -> "offline"
            key.startsWith("talk") -> "talk"
            else -> ""
        }
    }

    fun allows(face: Face, key: String): Boolean {
        if (!face.custom) return true
        val name = kind(key)
        if (name.isBlank()) return true
        return face.events[name] != false
    }

    fun fallback(key: String): String {
        return when (key) {
            "ring" -> "#fb7185"
            "talk" -> "#ef4444"
            "calling" -> "#f97316"
            "ready" -> "#38bdf8"
            "wrap" -> "#fbbf24"
            "pause" -> "#a78bfa"
            "busy" -> "#f43f5e"
            "today" -> "#60a5fa"
            "hour" -> "#2dd4bf"
            else -> "#22c55e"
        }
    }

    private fun from(raw: JSONObject): Face {
        val slots = raw.optJSONArray("slots")
        val colors = raw.optJSONObject("colors") ?: JSONObject()
        val events = raw.optJSONObject("events") ?: JSONObject()
        return Face(
            raw.optBoolean("custom"),
            List(10) { index ->
                val value = slots?.optString(index).orEmpty()
                if (value == "off" || METRICS.contains(value)) value.ifBlank { "off" } else "off"
            },
            METRICS.associateWith { key ->
                val value = colors.optString(key)
                if (value.startsWith("#") && value.length == 7 && !value.equals("#e8b84a", true)) value else fallback(key)
            },
            EVENTS.associateWith { key -> if (events.has(key)) events.optBoolean(key) else true },
        )
    }

    private fun toJson(face: Face): JSONObject {
        val slots = JSONArray()
        face.slots.forEach { slots.put(it) }
        val colors = JSONObject()
        face.colors.forEach { (key, value) -> colors.put(key, value) }
        val events = JSONObject()
        face.events.forEach { (key, value) -> events.put(key, value) }
        return JSONObject()
            .put("custom", face.custom)
            .put("slots", slots)
            .put("colors", colors)
            .put("events", events)
    }
}
