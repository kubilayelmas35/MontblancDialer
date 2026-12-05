import Foundation
import UserNotifications

enum Notifier {
    static let liveId = "callin.live"
    static let category = "callin.live"

    static func prepare() {
        let live = UNNotificationCategory(identifier: category, actions: [], intentIdentifiers: [], options: [])
        UNUserNotificationCenter.current().setNotificationCategories([live])
    }

    static func ask() {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in }
    }

    static func live(left: String, right: String, detail: String, caps: [String]) {
        let content = UNMutableNotificationContent()
        content.title = "callin.one"
        content.body = detail.replacingOccurrences(of: "\n", with: " · ")
        content.categoryIdentifier = category
        content.userInfo = ["left": left, "right": right, "caps": caps.joined(separator: ",")]
        content.sound = nil
        let request = UNNotificationRequest(identifier: liveId, content: content, trigger: nil)
        UNUserNotificationCenter.current().add(request)
    }

    static func event(title: String, body: String, key: String) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        let id = "evt-\(abs(key.hashValue) % 20000)"
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: content, trigger: nil))
    }

    static func test(german: Bool) {
        event(
            title: "callin.one",
            body: german ? "Testmitteilung. Hinweise sind bereit." : "Deneme bildirimi. Bildirimler hazır.",
            key: "test-\(Date().timeIntervalSince1970)"
        )
    }

    static func clear() {
        UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [liveId])
    }
}
