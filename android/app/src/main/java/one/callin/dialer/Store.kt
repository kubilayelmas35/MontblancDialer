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
)

data class MobilePrefs(
    val pick: Boolean,
    val book: Boolean,
    val drop: Boolean,
    val clear: Boolean,
    val move: Boolean,
    val live: Boolean,
    val calling: Boolean,
    val today: Boolean,
    val chipLeft: String,
    val chipRight: String,
) {
    fun anyEvent(): Boolean = pick || book || drop || clear || move
    fun anyPersist(): Boolean = live || calling || today
    fun any(): Boolean = anyEvent() || anyPersist()
    fun enabled(which: String): Boolean = when (which) {
        "calling" -> calling
        "today" -> today
        "live" -> live
        else -> false
    }

    companion object {
        val DEFAULT = MobilePrefs(true, true, true, true, true, true, true, true, "live", "today")

        fun from(raw: JSONObject?): MobilePrefs {
            if (raw == null) return DEFAULT
            fun on(key: String) = if (raw.has(key)) raw.optBoolean(key) else true
            fun side(key: String, fallback: String): String {
                val value = raw.optString(key)
                return if (value == "live" || value == "calling" || value == "today") value else fallback
            }
            return MobilePrefs(
                on("pick"), on("book"), on("drop"), on("clear"), on("move"),
                on("live"), on("calling"), on("today"),
                side("chipLeft", "live"), side("chipRight", "today"),
            )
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
