package one.callin.dialer

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import android.media.AudioAttributes
import android.view.View
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat

data class LiveFace(
    val left: String,
    val leftLabel: String,
    val leftColor: Int,
    val center: String,
    val centerLabel: String,
    val centerColor: Int,
    val showCenter: Boolean,
    val right: String,
    val rightLabel: String,
    val rightColor: Int,
    val detail: String,
)

object Notifier {
    const val LIVE_ID = 41
    private const val LIVE_CH = "callin_live"
    private const val EVENT_CH = "callin_events"

    fun ensure(ctx: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(channel(LIVE_CH, "Canlı durum", "Canlı, arama ve bugünkü randevu sayıları", NotificationManager.IMPORTANCE_LOW, false))
        nm.createNotificationChannel(channel(EVENT_CH, "Deneme", "Deneme bildirimi", NotificationManager.IMPORTANCE_HIGH, true))
        nm.createNotificationChannel(channel("callin_evt_pick", "Slot seçildi", "Bir slot seçilince", NotificationManager.IMPORTANCE_HIGH, true))
        nm.createNotificationChannel(channel("callin_evt_book", "Randevu", "Randevu kaydedilince", NotificationManager.IMPORTANCE_HIGH, true))
        nm.createNotificationChannel(channel("callin_evt_drop", "Slot iptal", "Seçilen slot bırakılınca", NotificationManager.IMPORTANCE_HIGH, true))
        nm.createNotificationChannel(channel("callin_evt_clear", "Randevu silindi", "Bir randevu silinince", NotificationManager.IMPORTANCE_HIGH, true))
        nm.createNotificationChannel(channel("callin_evt_move", "Saat değişti", "Randevu saati değişince", NotificationManager.IMPORTANCE_HIGH, true))
    }

    fun ongoing(ctx: Context, title: String, body: String): Notification {
        ensure(ctx)
        return base(ctx, LIVE_CH)
            .setContentTitle(title)
            .setContentText(body.replace("\n", " · "))
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .build()
    }

    fun ongoingChip(ctx: Context, face: LiveFace, de: Boolean): Notification {
        ensure(ctx)
        val small = RemoteViews(ctx.packageName, R.layout.notif_live)
        val big = RemoteViews(ctx.packageName, R.layout.notif_live)
        bind(small, face, false)
        bind(big, face, true)
        return base(ctx, LIVE_CH)
            .setContentTitle("callin.one")
            .setContentText(face.detail.replace("\n", " · "))
            .setCustomContentView(small)
            .setCustomBigContentView(big)
            .setStyle(NotificationCompat.DecoratedCustomViewStyle())
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .addAction(R.drawable.ic_stat_callin, if (de) "Einstellungen" else "Ayarlar", settingsIntent(ctx))
            .build()
    }

    fun event(ctx: Context, event: FloorEvent) {
        ensure(ctx)
        val id = (event.key.hashCode() and 0x7fffffff) % 20000 + 100
        val note = base(ctx, eventChannel(ctx, event))
            .setContentTitle(event.title)
            .setContentText(event.body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(event.body))
            .setAutoCancel(true)
            .build()
        ctx.getSystemService(NotificationManager::class.java).notify(id, note)
    }

    fun test(ctx: Context, de: Boolean) {
        event(
            ctx,
            FloorEvent(
                "test:${System.currentTimeMillis()}",
                "callin.one",
                if (de) "Testmitteilung. Hinweise sind bereit." else "Deneme bildirimi. Bildirimler hazır.",
            ),
        )
    }

    fun openSystemSettings(ctx: Context) {
        ctx.startActivity(systemSettingsIntent(ctx))
    }

    private fun bind(views: RemoteViews, face: LiveFace, detail: Boolean) {
        views.setTextViewText(R.id.chip_left, face.left)
        views.setTextViewText(R.id.chip_left_label, face.leftLabel)
        views.setTextColor(R.id.chip_left, face.leftColor)
        views.setTextViewText(R.id.chip_center, face.center)
        views.setTextViewText(R.id.chip_center_label, face.centerLabel)
        views.setTextColor(R.id.chip_center, face.centerColor)
        views.setViewVisibility(R.id.chip_center_box, if (face.showCenter) View.VISIBLE else View.GONE)
        views.setTextViewText(R.id.chip_right, face.right)
        views.setTextViewText(R.id.chip_right_label, face.rightLabel)
        views.setTextColor(R.id.chip_right, face.rightColor)
        views.setTextViewText(R.id.chip_detail, face.detail)
        views.setViewVisibility(R.id.chip_detail, if (detail) View.VISIBLE else View.GONE)
    }

    private fun eventChannel(ctx: Context, event: FloorEvent): String {
        val base = channelFor(event.key)
        val id = base + (if (event.sound) "_s" else "_q") + (if (event.vibrate) "v" else "s")
        if (Build.VERSION.SDK_INT >= 26) {
            val nm = ctx.getSystemService(NotificationManager::class.java)
            if (nm.getNotificationChannel(id) == null) {
                val importance = if (event.sound) NotificationManager.IMPORTANCE_HIGH else NotificationManager.IMPORTANCE_LOW
                val ch = NotificationChannel(id, channelName(base), importance)
                ch.enableVibration(event.vibrate)
                if (event.sound) {
                    ch.setSound(Settings.System.DEFAULT_NOTIFICATION_URI, AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                        .build())
                } else {
                    ch.setSound(null, null)
                }
                nm.createNotificationChannel(ch)
            }
        }
        return id
    }

    private fun channelName(base: String): String {
        return when (base) {
            "callin_evt_pick" -> "Slot seçildi"
            "callin_evt_book" -> "Randevu"
            "callin_evt_drop" -> "Slot iptal"
            "callin_evt_clear" -> "Randevu silindi"
            "callin_evt_move" -> "Saat değişti"
            "callin_evt_online" -> "Temsilci hazır"
            "callin_evt_offline" -> "Temsilci düştü"
            "callin_evt_talk" -> "Görüşme"
            else -> "Bildirim"
        }
    }

    private fun channelFor(key: String): String {
        return when {
            key.startsWith("pick") -> "callin_evt_pick"
            key.startsWith("book") -> "callin_evt_book"
            key.startsWith("drop") -> "callin_evt_drop"
            key.startsWith("clear") -> "callin_evt_clear"
            key.startsWith("move") -> "callin_evt_move"
            key.startsWith("online") -> "callin_evt_online"
            key.startsWith("offline") -> "callin_evt_offline"
            key.startsWith("talk") -> "callin_evt_talk"
            else -> EVENT_CH
        }
    }

    private fun channel(id: String, name: String, description: String, importance: Int, badge: Boolean): NotificationChannel {
        return NotificationChannel(id, name, importance).apply {
            this.description = description
            setShowBadge(badge)
        }
    }

    private fun base(ctx: Context, channelId: String): NotificationCompat.Builder {
        return NotificationCompat.Builder(ctx, channelId)
            .setSmallIcon(R.drawable.ic_stat_callin)
            .setColor(0xFF2563EB.toInt())
            .setContentIntent(openIntent(ctx))
    }

    private fun openIntent(ctx: Context): PendingIntent {
        val intent = Intent(ctx, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return PendingIntent.getActivity(ctx, 7, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun settingsIntent(ctx: Context): PendingIntent {
        return PendingIntent.getActivity(ctx, 8, systemSettingsIntent(ctx), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun systemSettingsIntent(ctx: Context): Intent {
        return Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
            putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
    }
}
