package one.callin.dialer

import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import org.json.JSONObject

class PhoneLink : WearableListenerService() {
    override fun onMessageReceived(event: MessageEvent) {
        when (event.path) {
            "/callin/camp" -> {
                val id = String(event.data, Charsets.UTF_8).trim()
                if (!id.matches(UUID)) return
                ack(event.sourceNodeId, "camp", CallinRuntime.selectCamp(id))
            }
            "/callin/work" -> work(event)
            "/callin/cal" -> LiveNotifService.refreshCal(this)
            "/callin/live" -> LiveNotifService.wantLive(this)
        }
    }

    // Saatten "Bildir": çalışılacak kampanyaları web paneliyle aynı yere yazar.
    private fun work(event: MessageEvent) {
        val session = Store.session(this)
        if (session == null || !session.isFloorAdmin()) {
            ack(event.sourceNodeId, "work", false)
            return
        }
        val json = try {
            JSONObject(String(event.data, Charsets.UTF_8))
        } catch (_: Exception) {
            ack(event.sourceNodeId, "work", false)
            return
        }
        val arr = json.optJSONArray("ids")
        val ids = ArrayList<String>()
        if (arr != null) {
            for (i in 0 until arr.length()) {
                val id = arr.optString(i).trim()
                if (id.matches(UUID) && id !in ids) ids.add(id)
            }
        }
        val ok = FloorPoller().sendWork(session, ids, json.optBoolean("auto"))
        ack(event.sourceNodeId, "work", ok)
        if (ok) LiveNotifService.poke(this)
    }

    private fun ack(node: String, kind: String, ok: Boolean) {
        val body = JSONObject().put("kind", kind).put("ok", ok).toString().toByteArray(Charsets.UTF_8)
        Wearable.getMessageClient(this).sendMessage(node, "/callin/ack", body)
    }

    companion object {
        private val UUID = Regex("^[0-9a-fA-F-]{36}$")
    }
}
