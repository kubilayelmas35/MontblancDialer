package one.callin.dialer

import org.json.JSONArray
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.time.LocalDate
import java.time.ZoneId

data class FloorEvent(
    val key: String,
    val title: String,
    val body: String,
    val sound: Boolean = true,
    val vibrate: Boolean = true,
)

data class DeskAppt(
    val id: String,
    val who: String,
    val whenText: String,
    val camp: String,
    val res: String = "",
    val color: String = "",
    val down: Boolean = false,
)

data class DeskTask(
    val kind: String,
    val id: String,
    val title: String,
    val body: String,
)

data class FloorView(
    val live: Int?,
    val ring: Int?,
    val talk: Int?,
    val calling: Int?,
    val ready: Int?,
    val wrap: Int?,
    val pause: Int?,
    val busy: Int?,
    val today: Int?,
    val hour: Int?,
    val events: List<FloorEvent>,
    val authFailed: Boolean,
    val floor: Boolean = true,
    val appts: List<DeskAppt> = emptyList(),
)

data class WorkCamp(
    val id: String,
    val name: String,
    val left: Int?,
    val agents: Int,
)

data class WorkView(
    val ids: List<String>,
    val auto: Boolean,
    val by: String,
    val camps: List<WorkCamp>,
)

class FloorPoller {
    private val zone = ZoneId.of("Europe/Berlin")
    private var leftAt = 0L
    private val left = HashMap<String, Int>()
    private var primed = false
    private var agentsPrimed = false
    private var ownPrimed = false
    private val ownSeen = HashSet<String>()
    private val slots = HashMap<String, SlotSnap>()
    private val appts = HashMap<String, ApptSnap>()
    private val camps = HashMap<String, String>()
    private val people = HashMap<String, String>()
    private val agents = HashMap<String, String>()
    private val downIds = HashSet<String>()
    private var downKey = ""
    private var downAt = 0L

    fun accountPrefs(session: Session): MobilePrefs? {
        val rows = getArray(session, "users?id=eq.${enc(session.userId)}&select=ui_prefs&limit=1").rows ?: return null
        val ui = rows.optJSONObject(0)?.optJSONObject("ui_prefs") ?: return null
        if (!ui.has("mobile_notif")) return null
        return MobilePrefs.from(ui.optJSONObject("mobile_notif"))
    }

    fun reset() {
        primed = false
        agentsPrimed = false
        ownPrimed = false
        ownSeen.clear()
        agents.clear()
        slots.clear()
        appts.clear()
    }

    fun pollOwn(session: Session): FloorView {
        if (session.firmId.isBlank()) {
            return FloorView(null, null, null, null, null, null, null, null, null, null, emptyList(), false, floor = false)
        }
        val list = upcoming(session, true)
        return FloorView(null, null, null, null, null, null, null, null, countToday(session), countHour(session), ownNews(session, list), false, floor = false, appts = list)
    }

    fun poll(session: Session, prefs: MobilePrefs): FloorView {
        if (session.firmId.isBlank()) {
            return FloorView(null, null, null, null, null, null, null, null, null, null, emptyList(), false)
        }
        val liveRows = getArray(session, "agent_sessions?firm_id=eq.${enc(session.firmId)}&select=agent_id,status,last_seen,updated_at&limit=500")
        if (liveRows.authFailed) return FloorView(null, null, null, null, null, null, null, null, null, null, emptyList(), true)
        loadNames(session)
        val counts = countLive(liveRows.rows)

        val today = countToday(session)
        val hour = countHour(session)
        val events = ArrayList<FloorEvent>()
        events.addAll(decorate(diff(session), prefs))
        events.addAll(agentDiff(liveRows.rows, session, prefs))
        val list = upcoming(session, false)
        return FloorView(counts.live, counts.ring, counts.talk, counts.calling, counts.ready, counts.wrap, counts.pause, counts.busy, today, hour, events.take(8), false, floor = true, appts = list)
    }

    private fun upcoming(session: Session, mine: Boolean): List<DeskAppt> {
        val from = LocalDate.now(zone).toString()
        val who = if (mine) "&agent_id=eq.${enc(session.userId)}" else ""
        val rows = getArray(
            session,
            "appointments?firm_id=eq.${enc(session.firmId)}&termin_tarih=gte.${from}T00:00:00&select=id,nachname,termin_tarih,campaign_id,durum&order=termin_tarih.asc&limit=6$who",
        ).rows ?: return emptyList()
        rememberCamps(session, JSONArray(), rows)
        loadResults(session)
        val ids = (0 until rows.length()).mapNotNull { rows.optJSONObject(it)?.optString("id")?.takeIf { id -> id.isNotBlank() } }
        val key = ids.joinToString(",")
        val now = System.currentTimeMillis()
        if (ids.isNotEmpty() && (key != downKey || now - downAt > 60_000L)) {
            getArray(session, "takvim_slots?appointment_id=in.(${ids.joinToString(",") { enc(it) }})&alta_tasindi=is.true&select=appointment_id").rows?.let { arr ->
                downIds.clear()
                for (i in 0 until arr.length()) arr.optJSONObject(i)?.optString("appointment_id")?.let(downIds::add)
                downKey = key
                downAt = now
            }
        }
        val down = downIds
        val out = ArrayList<DeskAppt>()
        for (i in 0 until rows.length()) {
            val row = rows.optJSONObject(i) ?: continue
            val id = row.optString("id")
            if (id.isBlank()) continue
            val (label, color) = result(session, row.optString("durum"))
            out.add(DeskAppt(id, row.optString("nachname").trim(), isoWhen(row.optString("termin_tarih")), campName(row.optString("campaign_id")), label, color, id in down))
        }
        return out.sortedBy { if (it.down) 1 else 0 }
    }

    private fun ownNews(session: Session, list: List<DeskAppt>): List<FloorEvent> {
        if (!ownPrimed) {
            ownPrimed = true
            ownSeen.clear()
            list.forEach { ownSeen.add(it.id) }
            return emptyList()
        }
        val de = session.lang == "de"
        val out = ArrayList<FloorEvent>()
        list.forEach { appt ->
            if (ownSeen.add(appt.id)) {
                out.add(FloorEvent("book:${appt.id}", if (de) "Termin" else "Randevu", join(appt.who, appt.camp, appt.whenText)))
            }
        }
        return out.take(6)
    }

    private fun decorate(raw: List<FloorEvent>, prefs: MobilePrefs): List<FloorEvent> {
        return raw.mapNotNull { event ->
            val tune = prefs.tune(event.key) ?: return@mapNotNull null
            if (!tune.on) return@mapNotNull null
            val named = event.key.startsWith("book") || event.key.startsWith("clear") || event.key.startsWith("move")
            val body = if (tune.names || !named) event.body else dropName(event.body)
            event.copy(body = body, sound = tune.sound, vibrate = tune.vibrate)
        }
    }

    private fun dropName(body: String): String {
        val parts = body.split(" · ").filter { it.isNotBlank() }
        if (parts.size < 2) return body
        return parts.drop(1).joinToString(" · ")
    }

    private data class LiveCounts(
        val live: Int?,
        val ring: Int?,
        val talk: Int?,
        val calling: Int?,
        val ready: Int?,
        val wrap: Int?,
        val pause: Int?,
        val busy: Int?,
    )

    private fun countLive(rows: JSONArray?): LiveCounts {
        if (rows == null) return LiveCounts(null, null, null, null, null, null, null, null)
        val now = System.currentTimeMillis()
        var live = 0
        var ring = 0
        var talk = 0
        var calling = 0
        var ready = 0
        var wrap = 0
        var pause = 0
        for (i in 0 until rows.length()) {
            val row = rows.optJSONObject(i) ?: continue
            val seen = parseTime(row.optString("last_seen").ifBlank { row.optString("updated_at") })
            if (seen <= 0L || now - seen > 90_000L) continue
            val status = row.optString("status")
            if (status == "offline" || status.isBlank()) continue
            live += 1
            if (status == "calling") ring += 1
            if (status == "on_call") talk += 1
            if (status == "calling" || status == "on_call") calling += 1
            if (status == "ready") ready += 1
            if (status == "wrapping") wrap += 1
            if (status == "break") pause += 1
        }
        val busy = ring + talk + wrap
        return LiveCounts(live, ring, talk, calling, ready, wrap, pause, busy)
    }

    private fun loadNames(session: Session) {
        val rows = getArray(session, "users?firm_id=eq.${enc(session.firmId)}&select=id,name&limit=400").rows ?: return
        for (i in 0 until rows.length()) {
            val row = rows.optJSONObject(i) ?: continue
            val id = row.optString("id")
            val name = row.optString("name").trim()
            if (id.isNotBlank() && name.isNotBlank()) people[id] = name
        }
    }

    private fun agentDiff(rows: JSONArray?, session: Session, prefs: MobilePrefs): List<FloorEvent> {
        if (rows == null) return emptyList()
        val now = System.currentTimeMillis()
        val next = HashMap<String, String>()
        for (i in 0 until rows.length()) {
            val row = rows.optJSONObject(i) ?: continue
            val id = row.optString("agent_id")
            if (id.isBlank()) continue
            val seen = parseTime(row.optString("last_seen").ifBlank { row.optString("updated_at") })
            if (seen <= 0L || now - seen > 90_000L) continue
            val status = row.optString("status")
            if (status == "offline" || status.isBlank()) continue
            next[id] = status
        }
        if (!agentsPrimed) {
            agentsPrimed = true
            agents.clear()
            agents.putAll(next)
            return emptyList()
        }
        val de = session.lang == "de"
        val out = ArrayList<FloorEvent>()
        for ((id, status) in next) {
            val old = agents[id]
            val tuneName = people[id].orEmpty()
            if (old == null) {
                val tune = prefs.tune("online")
                if (tune?.on == true) {
                    out.add(FloorEvent("online:$id", if (de) "Bereit" else "Hazır", person(tuneName, tune.names), tune.sound, tune.vibrate))
                }
            }
            val wasTalk = old == "calling" || old == "on_call"
            val nowTalk = status == "calling" || status == "on_call"
            if (!wasTalk && nowTalk) {
                val tune = prefs.tune("talk")
                if (tune?.on == true) {
                    out.add(FloorEvent("talk:$id:$status", if (de) "Gespräch" else "Görüşme", person(tuneName, tune.names), tune.sound, tune.vibrate))
                }
            }
        }
        for (id in agents.keys) {
            if (next.containsKey(id)) continue
            val tune = prefs.tune("offline")
            if (tune?.on == true) {
                val tuneName = people[id].orEmpty()
                out.add(FloorEvent("offline:$id", if (de) "Offline" else "Düştü", person(tuneName, tune.names), tune.sound, tune.vibrate))
            }
        }
        agents.clear()
        agents.putAll(next)
        return out
    }

    private fun countToday(session: Session): Int? {
        val day = LocalDate.now(zone)
        val start = day.atStartOfDay(zone).toInstant().toString()
        val end = day.plusDays(1).atStartOfDay(zone).toInstant().minusMillis(1).toString()
        val mine = if (session.role == "agent" || session.role == "field_agent") "&agent_id=eq.${enc(session.userId)}" else ""
        val path = "appointments?select=id&firm_id=eq.${enc(session.firmId)}&kayit_tarihi=gte.${enc(start)}&kayit_tarihi=lte.${enc(end)}$mine"
        return getCount(session, path)
    }

    private fun countHour(session: Session): Int? {
        val now = java.time.ZonedDateTime.now(zone).withMinute(0).withSecond(0).withNano(0)
        val start = now.toInstant().toString()
        val end = now.plusHours(1).minusNanos(1_000_000).toInstant().toString()
        val mine = if (session.role == "agent" || session.role == "field_agent") "&agent_id=eq.${enc(session.userId)}" else ""
        val path = "appointments?select=id&firm_id=eq.${enc(session.firmId)}&kayit_tarihi=gte.${enc(start)}&kayit_tarihi=lte.${enc(end)}$mine"
        return getCount(session, path)
    }

    private fun diff(session: Session): List<FloorEvent> {
        val from = LocalDate.now(zone).minusDays(1).toString()
        val to = LocalDate.now(zone).plusDays(14).toString()
        val slotRows = getArray(
            session,
            "takvim_slots?firm_id=eq.${enc(session.firmId)}&gun_kapali=eq.false&tarih=gte.$from&tarih=lte.$to&select=id,durum,kilitli_agent_id,appointment_id,campaign_id,tarih,baslangic_saat&limit=1000",
        ).rows ?: return emptyList()
        val apptRows = getArray(
            session,
            "appointments?firm_id=eq.${enc(session.firmId)}&termin_tarih=gte.${from}T00:00:00&termin_tarih=lte.${to}T23:59:59&select=id,nachname,agent_id,campaign_id,termin_tarih,slot_id&limit=800",
        ).rows ?: return emptyList()
        rememberCamps(session, slotRows, apptRows)

        val nextSlots = HashMap<String, SlotSnap>()
        for (i in 0 until slotRows.length()) {
            val row = slotRows.optJSONObject(i) ?: continue
            val id = row.optString("id")
            if (id.isBlank()) continue
            nextSlots[id] = SlotSnap(
                durum = row.optString("durum"),
                lock = row.optString("kilitli_agent_id"),
                appt = row.optString("appointment_id"),
                camp = row.optString("campaign_id"),
                tarih = row.optString("tarih"),
                saat = row.optString("baslangic_saat"),
            )
        }
        val nextAppts = HashMap<String, ApptSnap>()
        for (i in 0 until apptRows.length()) {
            val row = apptRows.optJSONObject(i) ?: continue
            val id = row.optString("id")
            if (id.isBlank()) continue
            nextAppts[id] = ApptSnap(
                termin = row.optString("termin_tarih"),
                who = row.optString("nachname"),
                agent = row.optString("agent_id"),
                camp = row.optString("campaign_id"),
                slot = row.optString("slot_id"),
            )
        }
        if (!primed) {
            primed = true
            slots.clear(); slots.putAll(nextSlots)
            appts.clear(); appts.putAll(nextAppts)
            return emptyList()
        }
        val de = session.lang == "de"
        val out = ArrayList<FloorEvent>()
        val bookedSlots = HashSet<String>()
        for ((id, now) in nextSlots) {
            val old = slots[id]
            val whenTxt = slotWhen(now.tarih, now.saat)
            val camp = campName(now.camp)
            if (old == null) {
                if (now.durum == "kilitli" || now.durum == "admin-kilitli") {
                    out.add(event("pick:$id", if (de) "Slot gewählt" else "Slot seçildi", join(camp, whenTxt), de))
                } else if (now.durum == "dolu") {
                    bookedSlots.add(id)
                    val ap = nextAppts.values.firstOrNull { it.slot == id }
                    out.add(event("book:$id", if (de) "Termin" else "Randevu", join(ap?.who, camp, whenTxt), de))
                }
                continue
            }
            val locked = old.durum == "kilitli" || old.durum == "admin-kilitli"
            val nowLocked = now.durum == "kilitli" || now.durum == "admin-kilitli"
            if (old.durum == "bos" && nowLocked) {
                out.add(event("pick:$id:${now.durum}", if (de) "Slot gewählt" else "Slot seçildi", join(camp, whenTxt), de))
            } else if (locked && now.durum == "bos") {
                out.add(event("drop:$id:$whenTxt", if (de) "Slot abgebrochen" else "Slot iptal", join(camp, whenTxt), de))
            } else if (old.durum != "dolu" && now.durum == "dolu") {
                bookedSlots.add(id)
                val ap = nextAppts[now.appt] ?: nextAppts.values.firstOrNull { it.slot == id }
                out.add(event("book:$id", if (de) "Termin" else "Randevu", join(ap?.who, campName(ap?.camp ?: now.camp), isoWhen(ap?.termin) ?: whenTxt), de))
            } else if (old.durum == "dolu" && now.durum == "bos") {
                val ap = appts[old.appt]
                out.add(event("clear:$id", if (de) "Termin gelöscht" else "Randevu silindi", join(ap?.who, campName(ap?.camp ?: now.camp), whenTxt), de))
            }
        }
        for ((id, now) in nextAppts) {
            val old = appts[id] ?: continue
            if (old.termin.isNotBlank() && now.termin.isNotBlank() && old.termin != now.termin) {
                out.add(
                    event(
                        "move:$id:${now.termin}",
                        if (de) "Uhrzeit geändert" else "Saat değişti",
                        join(now.who, campName(now.camp), isoWhen(old.termin), "→", isoWhen(now.termin)),
                        de,
                    ),
                )
            }
        }
        for ((id, now) in nextAppts) {
            if (appts.containsKey(id) || now.slot in bookedSlots) continue
            out.add(event("book-appt:$id", if (session.lang == "de") "Termin" else "Randevu", join(now.who, campName(now.camp), isoWhen(now.termin)), session.lang == "de"))
        }
        slots.clear(); slots.putAll(nextSlots)
        appts.clear(); appts.putAll(nextAppts)
        return out.take(6)
    }

    private fun rememberCamps(session: Session, slots: JSONArray, appts: JSONArray) {
        val missing = HashSet<String>()
        fun take(id: String) {
            if (id.isNotBlank() && id != "null" && !camps.containsKey(id)) missing.add(id)
        }
        for (i in 0 until slots.length()) take(slots.optJSONObject(i)?.optString("campaign_id").orEmpty())
        for (i in 0 until appts.length()) take(appts.optJSONObject(i)?.optString("campaign_id").orEmpty())
        if (missing.isEmpty()) return
        val list = missing.take(40).joinToString(",") { enc(it) }
        val rows = getArray(session, "campaigns?id=in.($list)&select=id,name&limit=40").rows ?: return
        for (i in 0 until rows.length()) {
            val row = rows.optJSONObject(i) ?: continue
            val id = row.optString("id")
            val name = row.optString("name").trim()
            if (id.isNotBlank() && name.isNotBlank()) camps[id] = name
        }
        missing.forEach { if (!camps.containsKey(it)) camps[it] = "" }
    }

    private fun campName(id: String?): String {
        if (id.isNullOrBlank()) return ""
        return camps[id].orEmpty()
    }

    private fun person(name: String, show: Boolean): String {
        return if (show && name.isNotBlank()) name else "callin.one"
    }

    private fun event(key: String, title: String, body: String, de: Boolean): FloorEvent {
        return FloorEvent(key, title, body.ifBlank { "callin.one" })
    }

    fun pollTasks(session: Session): List<DeskTask> {
        if (session.firmId.isBlank()) return emptyList()
        val de = session.lang == "de"
        val out = ArrayList<DeskTask>()
        if (session.isFloorAdmin()) {
            val rows = getArray(
                session,
                "leave_requests?firm_id=eq.${enc(session.firmId)}&status=eq.pending&select=id,user_id,date_from,date_to,kind&order=created_at.desc&limit=5",
            ).rows
            if (rows != null) {
                if (people.isEmpty()) loadNames(session)
                for (i in 0 until rows.length()) {
                    val row = rows.optJSONObject(i) ?: continue
                    val id = row.optString("id")
                    if (id.isBlank()) continue
                    val who = people[row.optString("user_id")].orEmpty()
                    val span = listOf(row.optString("date_from"), row.optString("date_to")).filter { it.isNotBlank() }.distinct().joinToString(" → ")
                    out.add(DeskTask("leave", id, if (de) "Urlaubsantrag" else "İzin talebi", join(who, span)))
                }
            }
        }
        if (session.role == "super_admin") {
            val since = java.time.Instant.now().minusSeconds(15 * 60).toString()
            val rows = getArray(
                session,
                "ops_stalls?kind=in.(dial_idle,db_slow,pool_fail,pool_db,line_down)&created_at=gt.${enc(since)}&select=id,kind,detail,ms,created_at&order=created_at.desc&limit=5",
            ).rows
            if (rows != null) {
                for (i in 0 until rows.length()) {
                    val row = rows.optJSONObject(i) ?: continue
                    val id = row.optString("id")
                    if (id.isBlank()) continue
                    out.add(DeskTask("ops", id, opsTitle(row.optString("kind"), de), join(row.optString("detail"), isoWhen(row.optString("created_at")))))
                }
            }
        }
        if (session.isFloorAdmin() || session.role == "qc") {
            val rows = getArray(
                session,
                "appointments?firm_id=eq.${enc(session.firmId)}&durum=eq.qc_bekleniyor&select=id,nachname,termin_tarih&order=termin_tarih.asc&limit=5",
            ).rows
            if (rows != null) {
                for (i in 0 until rows.length()) {
                    val row = rows.optJSONObject(i) ?: continue
                    val id = row.optString("id")
                    if (id.isBlank()) continue
                    out.add(DeskTask("qc", id, if (de) "Qualitätskontrolle wartet" else "Kalite kontrol bekliyor", join(row.optString("nachname"), isoWhen(row.optString("termin_tarih")))))
                }
            }
        }
        return out
    }

    private fun opsTitle(kind: String, de: Boolean): String {
        return when (kind) {
            "dial_idle" -> if (de) "Bereit, aber kein Anruf" else "Hazır var, arama yok"
            "db_slow", "pool_db" -> if (de) "Datenbank ausgelastet" else "Veritabanı yoğun"
            "pool_fail" -> if (de) "Pool abgebrochen" else "Havuz düştü"
            "line_down" -> if (de) "Leitung weg" else "Hat koptu"
            else -> if (de) "Systemhinweis" else "Sistem uyarısı"
        }
    }

    fun reviewLeave(session: Session, id: String, ok: Boolean): Boolean {
        val body = org.json.JSONObject()
            .put("status", if (ok) "approved" else "rejected")
            .put("reviewed_by", session.userId)
            .put("reviewed_at", java.time.Instant.now().toString())
            .toString()
        val conn = (URL("$SB_URL/rest/v1/leave_requests?id=eq.${enc(id)}&status=eq.pending").openConnection() as HttpURLConnection)
        return try {
            conn.requestMethod = "PATCH"
            conn.doOutput = true
            conn.connectTimeout = 12000
            conn.readTimeout = 15000
            auth(conn, session)
            conn.setRequestProperty("Content-Type", "application/json")
            conn.setRequestProperty("Prefer", "return=minimal")
            conn.outputStream.use { it.write(body.toByteArray(StandardCharsets.UTF_8)) }
            conn.responseCode in 200..299
        } catch (_: Exception) {
            false
        } finally {
            conn.disconnect()
        }
    }

    // Web "Çalışılacak kampanyalar" paneliyle aynı veri: açık kampanyalar, kalan veri, içindeki canlı kişi, firmanın seçimi.
    fun pollWork(session: Session): WorkView? {
        if (session.firmId.isBlank() || !session.isFloorAdmin()) return null
        val fid = enc(session.firmId)
        val firm = getArray(session, "firms?id=eq.$fid&select=settings:settings_public&limit=1").rows ?: return null
        val dir = firm.optJSONObject(0)?.optJSONObject("settings")?.optJSONObject("work_directive")
        val ids = ArrayList<String>()
        dir?.optJSONArray("ids")?.let { arr -> for (i in 0 until arr.length()) arr.optString(i).takeIf { it.isNotBlank() }?.let(ids::add) }
        val rows = getArray(session, "campaigns?firm_id=eq.$fid&status=eq.active&select=id,name&order=name.asc&limit=60").rows ?: return null
        val now = System.currentTimeMillis()
        if (now - leftAt > 60_000L) {
            postJson(session, "rpc/mb_camp_counts", org.json.JSONObject().put("p_firm", session.firmId))?.let { raw ->
                val pack = when (raw) {
                    is org.json.JSONObject -> raw
                    is JSONArray -> raw.optJSONObject(0)
                    else -> null
                }
                val camps = pack?.optJSONArray("camps")
                if (camps != null) {
                    left.clear()
                    for (i in 0 until camps.length()) {
                        val row = camps.optJSONObject(i) ?: continue
                        val id = row.optString("id")
                        if (id.isNotBlank()) left[id] = row.optInt("left")
                    }
                    leftAt = now
                }
            }
        }
        val seats = HashMap<String, Int>()
        getArray(session, "agent_sessions?firm_id=eq.$fid&select=campaign_id,status,last_seen,updated_at&limit=500").rows?.let { live ->
            for (i in 0 until live.length()) {
                val row = live.optJSONObject(i) ?: continue
                val camp = row.optString("campaign_id")
                val status = row.optString("status")
                val seen = parseTime(row.optString("last_seen").ifBlank { row.optString("updated_at") })
                if (camp.isBlank() || camp == "null" || status == "offline" || status.isBlank() || now - seen > 90_000L) continue
                seats[camp] = (seats[camp] ?: 0) + 1
            }
        }
        val out = ArrayList<WorkCamp>()
        for (i in 0 until rows.length()) {
            val row = rows.optJSONObject(i) ?: continue
            val id = row.optString("id")
            if (id.isBlank()) continue
            val name = row.optString("name").trim().ifBlank { id.take(8) }
            camps[id] = name
            out.add(WorkCamp(id, name, left[id], seats[id] ?: 0))
        }
        return WorkView(ids, dir?.optBoolean("auto") == true, dir?.optString("by").orEmpty(), out)
    }

    fun sendWork(session: Session, ids: List<String>, auto: Boolean): Boolean {
        if (session.firmId.isBlank() || !session.isFloorAdmin()) return false
        val fid = enc(session.firmId)
        val res = request(session, "firms?id=eq.$fid&select=settings:settings_public&limit=1", count = false)
        if (res.code !in 200..299) return false
        val settings = try {
            JSONArray(res.body).optJSONObject(0)?.optJSONObject("settings") ?: org.json.JSONObject()
        } catch (_: Exception) {
            return false
        }
        val list = JSONArray()
        ids.forEach { list.put(it) }
        settings.put(
            "work_directive",
            org.json.JSONObject()
                .put("ids", list)
                .put("at", java.time.Instant.now().toString())
                .put("by", session.name)
                .put("auto", auto),
        )
        val body = org.json.JSONObject().put("settings", settings).toString()
        val conn = (URL("$SB_URL/rest/v1/firms?id=eq.$fid").openConnection() as HttpURLConnection)
        return try {
            conn.requestMethod = "PATCH"
            conn.doOutput = true
            conn.connectTimeout = 12000
            conn.readTimeout = 15000
            auth(conn, session)
            conn.setRequestProperty("Content-Type", "application/json")
            conn.setRequestProperty("Prefer", "return=minimal")
            conn.outputStream.use { it.write(body.toByteArray(StandardCharsets.UTF_8)) }
            conn.responseCode in 200..299
        } catch (_: Exception) {
            false
        } finally {
            conn.disconnect()
        }
    }

    // Canlı ekran widget'ı: web Özet "Canlı temsilci durumu" paneliyle aynı sayaçlar + canlı temsilci listesi.
    fun pollBoard(session: Session): org.json.JSONObject? {
        if (session.firmId.isBlank() || !session.isFloorAdmin()) return null
        val fid = enc(session.firmId)
        val campRows = getArray(session, "campaigns?firm_id=eq.$fid&status=eq.active&select=id,name,dial_speed&order=name.asc&limit=40").rows ?: return null
        val speed = HashMap<String, Int>()
        val ids = ArrayList<String>()
        for (i in 0 until campRows.length()) {
            val row = campRows.optJSONObject(i) ?: continue
            val id = row.optString("id")
            if (id.isBlank()) continue
            ids.add(id)
            camps[id] = row.optString("name").trim()
            speed[id] = row.optInt("dial_speed", 1).coerceAtLeast(1)
        }
        val fallback = speed.values.maxOrNull() ?: 1
        val seats = getArray(
            session,
            "agent_sessions?firm_id=eq.$fid&select=agent_id,agent_name,status,break_code,campaign_id,call_started_at,call_start,break_start,login_at,last_seen,updated_at&limit=300",
        ).rows ?: return null
        if (people.isEmpty()) loadNames(session)
        val now = System.currentTimeMillis()
        var onCall = 0
        var ready = 0
        var target = 0
        val agentsOut = ArrayList<org.json.JSONObject>()
        for (i in 0 until seats.length()) {
            val row = seats.optJSONObject(i) ?: continue
            val status = row.optString("status")
            val seen = parseTime(row.optString("last_seen").ifBlank { row.optString("updated_at") })
            if (status.isBlank() || status == "offline" || seen <= 0L || now - seen > 90_000L) continue
            val camp = row.optString("campaign_id").takeIf { it.isNotBlank() && it != "null" }.orEmpty()
            if (status == "on_call") onCall++
            if (status == "ready") ready++
            if (status == "ready" || status == "calling") target += speed[camp] ?: fallback
            val since = when (status) {
                "on_call", "calling" -> row.optString("call_started_at").ifBlank { row.optString("call_start") }
                "break" -> row.optString("break_start")
                else -> ""
            }.ifBlank { row.optString("updated_at").ifBlank { row.optString("login_at") } }
            agentsOut.add(
                org.json.JSONObject()
                    .put("name", row.optString("agent_name").trim().ifBlank { people[row.optString("agent_id")].orEmpty() })
                    .put("status", status)
                    .put("brk", row.optString("break_code").takeIf { it != "null" }.orEmpty())
                    .put("camp", campName(camp))
                    .put("since", parseTime(since)),
            )
        }
        val order = listOf("on_call", "calling", "wrapping", "ready", "break")
        agentsOut.sortWith(compareBy({ order.indexOf(it.optString("status")).let { n -> if (n < 0) 9 else n } }, { it.optString("name") }))
        val ringing = if (ids.isEmpty()) 0 else {
            val since = java.time.Instant.now().minusSeconds(45).toString()
            getArray(
                session,
                "contacts?select=id&status=eq.calling&campaign_id=in.(${ids.joinToString(",") { enc(it) }})&last_called_at=gte.${enc(since)}&limit=40",
            ).rows?.length()
        }
        if (now - leftAt > 60_000L) {
            postJson(session, "rpc/mb_camp_counts", org.json.JSONObject().put("p_firm", session.firmId))?.let { raw ->
                val pack = when (raw) {
                    is org.json.JSONObject -> raw
                    is JSONArray -> raw.optJSONObject(0)
                    else -> null
                }
                pack?.optJSONArray("camps")?.let { arr ->
                    left.clear()
                    for (i in 0 until arr.length()) arr.optJSONObject(i)?.let { r -> r.optString("id").takeIf { it.isNotBlank() }?.let { left[it] = r.optInt("left") } }
                    leftAt = now
                }
            }
        }
        val pool = if (left.isEmpty() && leftAt == 0L) null else ids.sumOf { left[it] ?: 0 }
        val day = LocalDate.now(zone)
        val start = day.atStartOfDay(zone).toInstant().toString()
        val end = day.plusDays(1).atStartOfDay(zone).toInstant().minusMillis(1).toString()
        val abandon = getCount(session, "call_logs?select=id&outcome=eq.stuck&firm_id=eq.$fid&started_at=gte.${enc(start)}&started_at=lte.${enc(end)}")
        val agentsArr = JSONArray()
        agentsOut.take(60).forEach { agentsArr.put(it) }
        return org.json.JSONObject()
            .put("open", ids.size)
            .put("ring", ringing ?: org.json.JSONObject.NULL)
            .put("target", target)
            .put("oncall", onCall)
            .put("ready", ready)
            .put("pool", pool ?: org.json.JSONObject.NULL)
            .put("abandon", abandon ?: org.json.JSONObject.NULL)
            .put("agents", agentsArr)
    }

    private class Result(val label: String, val labelDe: String, val color: String)

    private val results = HashMap<String, Result>()
    private var resultsAt = 0L

    // Web takvimiyle aynı: firmanın randevu sonuçları (ayarlar), yoksa varsayılan liste, o da yoksa sabit kural.
    private fun loadResults(session: Session) {
        val now = System.currentTimeMillis()
        if (now - resultsAt < 10 * 60_000L && results.isNotEmpty()) return
        val firm = getArray(session, "firms?id=eq.${enc(session.firmId)}&select=settings:settings_public&limit=1").rows ?: return
        val raw = firm.optJSONObject(0)?.optJSONObject("settings")?.optJSONArray("appointment_results")
        results.clear()
        if (raw != null && raw.length() > 0) {
            for (i in 0 until raw.length()) {
                val r = raw.optJSONObject(i) ?: continue
                val key = resultKey(r.optString("key"))
                if (key.isBlank()) continue
                val label = r.optString("label").trim().ifBlank { r.optString("key") }
                val color = r.optString("color").trim().takeIf { it.matches(HEX) } ?: "#64748b"
                results[key] = Result(label, r.optString("label_de").trim().ifBlank { label }, color)
            }
        }
        if (results.isEmpty()) DEFAULT_RESULTS.forEach { (key, r) -> results[key] = r }
        resultsAt = now
    }

    /** Sonuç etiketi + rengi; durum boşsa "". */
    private fun result(session: Session, durum: String?): Pair<String, String> {
        val raw = durum.orEmpty().trim()
        if (raw.isBlank() || raw == "null") return "" to "#2563eb"
        val key = resultKey(raw)
        results[key]?.let { return (if (session.lang == "de") it.labelDe else it.label) to it.color }
        val color = when {
            key == "basarili" -> "#16a34a"
            key.contains("basarisiz") || key.contains("iptal") -> "#b91c1c"
            key == "beklemede" -> "#f97316"
            key == "ulasilamadi" -> "#ca8a04"
            else -> "#2563eb"
        }
        return raw.replace('_', ' ') to color
    }

    private fun resultKey(v: String): String =
        v.lowercase(java.util.Locale.ROOT)
            .replace('ğ', 'g').replace('ü', 'u').replace('ş', 's').replace('ı', 'i').replace('ö', 'o').replace('ç', 'c')
            .replace(Regex("[^a-z0-9_]+"), "_").trim('_')

    private fun flag(v: Any?): Boolean = v == true || v == "true" || v == "t"

    // Takvim widget'ı: bir günün slotları (kampanya boşsa tüm kampanyaların dolu slotları), web takvimiyle aynı durumlar.
    fun dayBoard(session: Session, camp: String, day: String): JSONArray? {
        if (session.firmId.isBlank()) return null
        val cols = "select=id,durum,baslangic_saat,appointment_id,kilitli_agent_id,campaign_id,alta_tasindi&order=baslangic_saat.asc,id.asc&limit=200"
        val path = if (camp.isBlank()) {
            "takvim_slots?firm_id=eq.${enc(session.firmId)}&tarih=eq.$day&gun_kapali=eq.false&appointment_id=not.is.null&$cols"
        } else {
            "takvim_slots?campaign_id=eq.${enc(camp)}&tarih=eq.$day&gun_kapali=eq.false&$cols"
        }
        val slotRows = getArray(session, path).rows ?: return null
        val ids = ArrayList<String>()
        for (i in 0 until slotRows.length()) {
            slotRows.optJSONObject(i)?.optString("appointment_id")?.takeIf { it.isNotBlank() && it != "null" }?.let(ids::add)
        }
        val found = HashMap<String, org.json.JSONObject>()
        ids.chunked(80).forEach { part ->
            val rows = getArray(session, "appointments?id=in.(${part.joinToString(",") { enc(it) }})&select=id,nachname,agent_id,campaign_id,durum").rows ?: return@forEach
            for (i in 0 until rows.length()) rows.optJSONObject(i)?.let { found[it.optString("id")] = it }
        }
        if (people.isEmpty()) loadNames(session)
        rememberCamps(session, slotRows, JSONArray())
        loadResults(session)
        val top = ArrayList<org.json.JSONObject>()
        val down = ArrayList<org.json.JSONObject>()
        for (i in 0 until slotRows.length()) {
            val row = slotRows.optJSONObject(i) ?: continue
            val appt = found[row.optString("appointment_id")]
            val durum = row.optString("durum")
            val kind = when {
                appt != null || (durum == "dolu" && row.optString("appointment_id").let { it.isNotBlank() && it != "null" }) -> "dolu"
                durum == "kilitli" || durum == "admin-kilitli" -> "kilit"
                durum == "bos" -> "bos"
                else -> "dolu"
            }
            val agent = people[appt?.optString("agent_id") ?: row.optString("kilitli_agent_id")].orEmpty()
            val (label, color) = if (kind == "dolu") result(session, appt?.optString("durum")) else "" to ""
            val item = org.json.JSONObject()
                .put("t", row.optString("baslangic_saat").take(5))
                .put("k", kind)
                .put("who", appt?.optString("nachname")?.trim().orEmpty())
                .put("agent", agent)
                .put("camp", if (camp.isBlank()) campName(row.optString("campaign_id")) else "")
                .put("res", label)
                .put("col", color)
            if (flag(row.opt("alta_tasindi"))) down.add(item.put("down", true)) else top.add(item)
        }
        val out = JSONArray()
        top.forEach { out.put(it) }
        if (down.isNotEmpty()) {
            out.put(org.json.JSONObject().put("k", "head").put("n", down.size))
            down.forEach { out.put(it) }
        }
        return out
    }

    // Saat takvimi: bugünden itibaren günlere göre randevular (temsilcide yalnız kendi randevuları).
    // Saat, slottan okunur: termin_tarih her kayıtta yerel saat değil.
    fun calDays(session: Session, days: Int, back: Int = 0): JSONArray? {
        if (session.firmId.isBlank()) return null
        val from = LocalDate.now(zone).minusDays(back.toLong())
        val to = LocalDate.now(zone).plusDays(days.toLong())
        val slotRows = getArray(
            session,
            "takvim_slots?firm_id=eq.${enc(session.firmId)}&tarih=gte.$from&tarih=lt.$to&gun_kapali=eq.false&appointment_id=not.is.null" +
                "&select=tarih,baslangic_saat,appointment_id,campaign_id,alta_tasindi&order=tarih.asc,baslangic_saat.asc&limit=1500",
        ).rows ?: return null
        val ids = ArrayList<String>()
        for (i in 0 until slotRows.length()) {
            slotRows.optJSONObject(i)?.optString("appointment_id")?.takeIf { it.isNotBlank() && it != "null" }?.let(ids::add)
        }
        val found = HashMap<String, org.json.JSONObject>()
        ids.chunked(80).forEach { part ->
            val rows = getArray(session, "appointments?id=in.(${part.joinToString(",") { enc(it) }})&select=id,nachname,agent_id,durum").rows ?: return@forEach
            for (i in 0 until rows.length()) rows.optJSONObject(i)?.let { found[it.optString("id")] = it }
        }
        val mine = session.role == "agent" || session.role == "field_agent"
        if (!mine && people.isEmpty()) loadNames(session)
        rememberCamps(session, slotRows, JSONArray())
        loadResults(session)
        val byDay = LinkedHashMap<String, ArrayList<org.json.JSONObject>>()
        for (i in 0 until slotRows.length()) {
            val row = slotRows.optJSONObject(i) ?: continue
            val appt = found[row.optString("appointment_id")] ?: continue
            if (mine && appt.optString("agent_id") != session.userId) continue
            val list = byDay.getOrPut(row.optString("tarih")) { ArrayList() }
            if (list.size >= 40) continue
            val (label, color) = result(session, appt.optString("durum"))
            val item = org.json.JSONObject()
                .put("t", row.optString("baslangic_saat").take(5))
                .put("w", appt.optString("nachname").trim())
                .put("c", campName(row.optString("campaign_id")))
                .put("a", if (mine) "" else people[appt.optString("agent_id")].orEmpty())
                .put("r", label)
                .put("k", color)
            if (flag(row.opt("alta_tasindi"))) item.put("x", true)
            list.add(item)
        }
        val out = JSONArray()
        byDay.forEach { (day, list) ->
            val sorted = JSONArray()
            list.sortedBy { if (it.optBoolean("x")) 1 else 0 }.forEach { sorted.put(it) }
            out.put(org.json.JSONObject().put("d", day).put("rows", sorted))
        }
        return out
    }

    private fun postJson(session: Session, path: String, args: org.json.JSONObject): Any? {
        val conn = (URL("$SB_URL/rest/v1/$path").openConnection() as HttpURLConnection)
        return try {
            conn.requestMethod = "POST"
            conn.doOutput = true
            conn.connectTimeout = 12000
            conn.readTimeout = 15000
            auth(conn, session)
            conn.setRequestProperty("Content-Type", "application/json")
            conn.outputStream.use { it.write(args.toString().toByteArray(StandardCharsets.UTF_8)) }
            if (conn.responseCode !in 200..299) return null
            val text = conn.inputStream.use { BufferedReader(InputStreamReader(it, StandardCharsets.UTF_8)).readText() }.trim()
            when {
                text.startsWith("{") -> org.json.JSONObject(text)
                text.startsWith("[") -> JSONArray(text)
                else -> null
            }
        } catch (_: Exception) {
            null
        } finally {
            conn.disconnect()
        }
    }

    fun rpc(session: Session, name: String, args: org.json.JSONObject): Boolean {
        val conn = (URL("$SB_URL/rest/v1/rpc/$name").openConnection() as HttpURLConnection)
        return try {
            conn.requestMethod = "POST"
            conn.doOutput = true
            conn.connectTimeout = 12000
            conn.readTimeout = 15000
            auth(conn, session)
            conn.setRequestProperty("Content-Type", "application/json")
            conn.outputStream.use { it.write(args.toString().toByteArray(StandardCharsets.UTF_8)) }
            conn.responseCode in 200..299
        } catch (_: Exception) {
            false
        } finally {
            conn.disconnect()
        }
    }

    private fun auth(conn: HttpURLConnection, session: Session) {
        conn.setRequestProperty("apikey", SB_KEY)
        conn.setRequestProperty("Authorization", "Bearer $SB_KEY")
        conn.setRequestProperty("Accept", "application/json")
        conn.setRequestProperty("x-mb-session", session.token)
        conn.setRequestProperty("x-mb-user-id", session.userId)
        if (session.firmId.isNotBlank()) conn.setRequestProperty("x-mb-firm-id", session.firmId)
        if (session.role.isNotBlank()) conn.setRequestProperty("x-mb-role", session.role)
    }

    private data class Bag(val rows: JSONArray?, val authFailed: Boolean)

    private fun getArray(session: Session, path: String): Bag {
        val res = request(session, path, count = false)
        if (res.code == 401 || res.code == 403) return Bag(null, true)
        if (res.code !in 200..299) return Bag(null, false)
        val text = res.body.trim()
        if (!text.startsWith("[")) return Bag(null, false)
        return try {
            Bag(JSONArray(text), false)
        } catch (_: Exception) {
            Bag(null, false)
        }
    }

    private fun getCount(session: Session, path: String): Int? {
        val res = request(session, path, count = true)
        if (res.code == 401 || res.code == 403 || res.code !in 200..299 && res.code != 416) return null
        val range = res.contentRange
        val slash = range.lastIndexOf('/')
        if (slash < 0) return null
        return range.substring(slash + 1).toIntOrNull()
    }

    private data class HttpRes(val code: Int, val body: String, val contentRange: String)

    private fun request(session: Session, path: String, count: Boolean): HttpRes {
        val conn = (URL("$SB_URL/rest/v1/$path").openConnection() as HttpURLConnection)
        return try {
            conn.requestMethod = "GET"
            conn.connectTimeout = 12000
            conn.readTimeout = 15000
            conn.setRequestProperty("apikey", SB_KEY)
            conn.setRequestProperty("Authorization", "Bearer $SB_KEY")
            conn.setRequestProperty("Accept", "application/json")
            conn.setRequestProperty("x-mb-session", session.token)
            conn.setRequestProperty("x-mb-user-id", session.userId)
            if (session.firmId.isNotBlank()) conn.setRequestProperty("x-mb-firm-id", session.firmId)
            if (session.role.isNotBlank()) conn.setRequestProperty("x-mb-role", session.role)
            if (count) {
                conn.setRequestProperty("Prefer", "count=exact")
                conn.setRequestProperty("Range-Unit", "items")
                conn.setRequestProperty("Range", "0-0")
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.use { BufferedReader(InputStreamReader(it, StandardCharsets.UTF_8)).readText() }.orEmpty()
            HttpRes(code, body, conn.getHeaderField("Content-Range").orEmpty())
        } catch (_: Exception) {
            HttpRes(0, "", "")
        } finally {
            conn.disconnect()
        }
    }

    private fun enc(value: String) = URLEncoder.encode(value, "UTF-8")

    private fun parseTime(raw: String): Long {
        if (raw.isBlank()) return 0L
        return try {
            java.time.OffsetDateTime.parse(raw).toInstant().toEpochMilli()
        } catch (_: Exception) {
            try {
                java.time.LocalDateTime.parse(raw).atZone(zone).toInstant().toEpochMilli()
            } catch (_: Exception) {
                0L
            }
        }
    }

    private fun slotWhen(tarih: String, saat: String): String {
        val p = tarih.split("-")
        val hm = saat.take(5)
        if (p.size < 3) return listOf(tarih, hm).filter { it.isNotBlank() }.joinToString(" ")
        return "${p[2]}.${p[1]} $hm".trim()
    }

    private fun isoWhen(raw: String?): String {
        val value = raw.orEmpty()
        if (value.length < 16) return value
        return slotWhen(value.substring(0, 10), value.substring(11, 16))
    }

    private fun join(vararg parts: String?): String {
        return parts.map { it?.trim().orEmpty() }.filter { it.isNotBlank() && it != "null" }.joinToString(" · ")
    }

    private data class SlotSnap(
        val durum: String,
        val lock: String,
        val appt: String,
        val camp: String,
        val tarih: String,
        val saat: String,
    )

    private data class ApptSnap(
        val termin: String,
        val who: String,
        val agent: String,
        val camp: String,
        val slot: String,
    )

    companion object {
        private val HEX = Regex("#[0-9a-fA-F]{6}")
        private val DEFAULT_RESULTS = listOf(
            "qc_bekleniyor" to Result("Kalite kontrol bekliyor", "QC ausstehend", "#2563eb"),
            "basarili" to Result("Başarılı", "Erfolgreich", "#16a34a"),
            "basarisiz" to Result("Başarısız", "Nicht erfolgreich", "#dc2626"),
            "beklemede" to Result("Beklemede", "Wartend", "#f59e0b"),
            "ulasilamadi" to Result("Ulaşılamadı", "Nicht erreicht", "#64748b"),
            "iptal" to Result("İptal", "Storniert", "#b91c1c"),
        )
        const val SB_URL = "https://gsvvhzyhdhkbozjnlyrn.supabase.co"
        const val SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdzdnZoenloZGhrYm96am5seXJuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU3NjYwMTIsImV4cCI6MjA5MTM0MjAxMn0.PzpCpIO_aIg6JxiwRd7PuqGW9tn3qCKfyT31RpSF1go"
    }
}
