package one.callin.dialer

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat

object Notifier {
    const val LIVE_ID = 41
    private const val LIVE_CH = "callin_live"
    private const val EVENT_CH = "callin_events"

    fun ensure(ctx: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = ctx.getSystemService(NotificationManager::class.java)
        val live = NotificationChannel(LIVE_CH, "Canlı durum", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Canlı, arama ve bugünkü randevu sayıları"
            setShowBadge(false)
        }
        val events = NotificationChannel(EVENT_CH, "Randevu ve slot", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Slot seçimi ve randevu bildirimleri"
        }
        nm.createNotificationChannel(live)
        nm.createNotificationChannel(events)
    }

    fun ongoing(ctx: Context, title: String, body: String): Notification {
        ensure(ctx)
        return NotificationCompat.Builder(ctx, LIVE_CH)
            .setSmallIcon(R.drawable.ic_stat_callin)
            .setColor(0xFF2563EB.toInt())
            .setContentTitle(title)
            .setContentText(body.replace("\n", " · "))
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setContentIntent(openIntent(ctx))
            .build()
    }

    fun event(ctx: Context, event: FloorEvent) {
        ensure(ctx)
        val id = (event.key.hashCode() and 0x7fffffff) % 20000 + 100
        val note = NotificationCompat.Builder(ctx, EVENT_CH)
            .setSmallIcon(R.drawable.ic_stat_callin)
            .setColor(0xFF2563EB.toInt())
            .setContentTitle(event.title)
            .setContentText(event.body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(event.body))
            .setAutoCancel(true)
            .setContentIntent(openIntent(ctx))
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

    private fun openIntent(ctx: Context): PendingIntent {
        val intent = Intent(ctx, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return PendingIntent.getActivity(ctx, 7, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
}
