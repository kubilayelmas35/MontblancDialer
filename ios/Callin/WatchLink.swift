import Foundation
import WatchConnectivity

final class WatchLink: NSObject, WCSessionDelegate {
    static let shared = WatchLink()
    private var last: [String: Any] = [:]

    func start() {
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    func send(_ state: [String: Any]) {
        DispatchQueue.main.async {
            var stamped = state
            stamped["at"] = Date().timeIntervalSince1970
            self.last = stamped
            guard WCSession.isSupported() else { return }
            let link = WCSession.default
            guard link.activationState == .activated, link.isPaired, link.isWatchAppInstalled else { return }
            try? link.updateApplicationContext(stamped)
        }
    }

    func signedOut() {
        send(["signedOut": true])
    }

    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        guard activationState == .activated else { return }
        DispatchQueue.main.async {
            if !self.last.isEmpty { try? session.updateApplicationContext(self.last) }
        }
    }

    func sessionDidBecomeInactive(_ session: WCSession) {}

    func sessionDidDeactivate(_ session: WCSession) {
        session.activate()
    }

    func session(_ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void) {
        Poller.shared.poke()
        DispatchQueue.main.async { replyHandler(self.last) }
    }
}
