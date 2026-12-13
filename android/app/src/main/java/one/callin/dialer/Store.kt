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
    val calling: Boolean,
    val ready: Boolean,
    val pause: Boolean,
    val today: Boolean,
    val chipLeft: String,
    val chipRight: String,
) {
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
    fun anyPersist(): Boolean = live || calling || ready || pause || today
    fun any(): Boolean = anyEvent() || anyPersist()
    fun enabled(which: String): Boolean = when (which) {
        "calling" -> calling
        "today" -> today
        "ready" -> ready
        "pause" -> pause
        "live" -> live
        else -> false
    }

    fun toJson(): String {
        val ev = events.entries.joinToString(",") { (key, tune) ->
            "\"$key\":{\"on\":${tune.on},\"sound\":${tune.sound},\"vibrate\":${tune.vibrate},\"names\":${tune.names}}"
        }
        return "{\"live\":$live,\"calling\":$calling,\"ready\":$ready,\"pause\":$pause,\"today\":$today," +
            "\"chipLeft\":\"$chipLeft\",\"chipRight\":\"$chipRight\",\"events\":{$ev}}"
    }

    companion object {
        private val SIDES = setOf("live", "calling", "ready", "pause", "today")
        private val KEYS = listOf("pick", "book", "drop", "clear", "move", "online", "offline", "talk")
        val DEFAULT = from(null)

        fun from(raw: JSONObject?): MobilePrefs {
            fun metric(key: String, fallback: Boolean): Boolean {
                if (raw == null || !raw.has(key)) return fallback
                return raw.optBoolean(key, fallback)
            }
            fun side(key: String, fallback: String): String {
                val value = raw?.optString(key).orEmpty()
                return if (SIDES.contains(value)) value else fallback
            }
            val nested = raw?.optJSONObject("events")
            val events = HashMap<String, EventTune>()
            KEYS.forEach { key ->
                val fallbackOn = key == "pick" || key == "book" || key == "drop" || key == "clear" || key == "move"
                events[key] = tuneOf(nested?.opt(key) ?: raw?.opt(key), fallbackOn)
            }
            return MobilePrefs(
                events,
                metric("live", true),
                metric("calling", true),
                metric("ready", true),
                metric("pause", false),
                metric("today", true),
                side("chipLeft", "live"),
                side("chipRight", "today"),
            )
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
