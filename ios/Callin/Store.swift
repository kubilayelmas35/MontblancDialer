import Foundation

struct Session {
    let token: String
    let userId: String
    let firmId: String
    let role: String
    let name: String
    let lang: String

    var german: Bool { lang == "de" }

    static func parse(_ raw: String) -> Session? {
        guard let data = raw.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        let token = (obj["token"] as? String) ?? ""
        let userId = (obj["userId"] as? String) ?? ""
        if token.count < 16 || userId.isEmpty { return nil }
        return Session(
            token: token,
            userId: userId,
            firmId: (obj["firmId"] as? String) ?? "",
            role: (obj["role"] as? String) ?? "",
            name: (obj["name"] as? String) ?? "",
            lang: (obj["lang"] as? String) == "de" ? "de" : "tr"
        )
    }
}

struct MobilePrefs {
    var pick = true
    var book = true
    var drop = true
    var clear = true
    var move = true
    var live = true
    var calling = true
    var today = true
    var chipLeft = "live"
    var chipRight = "today"

    var anyEvent: Bool { pick || book || drop || clear || move }
    var anyPersist: Bool { live || calling || today }
    var any: Bool { anyEvent || anyPersist }

    func enabled(_ which: String) -> Bool {
        switch which {
        case "calling": return calling
        case "today": return today
        default: return live
        }
    }

    static func parse(_ raw: String?) -> MobilePrefs {
        guard let raw, let data = raw.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return MobilePrefs() }
        func on(_ key: String, _ fallback: Bool) -> Bool {
            if let value = obj[key] as? Bool { return value }
            return fallback
        }
        func side(_ key: String, _ fallback: String) -> String {
            let value = (obj[key] as? String) ?? ""
            return (value == "live" || value == "calling" || value == "today") ? value : fallback
        }
        var prefs = MobilePrefs()
        prefs.pick = on("pick", true)
        prefs.book = on("book", true)
        prefs.drop = on("drop", true)
        prefs.clear = on("clear", true)
        prefs.move = on("move", true)
        prefs.live = on("live", true)
        prefs.calling = on("calling", true)
        prefs.today = on("today", true)
        prefs.chipLeft = side("chipLeft", "live")
        prefs.chipRight = side("chipRight", "today")
        return prefs
    }
}

enum Store {
    private static let box = UserDefaults.standard
    private static let sessionKey = "callin.session"
    private static let prefsKey = "callin.prefs"

    static func saveSession(_ json: String) { box.set(json, forKey: sessionKey) }
    static func savePrefs(_ json: String) { box.set(json, forKey: prefsKey) }
    static func clear() { box.removeObject(forKey: sessionKey) }

    static func session() -> Session? {
        guard let raw = box.string(forKey: sessionKey) else { return nil }
        return Session.parse(raw)
    }

    static func prefs() -> MobilePrefs {
        MobilePrefs.parse(box.string(forKey: prefsKey))
    }
}
