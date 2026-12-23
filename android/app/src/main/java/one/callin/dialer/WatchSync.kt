package one.callin.dialer

import android.content.Context
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import org.json.JSONArray
import org.json.JSONObject

object WatchSync {
    fun pushEvent(ctx: Context, event: FloorEvent) {
        val payload = JSONObject()
            .put("key", event.key)
            .put("title", event.title)
            .put("body", event.body)
            .put("sound", event.sound)
            .put("vibrate", event.vibrate)
            .toString()
            .toByteArray(Charsets.UTF_8)
        Wearable.getNodeClient(ctx).connectedNodes.addOnSuccessListener { nodes ->
            nodes.forEach { node ->
                Wearable.getMessageClient(ctx).sendMessage(node.id, "/callin/event", payload)
            }
        }
    }

    fun push(ctx: Context, session: Session, prefs: MobilePrefs, view: FloorView, recent: List<FloorEvent>, work: WorkView? = null, cal: JSONObject? = null, board: JSONObject? = null) {
        val de = session.lang == "de"
        val root = JSONObject()
        root.put("floor", view.floor && session.isFloorAdmin())
        root.put("textSize", prefs.textSize)
        if (view.floor && session.isFloorAdmin()) {
            root.put("live", view.live ?: JSONObject.NULL)
            root.put("ring", view.ring ?: JSONObject.NULL)
            root.put("talk", view.talk ?: JSONObject.NULL)
            root.put("calling", view.calling ?: JSONObject.NULL)
            root.put("ready", view.ready ?: JSONObject.NULL)
            root.put("wrap", view.wrap ?: JSONObject.NULL)
            root.put("pause", view.pause ?: JSONObject.NULL)
            root.put("busy", view.busy ?: JSONObject.NULL)
            root.put("today", view.today ?: JSONObject.NULL)
            root.put("hour", view.hour ?: JSONObject.NULL)
        }
        val slots = JSONArray()
        prefs.slots.forEach { slots.put(it) }
        root.put("slots", slots)
        root.put("left", prefs.chipLeft)
        root.put("center", prefs.chipCenter)
        root.put("right", prefs.chipRight)
        root.put("de", de)
        val who = JSONObject()
            .put("name", session.name)
            .put("role", session.roleLabel.ifBlank { roleLabel(session.role, de) })
            .put("firm", session.firmName)
        root.put("who", who)
        root.put("camp", JSONObject().put("id", session.campId).put("name", session.campName))
        val camps = JSONArray()
        session.camps.take(16).forEach { (id, name) ->
            camps.put(JSONObject().put("id", id).put("name", name))
        }
        root.put("camps", camps)
        if (work != null) {
            val ids = JSONArray()
            work.ids.forEach { ids.put(it) }
            root.put("work", JSONObject().put("ids", ids).put("auto", work.auto).put("by", work.by))
            val pool = JSONArray()
            work.camps.take(40).forEach { c ->
                pool.put(JSONObject().put("id", c.id).put("name", c.name).put("left", c.left ?: JSONObject.NULL).put("agents", c.agents))
            }
            root.put("pool", pool)
        }
        val appts = JSONArray()
        view.appts.take(6).forEach { appt ->
            appts.put(
                JSONObject().put("who", appt.who).put("when", appt.whenText).put("camp", appt.camp)
                    .put("res", appt.res).put("col", appt.color).put("down", appt.down),
            )
        }
        root.put("appts", appts)
        if (cal != null) root.put("cal", cal)
        if (board != null && board.has("open")) root.put("board", JSONObject(board.toString()).put("now", System.currentTimeMillis()))
        val on = JSONObject()
        MobilePrefs.METRICS.forEach { key -> on.put(key, prefs.enabled(key)) }
        root.put("on", on)
        val colors = JSONObject()
        MobilePrefs.METRICS.forEach { key ->
            colors.put(key, prefs.colorHex(key))
        }
        root.put("colors", colors)
        val events = JSONArray()
        recent.take(8).forEach { event ->
            events.put(JSONObject().put("title", event.title).put("body", event.body).put("key", event.key))
        }
        root.put("events", events)
        root.put("at", System.currentTimeMillis())
        val request = PutDataMapRequest.create("/callin/floor").apply {
            dataMap.putString("json", root.toString())
            dataMap.putLong("t", System.currentTimeMillis())
        }.asPutDataRequest().setUrgent()
        Wearable.getDataClient(ctx).putDataItem(request)
    }

    private fun roleLabel(role: String, de: Boolean): String {
        return when (role) {
            "super_admin" -> if (de) "Superadmin" else "Süper admin"
            "firm_admin", "admin" -> if (de) "Firmenadmin" else "Firma admin"
            "qc" -> "QC"
            "field_agent" -> if (de) "Außendienst" else "Saha"
            else -> if (de) "Mitarbeiter" else "Temsilci"
        }
    }
}
