import BackgroundTasks
import UIKit
import UserNotifications

@main
class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        Notifier.prepare()
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = RootViewController()
        window.makeKeyAndVisible()
        self.window = window
        BGTaskScheduler.shared.register(forTaskWithIdentifier: "one.callin.dialer.refresh", using: nil) { task in
            Poller.shared.handle(task)
        }
        Poller.shared.start()
        WatchLink.shared.start()
        application.registerForRemoteNotifications()
        return true
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        Poller.shared.scheduleRefresh()
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        Push.register(deviceToken.map { String(format: "%02x", $0) }.joined())
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {}

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        if notification.request.trigger is UNPushNotificationTrigger {
            completionHandler([.banner, .sound])
        } else {
            completionHandler([])
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        if let page = response.notification.request.content.userInfo["page"] as? String {
            (window?.rootViewController as? RootViewController)?.openPage(page)
        }
        completionHandler()
    }
}

enum Push {
    private static let key = "callin.pushToken"

    static func register(_ token: String) {
        UserDefaults.standard.set(token, forKey: key)
        sync()
    }

    static func sync() {
        guard let token = UserDefaults.standard.string(forKey: key), let session = Store.session() else { return }
        Poller.shared.rpc(session, "mb_push_register", ["p_platform": "ios", "p_token": token, "p_lang": session.lang])
    }

    static func forget() {
        guard let token = UserDefaults.standard.string(forKey: key), let session = Store.session() else { return }
        Poller.shared.rpc(session, "mb_push_unregister", ["p_token": token])
    }
}
