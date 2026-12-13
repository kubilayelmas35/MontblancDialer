package one.callin.dialer

import android.content.Context
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import org.json.JSONArray
import org.json.JSONObject

object WatchSync {
    fun push(ctx: Context, prefs: MobilePrefs, view: FloorView, recent: List<FloorEvent>, de: Boolean) {
        val root = JSONObject()
        root.put("live", view.live ?: JSONObject.NULL)
        root.put("ring", view.ring ?: JSONObject.NULL)
        root.put("talk", view.talk ?: JSONObject.NULL)
        root.put("calling", view.calling ?: JSONObject.NULL)
        root.put("ready", view.ready ?: JSONObject.NULL)
        root.put("wrap", view.wrap ?: JSONObject.NULL)
        root.put("pause", view.pause ?: JSONObject.NULL)
        root.put("today", view.today ?: JSONObject.NULL)
        root.put("left", prefs.chipLeft)
        root.put("center", prefs.chipCenter)
        root.put("right", prefs.chipRight)
        root.put("de", de)
        val on = JSONObject()
        on.put("live", prefs.live)
        on.put("ring", prefs.ring)
        on.put("talk", prefs.talk)
        on.put("calling", prefs.calling)
        on.put("ready", prefs.ready)
        on.put("wrap", prefs.wrap)
        on.put("pause", prefs.pause)
        on.put("today", prefs.today)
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
