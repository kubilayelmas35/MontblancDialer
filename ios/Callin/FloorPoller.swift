import BackgroundTasks
import Foundation
import UIKit

final class Poller {
    static let shared = Poller()

    private let zone = TimeZone(identifier: "Europe/Berlin") ?? .current
    private let url = "https://gsvvhzyhdhkbozjnlyrn.supabase.co"
    private let key = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdzdnZoenloZGhrYm96am5seXJuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU3NjYwMTIsImV4cCI6MjA5MTM0MjAxMn0.PzpCpIO_aIg6JxiwRd7PuqGW9tn3qCKfyT31RpSF1go"
    private var timer: Timer?
    private var primed = false
    private var slots: [String: [String: String]] = [:]
    private var appts: [String: [String: String]] = [:]
    private var camps: [String: String] = [:]
    private let queue = DispatchQueue(label: "one.callin.dialer.poll")

    func start() {
        DispatchQueue.main.async {
            self.timer?.invalidate()
            let timer = Timer.scheduledTimer(withTimeInterval: 20, repeats: true) { [weak self] _ in
                self?.tick()
            }
            self.timer = timer
            self.tick()
        }
    }

    func stop() {
        DispatchQueue.main.async { self.timer?.invalidate() }
        primed = false
        slots.removeAll()
        appts.removeAll()
    }

    func poke() { tick() }

    static func identity(_ session: Session) -> [String: Any] {
        ["name": session.name, "role": session.role, "lang": session.lang]
    }

    func scheduleRefresh() {
        let request = BGAppRefreshTaskRequest(identifier: "one.callin.dialer.refresh")
        request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        try? BGTaskScheduler.shared.submit(request)
    }

    func handle(_ task: BGTask) {
        scheduleRefresh()
        queue.async {
            self.poll()
            task.setTaskCompleted(success: true)
        }
    }

    private func tick() {
        queue.async { self.poll() }
    }

    private func poll() {
        guard let session = Store.session() else { return }
        let prefs = Store.prefs()
        guard prefs.any, !session.firmId.isEmpty else { return }
        let live = getRows(session, "agent_sessions?firm_id=eq.\(enc(session.firmId))&select=agent_id,status,last_seen,updated_at&limit=500")
        if live.auth { return }
        let counts = countLive(live.rows)
        let today = countToday(session)
        let events = UIApplication.shared.applicationState == .active ? [] : diff(session, prefs)
        let face = chip(session, prefs, counts.0, counts.1, today)
        var watch = Poller.identity(session)
        watch["live"] = counts.0 ?? -1
        watch["calling"] = counts.1 ?? -1
        watch["today"] = today ?? -1
        watch["events"] = events.prefix(5).map { "\($0.0) · \($0.1)" }
        WatchLink.shared.send(watch)
        DispatchQueue.main.async {
            if prefs.anyPersist || prefs.anyEvent {
                Notifier.live(left: face.0, right: face.1, detail: face.2, caps: face.3)
            }
            events.forEach { Notifier.event(title: $0.0, body: $0.1, key: $0.2) }
        }
    }

    private func chip(_ session: Session, _ prefs: MobilePrefs, _ live: Int?, _ calling: Int?, _ today: Int?) -> (String, String, String, [String]) {
        func value(_ which: String) -> Int? {
            switch which {
            case "calling": return calling
            case "today": return today
            default: return live
            }
        }
        func pick(_ preferred: String) -> Int? {
            let order = [preferred, "live", "calling", "today"]
            let chosen = order.first { prefs.enabled($0) } ?? preferred
            return value(chosen)
        }
        var caps: [String] = []
        if prefs.live { caps.append("live") }
        if prefs.calling { caps.append("calling") }
        if prefs.today { caps.append("today") }
        if prefs.pick { caps.append("pick") }
        if prefs.book { caps.append("book") }
        if prefs.move { caps.append("move") }
        let de = session.german
        var lines: [String] = []
        if prefs.live, let live { lines.append(de ? "\(live) live" : "\(live) kişi canlı") }
        if prefs.calling, let calling { lines.append(de ? "\(calling) im Gespräch" : "\(calling) kişi aramada") }
        if prefs.today, let today { lines.append(de ? "Heute \(today) Termine" : "Bugün \(today) randevu") }
        if lines.isEmpty {
            lines.append(prefs.anyEvent
                ? (de ? "Slot- und Terminhinweise sind an" : "Slot ve randevu bildirimleri açık")
                : (de ? "Hinweise sind an" : "Bildirimler açık"))
        }
        return (num(pick(prefs.chipLeft)), num(pick(prefs.chipRight)), lines.joined(separator: "\n"), caps)
    }

    private func num(_ value: Int?) -> String { value.map(String.init) ?? "–" }

    private func parseTime(_ raw: String) -> TimeInterval {
        let value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if value.isEmpty { return 0 }
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = iso.date(from: value) {
            return date.timeIntervalSince1970 * 1000
        }
        iso.formatOptions = [.withInternetDateTime]
        if let date = iso.date(from: value) {
            return date.timeIntervalSince1970 * 1000
        }
        let local = DateFormatter()
        local.calendar = Calendar(identifier: .gregorian)
        local.locale = Locale(identifier: "en_US_POSIX")
        local.timeZone = zone
        for format in ["yyyy-MM-dd'T'HH:mm:ss.SSS", "yyyy-MM-dd'T'HH:mm:ss"] {
            local.dateFormat = format
            if let date = local.date(from: value) {
                return date.timeIntervalSince1970 * 1000
            }
        }
        return 0
    }

    private func countLive(_ rows: [[String: Any]]?) -> (Int?, Int?) {
        guard let rows else { return (nil, nil) }
        let now = Date().timeIntervalSince1970 * 1000
        var live = 0
        var calling = 0
        for row in rows {
            let seen = parseTime((row["last_seen"] as? String) ?? (row["updated_at"] as? String) ?? "")
            if seen <= 0 || now - seen > 90_000 { continue }
            let status = (row["status"] as? String) ?? ""
            if status.isEmpty || status == "offline" { continue }
            live += 1
            if status == "calling" || status == "on_call" { calling += 1 }
        }
        return (live, calling)
    }

    private func countToday(_ session: Session) -> Int? {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let start = calendar.startOfDay(for: Date())
        let end = calendar.date(byAdding: .day, value: 1, to: start)?.addingTimeInterval(-0.001) ?? start
        let fmt = ISO8601DateFormatter()
        fmt.formatOptions = [.withInternetDateTime]
        let mine = (session.role == "agent" || session.role == "field_agent") ? "&agent_id=eq.\(enc(session.userId))" : ""
        let path = "appointments?select=id&firm_id=eq.\(enc(session.firmId))&kayit_tarihi=gte.\(enc(fmt.string(from: start)))&kayit_tarihi=lte.\(enc(fmt.string(from: end)))\(mine)"
        return getCount(session, path)
    }

    private func diff(_ session: Session, _ prefs: MobilePrefs) -> [(String, String, String)] {
        let day = DateFormatter()
        day.calendar = Calendar(identifier: .gregorian)
        day.timeZone = zone
        day.dateFormat = "yyyy-MM-dd"
        let from = day.string(from: Date().addingTimeInterval(-86400))
        let to = day.string(from: Date().addingTimeInterval(14 * 86400))
        let slotRows = getRows(session, "takvim_slots?firm_id=eq.\(enc(session.firmId))&gun_kapali=eq.false&tarih=gte.\(from)&tarih=lte.\(to)&select=id,durum,kilitli_agent_id,appointment_id,campaign_id,tarih,baslangic_saat&limit=1000").rows ?? []
        let apptRows = getRows(session, "appointments?firm_id=eq.\(enc(session.firmId))&termin_tarih=gte.\(from)T00:00:00&termin_tarih=lte.\(to)T23:59:59&select=id,nachname,agent_id,campaign_id,termin_tarih,slot_id&limit=800").rows ?? []
        var nextSlots: [String: [String: String]] = [:]
        for row in slotRows {
            let id = str(row, "id")
            if id.isEmpty { continue }
            nextSlots[id] = ["durum": str(row, "durum"), "camp": str(row, "campaign_id"), "tarih": str(row, "tarih"), "saat": str(row, "baslangic_saat")]
        }
        var nextAppts: [String: [String: String]] = [:]
        for row in apptRows {
            let id = str(row, "id")
            if id.isEmpty { continue }
            nextAppts[id] = ["termin": str(row, "termin_tarih"), "who": str(row, "nachname"), "slot": str(row, "slot_id")]
        }
        if !primed {
            primed = true
            slots = nextSlots
            appts = nextAppts
            return []
        }
        let de = session.german
        var out: [(String, String, String)] = []
        for (id, now) in nextSlots {
            let old = slots[id]
            let when = slotWhen(now["tarih"] ?? "", now["saat"] ?? "")
            let locked = old?["durum"] == "kilitli" || old?["durum"] == "admin-kilitli"
            let nowLocked = now["durum"] == "kilitli" || now["durum"] == "admin-kilitli"
            if old == nil || (old?["durum"] == "bos" && nowLocked) {
                if nowLocked && prefs.pick {
                    out.append((de ? "Slot gewählt" : "Slot seçildi", when, "pick:\(id)"))
                }
            } else if locked && now["durum"] == "bos" && prefs.drop {
                out.append((de ? "Slot abgebrochen" : "Slot iptal", when, "drop:\(id)"))
            } else if old?["durum"] != "dolu" && now["durum"] == "dolu" && prefs.book {
                out.append((de ? "Termin" : "Randevu", when, "book:\(id)"))
            } else if old?["durum"] == "dolu" && now["durum"] == "bos" && prefs.clear {
                out.append((de ? "Termin gelöscht" : "Randevu silindi", when, "clear:\(id)"))
            }
        }
        slots = nextSlots
        appts = nextAppts
        return Array(out.prefix(6))
    }

    private func str(_ row: [String: Any], _ key: String) -> String {
        if let value = row[key] as? String { return value == "null" ? "" : value }
        return ""
    }

    private func slotWhen(_ tarih: String, _ saat: String) -> String {
        let parts = tarih.split(separator: "-")
        let hm = String(saat.prefix(5))
        if parts.count < 3 { return [tarih, hm].filter { !$0.isEmpty }.joined(separator: " ") }
        return "\(parts[2]).\(parts[1]) \(hm)".trimmingCharacters(in: .whitespaces)
    }

    private func getRows(_ session: Session, _ path: String) -> (rows: [[String: Any]]?, auth: Bool) {
        let res = request(session, path, count: false)
        if res.code == 401 || res.code == 403 { return (nil, true) }
        guard (200...299).contains(res.code), let data = res.body.data(using: .utf8),
              let rows = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return (nil, false) }
        return (rows, false)
    }

    private func getCount(_ session: Session, _ path: String) -> Int? {
        let res = request(session, path, count: true)
        guard res.code == 416 || (200...299).contains(res.code) else { return nil }
        guard let slash = res.range.lastIndex(of: "/") else { return nil }
        return Int(res.range[res.range.index(after: slash)...])
    }

    func rpc(_ session: Session, _ name: String, _ args: [String: String]) {
        guard let target = URL(string: "\(url)/rest/v1/rpc/\(name)") else { return }
        var req = URLRequest(url: target, timeoutInterval: 15)
        req.httpMethod = "POST"
        req.setValue(key, forHTTPHeaderField: "apikey")
        req.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(session.token, forHTTPHeaderField: "x-mb-session")
        req.setValue(session.userId, forHTTPHeaderField: "x-mb-user-id")
        if !session.firmId.isEmpty { req.setValue(session.firmId, forHTTPHeaderField: "x-mb-firm-id") }
        if !session.role.isEmpty { req.setValue(session.role, forHTTPHeaderField: "x-mb-role") }
        req.httpBody = try? JSONSerialization.data(withJSONObject: args)
        URLSession.shared.dataTask(with: req).resume()
    }

    private func request(_ session: Session, _ path: String, count: Bool) -> (code: Int, body: String, range: String) {
        guard let target = URL(string: "\(url)/rest/v1/\(path)") else { return (0, "", "") }
        var req = URLRequest(url: target, timeoutInterval: 15)
        req.setValue(key, forHTTPHeaderField: "apikey")
        req.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.setValue(session.token, forHTTPHeaderField: "x-mb-session")
        req.setValue(session.userId, forHTTPHeaderField: "x-mb-user-id")
        if !session.firmId.isEmpty { req.setValue(session.firmId, forHTTPHeaderField: "x-mb-firm-id") }
        if !session.role.isEmpty { req.setValue(session.role, forHTTPHeaderField: "x-mb-role") }
        if count {
            req.setValue("count=exact", forHTTPHeaderField: "Prefer")
            req.setValue("items", forHTTPHeaderField: "Range-Unit")
            req.setValue("0-0", forHTTPHeaderField: "Range")
        }
        let sem = DispatchSemaphore(value: 0)
        var code = 0
        var body = ""
        var range = ""
        URLSession.shared.dataTask(with: req) { data, response, _ in
            code = (response as? HTTPURLResponse)?.statusCode ?? 0
            range = (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Range") ?? ""
            body = String(data: data ?? Data(), encoding: .utf8) ?? ""
            sem.signal()
        }.resume()
        _ = sem.wait(timeout: .now() + 20)
        return (code, body, range)
    }

    private func enc(_ value: String) -> String {
        value.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? value
    }
}
