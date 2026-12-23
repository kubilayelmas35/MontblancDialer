package one.callin.dialer

import android.content.Context
import org.json.JSONObject

data class Session(
    val token: String,
    val userId: String,
    val firmId: String,
    val role: String,
    val name: String,
    val lang: String,
    val firmName: String = "",
    val roleLabel: String = "",
    val campId: String = "",
    val campName: String = "",
    val camps: List<Pair<String, String>> = emptyList(),
) {
    fun isFloorAdmin(): Boolean {
        return role == "firm_admin" || role == "admin" || role == "super_admin"
    }
}

data class EventTune(
    val on: Boolean,
    val sound: Boolean,
    val vibrate: Boolean,
    val names: Boolean,
)

data class MobilePrefs(
    val events: Map<String, EventTune>,
    val live: Boolean,
    val ring: Boolean,
    val talk: Boolean,
    val calling: Boolean,
    val ready: Boolean,
    val wrap: Boolean,
    val pause: Boolean,
    val busy: Boolean,
    val today: Boolean,
    val hour: Boolean,
    val slots: List<String>,
    val colors: Map<String, String>,
    val textSize: Int = 2,
    val hub: List<String> = HUB_TABS,
) {
    val chipLeft: String get() = slots.getOrElse(0) { "live" }
    val chipCenter: String get() = slots.getOrElse(1) { "calling" }
    val chipRight: String get() = slots.getOrElse(2) { "today" }
    fun tune(key: String): EventTune? {
        val name = when {
            key.startsWith("pick") -> "pick"
            key.startsWith("book") -> "book"
            key.startsWith("drop") -> "drop"
            key.startsWith("clear") -> "clear"
            key.startsWith("move") -> "move"
            key.startsWith("online") -> "online"
            key.startsWith("offline") -> "offline"
            key.startsWith("talk") -> "talk"
            else -> return null
        }
        return events[name]
    }

    fun anyEvent(): Boolean = events.values.any { it.on }
    fun anyPersist(): Boolean = live || ring || talk || calling || ready || wrap || pause || busy || today || hour || slots.any { it != "off" }
    fun any(): Boolean = anyEvent() || anyPersist()
    fun enabled(which: String): Boolean = when (which) {
        "off" -> false
        "ring" -> ring
        "talk" -> talk
        "calling" -> calling
        "today" -> today
        "hour" -> hour
        "ready" -> ready
        "wrap" -> wrap
        "pause" -> pause
        "busy" -> busy
        "live" -> live
        else -> false
    }

    fun colorHex(key: String): String {
        val raw = colors[key].orEmpty()
        return if (raw.matches(Regex("#[0-9a-fA-F]{6}")) && !raw.equals("#e8b84a", true)) raw else fallbackColor(key)
    }

    fun toJson(): String {
        val ev = events.entries.joinToString(",") { (key, tune) ->
            "\"$key\":{\"on\":${tune.on},\"sound\":${tune.sound},\"vibrate\":${tune.vibrate},\"names\":${tune.names}}"
        }
        val cols = METRICS.joinToString(",") { key ->
            "\"$key\":\"${colorHex(key)}\""
        }
        val slotJson = slots.joinToString(",") { "\"$it\"" }
        return "{\"live\":$live,\"ring\":$ring,\"talk\":$talk,\"calling\":$calling,\"ready\":$ready,\"wrap\":$wrap,\"pause\":$pause,\"busy\":$busy,\"today\":$today,\"hour\":$hour," +
            "\"textSize\":$textSize,\"hub\":[${hub.joinToString(",") { "\"$it\"" }}],\"slots\":[$slotJson],\"chipLeft\":\"$chipLeft\",\"chipCenter\":\"$chipCenter\",\"chipRight\":\"$chipRight\",\"colors\":{$cols},\"events\":{$ev}}"
    }

    companion object {
        val METRICS = listOf("live", "ring", "talk", "calling", "ready", "wrap", "pause", "busy", "today", "hour")
        val HUB_TABS = listOf("cal", "work", "floor", "appts")
        const val SLOT_COUNT = 10
        private val SIDES = METRICS.toSet() + "off"
        private val KEYS = listOf("pick", "book", "drop", "clear", "move", "online", "offline", "talk")
        val DEFAULT = from(null)

        fun from(raw: JSONObject?): MobilePrefs {
            fun metric(key: String, fallback: Boolean): Boolean {
                if (raw == null || !raw.has(key)) return fallback
                return raw.optBoolean(key, fallback)
            }
            fun side(key: String, fallback: String, allowOff: Boolean = false): String {
                val value = raw?.optString(key).orEmpty()
                if (value == "off") return if (allowOff) "off" else fallback
                return if (METRICS.contains(value)) value else fallback
            }
            val nested = raw?.optJSONObject("events")
            val events = HashMap<String, EventTune>()
            KEYS.forEach { key ->
                val fallbackOn = key == "pick" || key == "book" || key == "drop" || key == "clear" || key == "move"
                events[key] = tuneOf(nested?.opt(key) ?: raw?.opt(key), fallbackOn)
            }
            val colorObj = raw?.optJSONObject("colors")
            val colors = HashMap<String, String>()
            METRICS.forEach { key ->
                val value = colorObj?.optString(key).orEmpty()
                colors[key] = if (value.matches(Regex("#[0-9a-fA-F]{6}")) && !value.equals("#e8b84a", true)) value else fallbackColor(key)
            }
            return MobilePrefs(
                events,
                metric("live", true),
                metric("ring", true),
                metric("talk", true),
                metric("calling", true),
                metric("ready", true),
                metric("wrap", true),
                metric("pause", true),
                metric("busy", true),
                metric("today", true),
                metric("hour", true),
                readSlots(raw),
                colors,
                textSizeOf(raw),
                hubOf(raw),
            )
        }

        /** Sekmeli widget: seçili sekmeler, ayardaki sırayla; hiç seçilmezse hepsi. */
        fun hubOf(raw: JSONObject?): List<String> {
            val arr = raw?.optJSONArray("hub") ?: return HUB_TABS
            val out = (0 until arr.length()).map { arr.optString(it) }.filter { it in HUB_TABS }.distinct()
            return out.ifEmpty { HUB_TABS }
        }

        fun textSizeOf(raw: JSONObject?): Int {
            val n = raw?.optInt("textSize", 2) ?: 2
            return if (n == 1 || n == 3) n else 2
        }

        fun readSlots(raw: JSONObject?): List<String> {
            val arr = raw?.optJSONArray("slots")
            if (arr != null && arr.length() > 0) {
                return List(SLOT_COUNT) { index ->
                    val value = arr.optString(index)
                    when {
                        value == "off" -> "off"
                        METRICS.contains(value) -> value
                        else -> "off"
                    }
                }
            }
            if (raw == null) return METRICS.take(SLOT_COUNT)
            val picked = listOf("chipLeft", "chipCenter", "chipRight").map { key ->
                val value = raw.optString(key)
                if (value == "off" || METRICS.contains(value)) value else ""
            }.filter { it.isNotBlank() && it != "off" }
            val rest = METRICS.filter { it !in picked }
            return (picked + rest + List(SLOT_COUNT) { "off" }).take(SLOT_COUNT)
        }

        fun fallbackColor(key: String): String = when (key) {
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

        private fun tuneOf(value: Any?, fallbackOn: Boolean): EventTune {
            if (value is Boolean) return EventTune(value, true, true, true)
            if (value is JSONObject) {
                return EventTune(
                    if (value.has("on")) value.optBoolean("on") else fallbackOn,
                    if (value.has("sound")) value.optBoolean("sound") else true,
                    if (value.has("vibrate")) value.optBoolean("vibrate") else true,
                    if (value.has("names")) value.optBoolean("names") else true,
                )
            }
            return EventTune(fallbackOn, true, true, true)
        }
    }
}

private fun readCamps(raw: JSONObject): List<Pair<String, String>> {
    val arr = raw.optJSONArray("camps") ?: return emptyList()
    val out = ArrayList<Pair<String, String>>()
    for (i in 0 until arr.length()) {
        val row = arr.optJSONObject(i) ?: continue
        val id = row.optString("id")
        val name = row.optString("name").trim()
        if (id.isNotBlank() && name.isNotBlank()) out.add(id to name)
    }
    return out.take(16)
}

object Store {
    private const val FILE = "callin"
    private const val SESSION = "session"
    private const val PREFS = "prefs"

    private fun box(ctx: Context) = ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    fun saveSession(ctx: Context, json: String) {
        box(ctx).edit().putString(SESSION, json).apply()
    }

    fun savePrefs(ctx: Context, json: String) {
        box(ctx).edit().putString(PREFS, json).apply()
    }

    fun clear(ctx: Context) {
        box(ctx).edit().remove(SESSION).apply()
    }

    fun lang(ctx: Context): String = session(ctx)?.lang ?: "tr"

    fun bioLock(ctx: Context): Boolean = box(ctx).getBoolean("bio_lock", false)

    fun setBioLock(ctx: Context, on: Boolean) {
        box(ctx).edit().putBoolean("bio_lock", on).apply()
    }

    fun seen(ctx: Context, key: String): Boolean {
        val set = box(ctx).getStringSet("seen_tasks", emptySet()) ?: emptySet()
        return set.contains(key)
    }

    fun markSeen(ctx: Context, key: String) {
        val set = (box(ctx).getStringSet("seen_tasks", emptySet()) ?: emptySet()).toMutableList()
        if (set.contains(key)) return
        set.add(key)
        while (set.size > 60) set.removeAt(0)
        box(ctx).edit().putStringSet("seen_tasks", set.toSet()).apply()
    }

    fun saveWidget(ctx: Context, json: String) {
        box(ctx).edit().putString("widget", json).apply()
    }

    fun widget(ctx: Context): String? = box(ctx).getString("widget", null)

    fun saveWidgetTasks(ctx: Context, json: String) {
        box(ctx).edit().putString("widget_tasks", json).apply()
    }

    fun widgetTasks(ctx: Context): String? = box(ctx).getString("widget_tasks", null)

    fun str(ctx: Context, key: String): String = box(ctx).getString(key, null).orEmpty()

    fun putStr(ctx: Context, key: String, value: String?) {
        box(ctx).edit().apply { if (value == null) remove(key) else putString(key, value) }.apply()
    }

    fun session(ctx: Context): Session? {
        val raw = box(ctx).getString(SESSION, null) ?: return null
        return try {
            val o = JSONObject(raw)
            val token = o.optString("token")
            val userId = o.optString("userId")
            if (token.length < 16 || userId.isBlank()) null
            else Session(
                token = token,
                userId = userId,
                firmId = o.optString("firmId"),
                role = o.optString("role"),
                name = o.optString("name"),
                lang = if (o.optString("lang") == "de") "de" else "tr",
                firmName = o.optString("firmName"),
                roleLabel = o.optString("roleLabel"),
                campId = o.optString("campId"),
                campName = o.optString("campName"),
                camps = readCamps(o),
            )
        } catch (_: Exception) {
            null
        }
    }

    fun prefs(ctx: Context): MobilePrefs {
        val raw = box(ctx).getString(PREFS, null) ?: return MobilePrefs.DEFAULT
        return try {
            MobilePrefs.from(JSONObject(raw))
        } catch (_: Exception) {
            MobilePrefs.DEFAULT
        }
    }
}
