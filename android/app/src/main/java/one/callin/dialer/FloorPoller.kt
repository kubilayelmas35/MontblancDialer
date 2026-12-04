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

data class FloorEvent(val key: String, val title: String, val body: String)

data class FloorView(
    val live: Int?,
    val calling: Int?,
    val today: Int?,
    val events: List<FloorEvent>,
    val authFailed: Boolean,
)

class FloorPoller {
    private val zone = ZoneId.of("Europe/Berlin")
    private var primed = false
    private val slots = HashMap<String, SlotSnap>()
    private val appts = HashMap<String, ApptSnap>()
    private val camps = HashMap<String, String>()

    fun accountPrefs(session: Session): MobilePrefs? {
        val rows = getArray(session, "users?id=eq.${enc(session.userId)}&select=ui_prefs&limit=1").rows ?: return null
        val ui = rows.optJSONObject(0)?.optJSONObject("ui_prefs") ?: return null
        if (!ui.has("mobile_notif")) return null
        return MobilePrefs.from(ui.optJSONObject("mobile_notif"))
    }

    fun reset() {
        primed = false
        slots.clear()
        appts.clear()
    }

    fun poll(session: Session, prefs: MobilePrefs): FloorView {
        if (session.firmId.isBlank()) {
            return FloorView(null, null, null, emptyList(), false)
        }
        val liveRows = getArray(session, "agent_sessions?firm_id=eq.${enc(session.firmId)}&select=agent_id,status,last_seen,updated_at&limit=500")
        if (liveRows.authFailed) return FloorView(null, null, null, emptyList(), true)
        val counts = countLive(liveRows.rows)

        val today = countToday(session)
        val events = diff(session).filter { allows(it.key, prefs) }
        return FloorView(counts.first, counts.second, today, events, false)
    }

    private fun allows(key: String, prefs: MobilePrefs): Boolean {
        return when {
            key.startsWith("pick") -> prefs.pick
            key.startsWith("book") -> prefs.book
            key.startsWith("drop") -> prefs.drop
            key.startsWith("clear") -> prefs.clear
            key.startsWith("move") -> prefs.move
            else -> false
        }
    }

    private fun countLive(rows: JSONArray?): Pair<Int?, Int?> {
        if (rows == null) return null to null
        val now = System.currentTimeMillis()
        var live = 0
        var calling = 0
        for (i in 0 until rows.length()) {
            val row = rows.optJSONObject(i) ?: continue
            val seen = parseTime(row.optString("last_seen").ifBlank { row.optString("updated_at") })
            if (seen <= 0L || now - seen > 90_000L) continue
            val status = row.optString("status")
            if (status == "offline" || status.isBlank()) continue
            live += 1
            if (status == "calling" || status == "on_call") calling += 1
        }
        return live to calling
    }

    private fun countToday(session: Session): Int? {
        val day = LocalDate.now(zone)
        val start = day.atStartOfDay(zone).toInstant().toString()
        val end = day.plusDays(1).atStartOfDay(zone).toInstant().minusMillis(1).toString()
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

    private fun event(key: String, title: String, body: String, de: Boolean): FloorEvent {
        return FloorEvent(key, title, body.ifBlank { if (de) "callin.one" else "callin.one" })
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
        const val SB_URL = "https://gsvvhzyhdhkbozjnlyrn.supabase.co"
        const val SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdzdnZoenloZGhrYm96am5seXJuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU3NjYwMTIsImV4cCI6MjA5MTM0MjAxMn0.PzpCpIO_aIg6JxiwRd7PuqGW9tn3qCKfyT31RpSF1go"
    }
}
