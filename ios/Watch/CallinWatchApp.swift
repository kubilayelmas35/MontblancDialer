import SwiftUI
import WatchConnectivity

final class Feed: NSObject, ObservableObject, WCSessionDelegate {
    @Published var state: [String: Any] = [:]
    private let key = "callin.watch.state"

    override init() {
        super.init()
        state = UserDefaults.standard.dictionary(forKey: key) ?? [:]
        if WCSession.isSupported() {
            WCSession.default.delegate = self
            WCSession.default.activate()
        }
    }

    func apply(_ next: [String: Any]) {
        DispatchQueue.main.async {
            self.state = next
            UserDefaults.standard.set(next, forKey: self.key)
        }
    }

    func refresh() {
        guard WCSession.isSupported() else { return }
        let link = WCSession.default
        guard link.activationState == .activated, link.isReachable else { return }
        link.sendMessage(["want": "state"], replyHandler: { reply in
            if !reply.isEmpty { self.apply(reply) }
        }, errorHandler: nil)
    }

    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        let ctx = session.receivedApplicationContext
        if !ctx.isEmpty { apply(ctx) }
        refresh()
    }

    func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        apply(applicationContext)
    }
}

@main
struct CallinWatchApp: App {
    @StateObject private var feed = Feed()

    var body: some Scene {
        WindowGroup {
            HomeView().environmentObject(feed)
        }
    }
}

private let gold = Color(red: 0.91, green: 0.72, blue: 0.29)
private let navy = Color(red: 0.043, green: 0.071, blue: 0.125)

struct HomeView: View {
    @EnvironmentObject var feed: Feed

    private var german: Bool { (feed.state["lang"] as? String) == "de" }
    private var signedIn: Bool { !feed.state.isEmpty && (feed.state["signedOut"] as? Bool) != true && feed.state["name"] != nil }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 8) {
                if signedIn {
                    header
                    HStack(spacing: 6) {
                        tile(number("live"), german ? "Live" : "Canlı", .green)
                        tile(number("calling"), german ? "Anruf" : "Arama", .orange)
                    }
                    tile(number("today"), german ? "Termine heute" : "Bugün randevu", gold)
                    events
                    freshness
                } else {
                    Image(systemName: "iphone.and.arrow.forward")
                        .font(.title2)
                        .foregroundColor(gold)
                    Text(german ? "Am iPhone in callin.one anmelden." : "iPhone'da callin.one'a giriş yap.")
                        .font(.footnote)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(navy.ignoresSafeArea())
        .onAppear { feed.refresh() }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text((feed.state["name"] as? String) ?? "callin.one")
                .font(.headline)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            Text(roleLabel((feed.state["role"] as? String) ?? ""))
                .font(.caption2)
                .foregroundColor(gold)
        }
    }

    @ViewBuilder
    private var events: some View {
        let list = (feed.state["events"] as? [String]) ?? []
        if !list.isEmpty {
            Text(german ? "Zuletzt" : "Son olaylar")
                .font(.caption2)
                .foregroundColor(.secondary)
                .padding(.top, 4)
            ForEach(Array(list.prefix(5).enumerated()), id: \.offset) { _, line in
                Text(line)
                    .font(.caption2)
                    .lineLimit(2)
                    .padding(6)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color.white.opacity(0.08))
                    .cornerRadius(8)
            }
        }
    }

    @ViewBuilder
    private var freshness: some View {
        if let at = feed.state["at"] as? Double {
            HStack(spacing: 3) {
                Text(german ? "Aktualisiert" : "Güncellendi")
                Text(Date(timeIntervalSince1970: min(at, Date().timeIntervalSince1970)), style: .relative)
            }
            .font(.system(size: 11))
            .foregroundColor(.secondary)
        }
    }

    private func number(_ key: String) -> String {
        guard let n = feed.state[key] as? Int, n >= 0 else { return "–" }
        return String(n)
    }

    private func tile(_ value: String, _ label: String, _ color: Color) -> some View {
        VStack(spacing: 0) {
            Text(value)
                .font(.system(size: 26, weight: .bold, design: .rounded))
                .foregroundColor(color)
                .minimumScaleFactor(0.6)
            Text(label)
                .font(.system(size: 11))
                .foregroundColor(.secondary)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 6)
        .background(Color.white.opacity(0.08))
        .cornerRadius(10)
    }

    private func roleLabel(_ role: String) -> String {
        switch role {
        case "agent": return german ? "Agent" : "Temsilci"
        case "field_agent": return german ? "Außendienst" : "Saha"
        case "qc": return german ? "Qualitätskontrolle" : "Kalite kontrol"
        case "super_admin": return german ? "Super-Admin" : "Süper yönetici"
        case "admin", "firm_admin": return german ? "Leitung" : "Yönetici"
        default: return "callin.one"
        }
    }
}
