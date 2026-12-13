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

    fun push(ctx: Context, prefs: MobilePrefs, view: FloorView, recent: List<FloorEvent>, de: Boolean) {
        val root = JSONObject()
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
        val slots = JSONArray()
        prefs.slots.forEach { slots.put(it) }
        root.put("slots", slots)
        root.put("left", prefs.chipLeft)
        root.put("center", prefs.chipCenter)
        root.put("right", prefs.chipRight)
        root.put("de", de)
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
}
