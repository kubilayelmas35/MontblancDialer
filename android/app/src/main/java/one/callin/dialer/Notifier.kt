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
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat

data class ChipCell(val value: String, val label: String, val color: Int)

data class LiveFace(val cells: List<ChipCell>, val scale: Int = 2)

object Notifier {
    const val LIVE_ID = 41
    private const val LIVE_CH = "callin_live"
    private const val EVENT_CH = "callin_events"
    private const val TASK_CH = "callin_tasks"
    private const val REMIND_CH = "callin_remind"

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
        bind(small, face, true)
        bind(big, face, false)
        val line = face.cells.joinToString(" · ") { "${it.value} ${it.label}" }
        return base(ctx, LIVE_CH)
            .setContentTitle("callin.one")
            .setContentText(line)
            .setCustomContentView(small)
            .setCustomBigContentView(big)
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

    fun taskId(task: DeskTask): Int = (("${task.kind}:${task.id}").hashCode() and 0x7fffffff) % 20000 + 30000

    // İzin talebi: Onayla/Reddet bildirimden; kalite kontrol: uygulamada QC sayfasını açar.
    fun task(ctx: Context, task: DeskTask, de: Boolean) {
        ensure(ctx)
        if (Build.VERSION.SDK_INT >= 26) {
            val nm = ctx.getSystemService(NotificationManager::class.java)
            if (nm.getNotificationChannel(TASK_CH) == null) {
                nm.createNotificationChannel(channel(TASK_CH, if (de) "Aufgaben" else "Onay bekleyenler", if (de) "Urlaub und Qualitätskontrolle" else "İzin talebi ve kalite kontrol", NotificationManager.IMPORTANCE_HIGH, true))
            }
        }
        val id = taskId(task)
        val page = when (task.kind) {
            "leave" -> "leave"
            "ops" -> "stall"
            else -> "qc"
        }
        val b = NotificationCompat.Builder(ctx, TASK_CH)
            .setSmallIcon(R.drawable.ic_stat_callin)
            .setColor(0xFF2563EB.toInt())
            .setContentTitle(task.title)
            .setContentText(task.body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(task.body))
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setContentIntent(pageIntent(ctx, page, id))
        if (task.kind == "leave") {
            b.addAction(R.drawable.ic_stat_callin, if (de) "Genehmigen" else "Onayla", taskAction(ctx, task, TaskReceiver.APPROVE, id))
            b.addAction(R.drawable.ic_stat_callin, if (de) "Ablehnen" else "Reddet", taskAction(ctx, task, TaskReceiver.REJECT, id + 1))
        } else {
            b.addAction(R.drawable.ic_stat_callin, if (de) "Prüfen" else "İncele", pageIntent(ctx, page, id + 2))
        }
        ctx.getSystemService(NotificationManager::class.java).notify(id, b.build())
    }

    fun reminder(ctx: Context, task: DeskTask, de: Boolean) {
        ensure(ctx)
        if (Build.VERSION.SDK_INT >= 26) {
            val nm = ctx.getSystemService(NotificationManager::class.java)
            if (nm.getNotificationChannel(REMIND_CH) == null) {
                nm.createNotificationChannel(channel(REMIND_CH, if (de) "Rückrufe" else "Arama hatırlatmaları", if (de) "Fällige Wiedervorlagen" else "Zamanı gelen aranacaklar", NotificationManager.IMPORTANCE_HIGH, true))
            }
        }
        val id = taskId(task)
        val note = NotificationCompat.Builder(ctx, REMIND_CH)
            .setSmallIcon(R.drawable.ic_stat_callin)
            .setColor(0xFF2563EB.toInt())
            .setContentTitle(task.title)
            .setContentText(task.body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(task.body))
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setContentIntent(pageIntent(ctx, "wiedervorlage", id))
            .addAction(R.drawable.ic_stat_callin, if (de) "Öffnen" else "Aç", pageIntent(ctx, "wiedervorlage", id + 2))
            .build()
        ctx.getSystemService(NotificationManager::class.java).notify(id, note)
    }

    fun taskDone(ctx: Context, task: DeskTask, text: String) {
        ensure(ctx)
        val note = NotificationCompat.Builder(ctx, TASK_CH)
            .setSmallIcon(R.drawable.ic_stat_callin)
            .setColor(0xFF16A34A.toInt())
            .setContentTitle(task.title)
            .setContentText(text)
            .setTimeoutAfter(8000)
            .setAutoCancel(true)
            .build()
        ctx.getSystemService(NotificationManager::class.java).notify(taskId(task), note)
    }

    private fun taskAction(ctx: Context, task: DeskTask, action: String, code: Int): PendingIntent {
        val intent = Intent(ctx, TaskReceiver::class.java).apply {
            this.action = action
            putExtra("kind", task.kind)
            putExtra("id", task.id)
            putExtra("title", task.title)
            putExtra("body", task.body)
        }
        return PendingIntent.getBroadcast(ctx, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    fun pageIntent(ctx: Context, page: String, code: Int): PendingIntent {
        val intent = Intent(ctx, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(MainActivity.EXTRA_PAGE, page)
        }
        return PendingIntent.getActivity(ctx, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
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

    private val cells = intArrayOf(R.id.c0, R.id.c1, R.id.c2, R.id.c3, R.id.c4, R.id.c5, R.id.c6, R.id.c7, R.id.c8, R.id.c9)
    private val nums = intArrayOf(R.id.n0, R.id.n1, R.id.n2, R.id.n3, R.id.n4, R.id.n5, R.id.n6, R.id.n7, R.id.n8, R.id.n9)
    private val labels = intArrayOf(R.id.l0, R.id.l1, R.id.l2, R.id.l3, R.id.l4, R.id.l5, R.id.l6, R.id.l7, R.id.l8, R.id.l9)

    private fun bind(views: RemoteViews, face: LiveFace, compact: Boolean) {
        val scale = if (face.scale == 1 || face.scale == 3) face.scale else 2
        val numberSize = when (scale) {
            1 -> if (compact) 16f else 18f
            3 -> if (compact) 20f else 24f
            else -> if (compact) 18f else 22f
        }
        val labelSize = when (scale) {
            1 -> if (compact) 11f else 12f
            3 -> if (compact) 13f else 14f
            else -> if (compact) 12f else 13f
        }
        for (i in 0 until 10) {
            val cell = face.cells.getOrNull(i)
            if (cell == null || (compact && i >= 5)) {
                views.setViewVisibility(cells[i], View.GONE)
                continue
            }
            views.setViewVisibility(cells[i], View.VISIBLE)
            views.setTextViewText(nums[i], cell.value)
            views.setTextColor(nums[i], cell.color)
            views.setTextViewTextSize(nums[i], TypedValue.COMPLEX_UNIT_SP, numberSize)
            views.setTextViewText(labels[i], cell.label)
            views.setTextViewTextSize(labels[i], TypedValue.COMPLEX_UNIT_SP, labelSize)
        }
        val second = face.cells.size > 5 && !compact
        views.setViewVisibility(R.id.chip_row_1, if (second) View.VISIBLE else View.GONE)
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
