package one.callin.dialer

import android.app.Service
import android.graphics.Color
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import java.util.ArrayDeque
import android.os.PowerManager
import androidx.core.content.ContextCompat

class LiveNotifService : Service() {
    private val poller = FloorPoller()
    private val recent = ArrayDeque<FloorEvent>()
    private val running = java.util.concurrent.atomic.AtomicBoolean(false)
    private val wake = java.util.concurrent.atomic.AtomicBoolean(false)
    private var thread: Thread? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val session = Store.session(this)
        val prefs = Store.prefs(this)
        val de = session?.lang == "de"
        val starting = if (de) "Hinweise werden gestartet" else "Bildirimler açılıyor"
        val note = Notifier.ongoing(this, "callin.one", starting)
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(Notifier.LIVE_ID, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(Notifier.LIVE_ID, note)
        }
        if (session == null || !session.isFloorAdmin() || !prefs.any()) {
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        wake.set(true)
        if (running.compareAndSet(false, true)) {
            thread = Thread({ loop() }, "callin-floor").also { it.start() }
        }
        return START_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        val session = Store.session(this)
        val prefs = Store.prefs(this)
        if (session != null && session.isFloorAdmin() && prefs.any()) {
            ContextCompat.startForegroundService(this, Intent(this, LiveNotifService::class.java))
        }
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        running.set(false)
        thread?.interrupt()
        super.onDestroy()
    }

    private fun loop() {
        val lock = (getSystemService(POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "callin:floor")
        try {
            while (running.get() && !Thread.currentThread().isInterrupted) {
                val session = Store.session(this)
                var prefs = Store.prefs(this)
                if (session == null || !session.isFloorAdmin() || !prefs.any()) break
                try {
                    lock.acquire(20_000L)
                    poller.accountPrefs(session)?.let {
                        prefs = it
                        Store.savePrefs(this, it.toJson())
                    }
                    if (!session.isFloorAdmin() || !prefs.any()) break
                    val view = poller.poll(session, prefs)
                    if (view.authFailed) {
                        val de = session.lang == "de"
                        showText(if (de) "Sitzung abgelaufen. App öffnen." else "Oturum kapandı. Uygulamayı açın.")
                    } else {
                        remember(view.events)
                        showChip(session, prefs, view)
                        WatchSync.push(this, prefs, view, recent.toList(), session.lang == "de")
                        if (!isForeground()) view.events.forEach { Notifier.event(this, it) }
                    }
                } catch (_: Exception) {
                } finally {
                    if (lock.isHeld) lock.release()
                }
                sleep()
            }
        } finally {
            running.set(false)
            if (lock.isHeld) lock.release()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
        }
    }

    private fun showText(body: String) {
        val nm = getSystemService(NOTIFICATION_SERVICE) as android.app.NotificationManager
        nm.notify(Notifier.LIVE_ID, Notifier.ongoing(this, "callin.one", body))
    }

    private fun showChip(session: Session, prefs: MobilePrefs, view: FloorView) {
        val de = session.lang == "de"
        val left = side(prefs.chipLeft, view)
        val center = side(prefs.chipCenter, view)
        val right = side(prefs.chipRight, view)
        val face = LiveFace(
            left = num(left.second),
            leftLabel = metricLabel(left.first, de),
            leftColor = parseColor(prefs.colorHex(left.first)),
            center = num(center.second),
            centerLabel = metricLabel(center.first, de),
            centerColor = parseColor(prefs.colorHex(center.first)),
            showCenter = center.first != "off",
            right = num(right.second),
            rightLabel = metricLabel(right.first, de),
            rightColor = parseColor(prefs.colorHex(right.first)),
            detail = statusText(session, prefs, view),
        )
        val nm = getSystemService(NOTIFICATION_SERVICE) as android.app.NotificationManager
        nm.notify(Notifier.LIVE_ID, Notifier.ongoingChip(this, face, de))
    }

    private fun side(preferred: String, view: FloorView): Pair<String, Int?> {
        if (preferred == "off") return "off" to null
        val pick = if (MobilePrefs.METRICS.contains(preferred)) preferred else "live"
        return pick to metricValue(pick, view)
    }

    private fun metricValue(key: String, view: FloorView): Int? {
        return when (key) {
            "ring" -> view.ring
            "talk" -> view.talk
            "calling" -> view.calling
            "ready" -> view.ready
            "wrap" -> view.wrap
            "pause" -> view.pause
            "today" -> view.today
            "off" -> null
            else -> view.live
        }
    }

    private fun metricLabel(key: String, de: Boolean): String {
        return when (key) {
            "ring" -> if (de) "Klingelt" else "Çalıyor"
            "talk" -> if (de) "Gespräch" else "Görüşme"
            "calling" -> if (de) "Anruf" else "Arama"
            "today" -> if (de) "Heute" else "Bugün"
            "ready" -> if (de) "Bereit" else "Hazır"
            "wrap" -> if (de) "Abschluss" else "Sonuç"
            "pause" -> if (de) "Pause" else "Mola"
            else -> if (de) "Live" else "Canlı"
        }
    }

    private fun num(value: Int?): String = value?.toString() ?: "–"

    private fun parseColor(hex: String): Int {
        return try {
            Color.parseColor(hex)
        } catch (_: Exception) {
            Color.parseColor("#22c55e")
        }
    }

    private fun remember(events: List<FloorEvent>) {
        events.forEach { event ->
            if (recent.none { it.key == event.key }) recent.addFirst(event)
        }
        while (recent.size > 8) recent.removeLast()
    }

    private fun statusText(session: Session, prefs: MobilePrefs, view: FloorView): String {
        val de = session.lang == "de"
        val lines = ArrayList<String>()
        if (prefs.live && view.live != null) lines.add(if (de) "${view.live} live" else "${view.live} kişi canlı")
        if (prefs.ring && view.ring != null) lines.add(if (de) "${view.ring} klingeln" else "${view.ring} kişi çalıyor")
        if (prefs.talk && view.talk != null) lines.add(if (de) "${view.talk} im Gespräch" else "${view.talk} görüşmede")
        if (prefs.calling && view.calling != null) lines.add(if (de) "${view.calling} in der Wahl" else "${view.calling} kişi aramada")
        if (prefs.ready && view.ready != null) lines.add(if (de) "${view.ready} bereit" else "${view.ready} kişi hazır")
        if (prefs.wrap && view.wrap != null) lines.add(if (de) "${view.wrap} Abschluss" else "${view.wrap} sonuçta")
        if (prefs.pause && view.pause != null) lines.add(if (de) "${view.pause} Pause" else "${view.pause} kişi molada")
        if (prefs.today && view.today != null) lines.add(if (de) "Heute ${view.today} Termine" else "Bugün ${view.today} randevu")
        if (lines.isEmpty()) {
            return if (prefs.anyEvent()) {
                if (de) "Slot- und Terminhinweise sind an" else "Slot ve randevu bildirimleri açık"
            } else if (de) "Hinweise sind an" else "Bildirimler açık"
        }
        return lines.joinToString("\n")
    }

    private fun isForeground(): Boolean {
        return try {
            val am = getSystemService(ACTIVITY_SERVICE) as android.app.ActivityManager
            val mine = am.runningAppProcesses?.firstOrNull { it.processName == packageName } ?: return false
            mine.importance == android.app.ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
        } catch (_: Exception) {
            false
        }
    }

    private fun sleep() {
        var left = 20_000L
        while (left > 0 && running.get()) {
            if (wake.compareAndSet(true, false)) return
            val step = minOf(500L, left)
            try {
                Thread.sleep(step)
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                return
            }
            left -= step
        }
    }

    companion object {
        fun start(ctx: Context) {
            val session = Store.session(ctx) ?: return
            if (!session.isFloorAdmin() || !Store.prefs(ctx).any()) return
            ContextCompat.startForegroundService(ctx, Intent(ctx, LiveNotifService::class.java).putExtra("user", session.userId))
        }

        fun poke(ctx: Context) {
            start(ctx)
        }

        fun stop(ctx: Context) {
            ctx.stopService(Intent(ctx, LiveNotifService::class.java))
        }
    }
}
