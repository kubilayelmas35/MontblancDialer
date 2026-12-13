package one.callin.wear

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.WearableListenerService
import org.json.JSONObject
import androidx.core.app.NotificationCompat

class WatchListener : WearableListenerService() {
    override fun onMessageReceived(event: MessageEvent) {
        if (event.path != "/callin/event") return
        val json = try {
            JSONObject(String(event.data, Charsets.UTF_8))
        } catch (_: Exception) {
            return
        }
        notify(json.optString("key"), json.optString("title"), json.optString("body"), json.optBoolean("sound", true), json.optBoolean("vibrate", true))
    }

    override fun onDataChanged(events: DataEventBuffer) {
        try {
            for (event in events) {
                if (event.type != DataEvent.TYPE_CHANGED) continue
                if (event.dataItem.uri.path != "/callin/floor") continue
                val raw = DataMapItem.fromDataItem(event.dataItem).dataMap.getString("json") ?: continue
                val data = try {
                    JSONObject(raw)
                } catch (_: Exception) {
                    continue
                }
                val list = data.optJSONArray("events") ?: continue
                val box = getSharedPreferences("callin-watch", MODE_PRIVATE)
                if (!box.getBoolean("booted", false)) {
                    val known = box.getStringSet("seen", emptySet())?.toMutableSet() ?: mutableSetOf()
                    for (i in 0 until list.length()) {
                        val key = list.optJSONObject(i)?.optString("key").orEmpty()
                        if (key.isNotBlank()) known.add(key)
                    }
                    box.edit().putStringSet("seen", known).putBoolean("booted", true).apply()
                    continue
                }
                for (i in 0 until list.length()) {
                    val row = list.optJSONObject(i) ?: continue
                    notify(row.optString("key"), row.optString("title"), row.optString("body"), true, true)
                }
            }
        } finally {
            events.release()
        }
    }

    private fun notify(key: String, title: String, body: String, sound: Boolean, vibrate: Boolean) {
        if (key.isBlank() || title.isBlank()) return
        val face = WatchPrefs.load(this)
        if (!WatchPrefs.allows(face, key)) return
        val seen = getSharedPreferences("callin-watch", MODE_PRIVATE)
        val known = seen.getStringSet("seen", emptySet())?.toMutableSet() ?: mutableSetOf()
        if (!known.add(key)) return
        while (known.size > 40) known.remove(known.first())
        seen.edit().putStringSet("seen", known).apply()

        val nm = getSystemService(NotificationManager::class.java)
        if (android.os.Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            val channel = NotificationChannel(CHANNEL, "callin", if (sound) NotificationManager.IMPORTANCE_HIGH else NotificationManager.IMPORTANCE_DEFAULT)
            channel.enableVibration(vibrate)
            if (!sound) channel.setSound(null, null)
            nm.createNotificationChannel(channel)
        }
        val open = PendingIntent.getActivity(
            this,
            7,
            Intent(this, WatchActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val note = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_callin)
            .setContentTitle(title)
            .setContentText(body)
            .setAutoCancel(true)
            .setContentIntent(open)
            .setCategory(NotificationCompat.CATEGORY_EVENT)
            .build()
        nm.notify((key.hashCode() and 0x7fffffff) % 20000 + 100, note)
    }

    companion object {
        private const val CHANNEL = "callin_watch"
    }
}
