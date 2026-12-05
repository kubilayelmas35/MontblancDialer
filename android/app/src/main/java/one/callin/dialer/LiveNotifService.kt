package one.callin.dialer

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.content.ContextCompat

class LiveNotifService : Service() {
    private val poller = FloorPoller()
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
        if (session == null || !prefs.any()) {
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
        if (session != null && prefs.any()) {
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
                if (session == null || !prefs.any()) break
                try {
                    lock.acquire(20_000L)
                    poller.accountPrefs(session)?.let {
                        prefs = it
                        Store.savePrefs(this, prefsJson(it))
                    }
                    if (!prefs.any()) break
                    val view = poller.poll(session, prefs)
                    if (view.authFailed) {
                        val de = session.lang == "de"
                        showText(if (de) "Sitzung abgelaufen. App öffnen." else "Oturum kapandı. Uygulamayı açın.")
                    } else {
                        showChip(session, prefs, view)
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
        val left = side(prefs.chipLeft, prefs, view)
        val right = side(prefs.chipRight, prefs, view)
        val caps = LinkedHashSet<String>()
        if (prefs.live) caps.add("live")
        if (prefs.calling) caps.add("calling")
        if (prefs.today) caps.add("today")
        if (prefs.pick) caps.add("pick")
        if (prefs.book) caps.add("book")
        if (prefs.move) caps.add("move")
        val face = LiveFace(
            left = num(left.second),
            right = num(right.second),
            detail = statusText(session, prefs, view),
            caps = caps,
        )
        val nm = getSystemService(NOTIFICATION_SERVICE) as android.app.NotificationManager
        nm.notify(Notifier.LIVE_ID, Notifier.ongoingChip(this, face, de))
    }

    private fun side(preferred: String, prefs: MobilePrefs, view: FloorView): Pair<String, Int?> {
        val order = listOf(preferred, "live", "calling", "today").distinct()
        val pick = order.firstOrNull { prefs.enabled(it) } ?: preferred
        val value = when (pick) {
            "calling" -> view.calling
            "today" -> view.today
            else -> view.live
        }
        return pick to value
    }

    private fun num(value: Int?): String = value?.toString() ?: "–"

    private fun statusText(session: Session, prefs: MobilePrefs, view: FloorView): String {
        val de = session.lang == "de"
        val lines = ArrayList<String>()
        if (prefs.live && view.live != null) lines.add(if (de) "${view.live} live" else "${view.live} kişi canlı")
        if (prefs.calling && view.calling != null) lines.add(if (de) "${view.calling} im Gespräch" else "${view.calling} kişi aramada")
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

    private fun prefsJson(prefs: MobilePrefs): String {
        return "{" +
            "\"pick\":${prefs.pick},\"book\":${prefs.book},\"drop\":${prefs.drop}," +
            "\"clear\":${prefs.clear},\"move\":${prefs.move},\"live\":${prefs.live}," +
            "\"calling\":${prefs.calling},\"today\":${prefs.today}," +
            "\"chipLeft\":\"${prefs.chipLeft}\",\"chipRight\":\"${prefs.chipRight}\"}"
    }

    companion object {
        fun start(ctx: Context) {
            val session = Store.session(ctx) ?: return
            if (!Store.prefs(ctx).any()) return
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
