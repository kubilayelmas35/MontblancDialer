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
    private var tick = 0
    private var cal: org.json.JSONObject? = null

    // Saat takvimi yalnız eşli saat varken çekilir; temsilci telefonlarının çoğunda saat yok.
    private var watchAt = 0L
    private var watchOn = false

    private fun watchNear(): Boolean {
        val now = System.currentTimeMillis()
        if (now - watchAt < 5 * 60_000L) return watchOn
        watchAt = now
        watchOn = try {
            com.google.android.gms.tasks.Tasks.await(
                com.google.android.gms.wearable.Wearable.getNodeClient(this).connectedNodes,
                5, java.util.concurrent.TimeUnit.SECONDS,
            ).isNotEmpty()
        } catch (_: Exception) {
            false
        }
        if (!watchOn) cal = null
        return watchOn
    }

    private fun tasks(session: Session) {
        if (!session.isFloorAdmin() && session.role != "qc") return
        val de = session.lang == "de"
        val list = poller.pollTasks(session)
        CallinWidget.pushTasks(this, list)
        list.forEach { task ->
            val key = "${task.kind}:${task.id}"
            if (Store.seen(this, key)) return@forEach
            Store.markSeen(this, key)
            Notifier.task(this, task, de)
        }
    }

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
        if (session != null && !running.get()) Push.sync(this)
        if (session == null || (session.isFloorAdmin() && !prefs.any())) {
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
        if (session != null && (!session.isFloorAdmin() || prefs.any())) {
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
                if (session == null || (session.isFloorAdmin() && !prefs.any())) break
                try {
                    lock.acquire(20_000L)
                    if (session.isFloorAdmin()) {
                        poller.accountPrefs(session)?.let {
                            prefs = it
                            Store.savePrefs(this, it.toJson())
                        }
                    }
                    if (session.isFloorAdmin() && !prefs.any()) break
                    val view = if (session.isFloorAdmin()) poller.poll(session, prefs) else poller.pollOwn(session)
                    if (view.authFailed) {
                        val de = session.lang == "de"
                        showText(if (de) "Sitzung abgelaufen. App öffnen." else "Oturum kapandı. Uygulamayı açın.")
                    } else {
                        val fresh = view.events.filter { event -> recent.none { it.key == event.key } }
                        remember(view.events)
                        if (view.floor) showChip(session, prefs, view) else showPersonal(session, view)
                        val slow = tick % 3 == 0
                        val work = if (view.floor) poller.pollWork(session) else null
                        val calNow = calAsk.getAndSet(false)
                        if (calNow) {
                            watchOn = true
                            watchAt = System.currentTimeMillis()
                        }
                        if ((slow && watchNear()) || calNow) {
                            poller.calDays(session, 10, 14)?.let { days ->
                                val today = java.time.LocalDate.now(java.time.ZoneId.of("Europe/Berlin"))
                                cal = org.json.JSONObject()
                                    .put("from", today.toString())
                                    .put("back", today.minusDays(14).toString())
                                    .put("at", System.currentTimeMillis())
                                    .put("days", days)
                            }
                        }
                        val liveOn = session.isFloorAdmin() && System.currentTimeMillis() - liveAt < 75_000L
                        if (liveOn && !Board.wantFloor(this)) Board.loadFloor(this, session, poller)
                        if (work != null) Board.saveWork(this, work)
                        CallinWidget.push(this, session, view)
                        if (session.isFloorAdmin() && Board.any(this)) {
                            if (slow && Board.wantCal(this)) Board.loadCal(this, session, poller)
                            if (Board.wantFloor(this)) Board.loadFloor(this, session, poller)
                            Board.paint(this)
                        }
                        WatchSync.push(this, session, prefs, view, recent.toList(), work, cal, if (liveOn) Board.floor(this) else null)
                        fresh.forEach { WatchSync.pushEvent(this, it) }
                        if (tick++ % 3 == 0) tasks(session)
                        if (!isForeground() && (view.floor || !session.isFloorAdmin())) view.events.forEach { Notifier.event(this, it) }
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
        val cells = prefs.slots.mapNotNull { key ->
            if (key == "off" || !MobilePrefs.METRICS.contains(key)) return@mapNotNull null
            ChipCell(num(metricValue(key, view)), metricLabel(key, de), parseColor(prefs.colorHex(key)))
        }
        val face = LiveFace(if (cells.isEmpty()) listOf(ChipCell("–", if (de) "Live" else "Canlı", parseColor("#22c55e"))) else cells, prefs.textSize)
        val nm = getSystemService(NOTIFICATION_SERVICE) as android.app.NotificationManager
        nm.notify(Notifier.LIVE_ID, Notifier.ongoingChip(this, face, de))
    }

    private fun showPersonal(session: Session, view: FloorView) {
        val de = session.lang == "de"
        val next = view.appts.firstOrNull()
        val body = if (next != null) {
            listOf(next.whenText, next.who, next.camp).filter { it.isNotBlank() }.joinToString(" · ")
        } else if (de) "Kein Termin in der Reihe" else "Sırada randevu yok"
        val title = session.name.ifBlank { "callin.one" }
        val nm = getSystemService(NOTIFICATION_SERVICE) as android.app.NotificationManager
        nm.notify(Notifier.LIVE_ID, Notifier.ongoing(this, title, body))
    }

    private fun metricValue(key: String, view: FloorView): Int? {
        return when (key) {
            "ring" -> view.ring
            "talk" -> view.talk
            "calling" -> view.calling
            "ready" -> view.ready
            "wrap" -> view.wrap
            "pause" -> view.pause
            "busy" -> view.busy
            "today" -> view.today
            "hour" -> view.hour
            else -> view.live
        }
    }

    private fun metricLabel(key: String, de: Boolean): String {
        return when (key) {
            "ring" -> if (de) "Klingelt" else "Çalıyor"
            "talk" -> if (de) "Gespräch" else "Görüşme"
            "calling" -> if (de) "Anruf" else "Arama"
            "today" -> if (de) "Heute" else "Bugün"
            "hour" -> if (de) "Stunde" else "Saat"
            "ready" -> if (de) "Bereit" else "Hazır"
            "wrap" -> if (de) "Abschluss" else "Sonuç"
            "pause" -> if (de) "Pause" else "Mola"
            "busy" -> if (de) "Belegt" else "Meşgul"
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
        if (prefs.busy && view.busy != null) lines.add(if (de) "${view.busy} belegt" else "${view.busy} meşgul")
        if (prefs.today && view.today != null) lines.add(if (de) "Heute ${view.today} Termine" else "Bugün ${view.today} randevu")
        if (prefs.hour && view.hour != null) lines.add(if (de) "Diese Stunde ${view.hour}" else "Bu saat ${view.hour} randevu")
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
            if (session.isFloorAdmin() && !Store.prefs(ctx).any()) return
            ContextCompat.startForegroundService(ctx, Intent(ctx, LiveNotifService::class.java).putExtra("user", session.userId))
        }

        fun poke(ctx: Context) {
            start(ctx)
        }

        private val calAsk = java.util.concurrent.atomic.AtomicBoolean(false)

        @Volatile
        private var liveAt = 0L

        /** Saatte Canlı sayfası açık: yalnız bu sürede canlı ekran verisi çekilir. */
        fun wantLive(ctx: Context) {
            val fresh = System.currentTimeMillis() - liveAt > 75_000L
            liveAt = System.currentTimeMillis()
            if (fresh) start(ctx)
        }

        fun refreshCal(ctx: Context) {
            calAsk.set(true)
            start(ctx)
        }

        fun stop(ctx: Context) {
            ctx.stopService(Intent(ctx, LiveNotifService::class.java))
        }
    }
}
