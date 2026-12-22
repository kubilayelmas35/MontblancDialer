package one.callin.dialer

import android.content.Context
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONObject

class PushService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        Push.register(this, token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val d = message.data
        val session = Store.session(this) ?: return
        val de = session.lang == "de"
        val kind = d["kind"].orEmpty()
        val title = d["title"].orEmpty().take(120)
        val body = d["body"].orEmpty().take(400)
        if (title.isBlank()) return
        // Aynı uyarıyı arka plan yoklaması da gösterebilir: kimlikler ortak "görüldü" listesinde.
        val ids = d["ids"].orEmpty().split(',').map { it.trim() }.filter { it.isNotBlank() }
        val prefix = if (kind == "ops") "ops" else kind
        if (ids.isNotEmpty() && ids.all { Store.seen(this, "$prefix:$it") }) return
        ids.forEach { Store.markSeen(this, "$prefix:$it") }
        val task = DeskTask(kind, ids.firstOrNull() ?: d["key"].orEmpty(), title, body)
        if (kind == "wv") Notifier.reminder(this, task, de) else Notifier.task(this, task, de)
    }
}

object Push {
    private const val PREF = "push_token"

    fun sync(ctx: Context) {
        try {
            FirebaseMessaging.getInstance().token.addOnSuccessListener { token -> register(ctx, token) }
        } catch (_: Exception) {
        }
    }

    fun register(ctx: Context, token: String) {
        val app = ctx.applicationContext
        app.getSharedPreferences("callin", Context.MODE_PRIVATE).edit().putString(PREF, token).apply()
        val session = Store.session(app) ?: return
        Thread {
            FloorPoller().rpc(session, "mb_push_register", JSONObject().put("p_platform", "android").put("p_token", token).put("p_lang", session.lang))
        }.start()
    }

    fun forget(ctx: Context) {
        val app = ctx.applicationContext
        val token = app.getSharedPreferences("callin", Context.MODE_PRIVATE).getString(PREF, null) ?: return
        val session = Store.session(app) ?: return
        Thread {
            FloorPoller().rpc(session, "mb_push_unregister", JSONObject().put("p_token", token))
        }.start()
    }
}
