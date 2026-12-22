package one.callin.dialer

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class TaskReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val ok = when (intent.action) {
            APPROVE -> true
            REJECT -> false
            else -> return
        }
        val id = intent.getStringExtra("id").orEmpty()
        if (intent.getStringExtra("kind") != "leave" || id.isBlank()) return
        val task = DeskTask("leave", id, intent.getStringExtra("title").orEmpty(), intent.getStringExtra("body").orEmpty())
        val session = Store.session(ctx) ?: return
        val de = session.lang == "de"
        val pending = goAsync()
        Thread {
            try {
                val done = FloorPoller().reviewLeave(session, id, ok)
                val text = when {
                    !done -> if (de) "Nicht gespeichert. App öffnen." else "Kaydedilemedi. Uygulamayı açın."
                    ok -> if (de) "Genehmigt" else "Onaylandı"
                    else -> if (de) "Abgelehnt" else "Reddedildi"
                }
                Notifier.taskDone(ctx, task, "$text · ${task.body}")
            } finally {
                pending.finish()
            }
        }.start()
    }

    companion object {
        const val APPROVE = "one.callin.dialer.LEAVE_APPROVE"
        const val REJECT = "one.callin.dialer.LEAVE_REJECT"
    }
}
