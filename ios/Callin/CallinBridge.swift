import UIKit
import WebKit

final class CallinBridge: NSObject, WKScriptMessageHandler {
    static let source = """
    window.CallinAndroid = {
      setSession: function(json) { window.webkit.messageHandlers.callin.postMessage({m:'setSession', j:String(json)}); },
      setPrefs: function(json) { window.webkit.messageHandlers.callin.postMessage({m:'setPrefs', j:String(json)}); },
      clearSession: function() { window.webkit.messageHandlers.callin.postMessage({m:'clearSession'}); },
      testNotif: function() { window.webkit.messageHandlers.callin.postMessage({m:'testNotif'}); },
      requestBattery: function() { window.webkit.messageHandlers.callin.postMessage({m:'requestBattery'}); },
      openSystemSettings: function() { window.webkit.messageHandlers.callin.postMessage({m:'openSystemSettings'}); }
    };
    """

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        let body = message.body as? [String: Any] ?? [:]
        let method = body["m"] as? String ?? ""
        let json = body["j"] as? String ?? ""
        DispatchQueue.main.async {
            switch method {
            case "setSession":
                Store.saveSession(json)
                Notifier.ask()
                Poller.shared.poke()
            case "setPrefs":
                Store.savePrefs(json)
                Notifier.ask()
                Poller.shared.poke()
            case "clearSession":
                Store.clear()
                Notifier.clear()
                Poller.shared.stop()
            case "testNotif":
                Notifier.test(german: Store.session()?.german == true)
            case "requestBattery", "openSystemSettings":
                if let url = URL(string: UIApplication.openNotificationSettingsURLString) {
                    UIApplication.shared.open(url)
                }
            default:
                break
            }
        }
    }
}
