import ActivityKit
import AVFoundation
import AudioToolbox
import LocalAuthentication
import MediaPlayer
import UIKit
import WebKit

final class CallinBridge: NSObject, WKScriptMessageHandler {
    weak var host: RootViewController?
    private var inCall = false
    private var headsetBound = false

    static var source: String {
        let bio = AppLock.available() ? "true" : "false"
        let lock = AppLock.enabled() ? "true" : "false"
        return """
        (function(){
          var post = function(m, extra){ var o = extra || {}; o.m = m; window.webkit.messageHandlers.callin.postMessage(o); };
          var bio = { avail: \(bio), on: \(lock) };
          window.__callinBio = bio;
          window.CallinAndroid = {
            setSession: function(json) { post('setSession', {j:String(json)}); },
            setPrefs: function(json) { post('setPrefs', {j:String(json)}); },
            clearSession: function() { post('clearSession'); },
            testNotif: function() { post('testNotif'); },
            requestBattery: function() { post('requestBattery'); },
            openSystemSettings: function() { post('openSystemSettings'); },
            setCallRoute: function(inCall, speaker) { post('setCallRoute', {inCall:!!inCall, speaker:!!speaker}); },
            openExternal: function(url) { post('openExternal', {u:String(url)}); },
            shareText: function(text) { post('shareText', {t:String(text)}); },
            keepScreenOn: function(on) { post('keepScreenOn', {on:!!on}); },
            vibrate: function(pattern) { post('vibrate', {p:String(pattern)}); },
            callActivity: function(status, name) { post('callActivity', {s:String(status||''), n:String(name||'')}); },
            bioAvailable: function() { return bio.avail; },
            bioLock: function() { return bio.on; },
            setBioLock: function(on) { bio.on = !!on && bio.avail; post('setBioLock', {on:bio.on}); }
          };
        })();
        """
    }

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
                Push.sync()
                if let session = Store.session() { WatchLink.shared.send(Poller.identity(session)) }
            case "setPrefs":
                Store.savePrefs(json)
                Notifier.ask()
                Poller.shared.poke()
            case "clearSession":
                Push.forget()
                Store.clear()
                WatchLink.shared.signedOut()
                Notifier.clear()
                Poller.shared.stop()
            case "testNotif":
                Notifier.test(german: Store.session()?.german == true)
            case "requestBattery", "openSystemSettings":
                if let url = URL(string: UIApplication.openNotificationSettingsURLString) {
                    UIApplication.shared.open(url)
                }
            case "setCallRoute":
                self.route(inCall: body["inCall"] as? Bool ?? false, speaker: body["speaker"] as? Bool ?? false)
            case "openExternal":
                if let raw = body["u"] as? String, let url = URL(string: raw) {
                    UIApplication.shared.open(url)
                }
            case "shareText":
                self.host?.share(String((body["t"] as? String ?? "").prefix(4000)))
            case "keepScreenOn":
                UIApplication.shared.isIdleTimerDisabled = body["on"] as? Bool ?? false
            case "vibrate":
                self.buzz(body["p"] as? String ?? "")
            case "callActivity":
                CallLive.update(status: body["s"] as? String ?? "", name: String((body["n"] as? String ?? "").prefix(60)))
            case "setBioLock":
                AppLock.setEnabled((body["on"] as? Bool ?? false) && AppLock.available())
            default:
                break
            }
        }
    }

    // Hoparlör / ahize: WebRTC sesi paylaşılan oturumdan çıkar; yalnız çıkış kapısını değiştiriyoruz.
    private func route(inCall: Bool, speaker: Bool) {
        self.inCall = inCall
        let session = AVAudioSession.sharedInstance()
        if inCall {
            try? session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetooth, .allowBluetoothA2DP])
            try? session.setActive(true)
            let headset = session.currentRoute.outputs.contains {
                [.bluetoothHFP, .bluetoothA2DP, .bluetoothLE, .headphones, .usbAudio, .carAudio].contains($0.portType)
            }
            try? session.overrideOutputAudioPort(speaker && !headset ? .speaker : .none)
        } else {
            try? session.overrideOutputAudioPort(.none)
        }
        bindHeadset(inCall)
    }

    private func bindHeadset(_ on: Bool) {
        let center = MPRemoteCommandCenter.shared()
        if on && !headsetBound {
            headsetBound = true
            for cmd in [center.togglePlayPauseCommand, center.pauseCommand, center.playCommand] {
                cmd.isEnabled = true
                cmd.addTarget { [weak self] _ in
                    guard let self, self.inCall else { return .noActionableNowPlayingItem }
                    self.host?.pressHeadset()
                    return .success
                }
            }
        } else if !on && headsetBound {
            headsetBound = false
            for cmd in [center.togglePlayPauseCommand, center.pauseCommand, center.playCommand] {
                cmd.removeTarget(nil)
            }
        }
    }

    private func buzz(_ pattern: String) {
        let long = pattern.contains(",") || (Int(pattern.trimmingCharacters(in: CharacterSet(charactersIn: "[] "))) ?? 0) > 150
        if long {
            AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
        } else {
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        }
    }
}

enum CallLive {
    static func update(status: String, name: String) {
        guard #available(iOS 16.2, *) else { return }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        let german = Store.session()?.german == true
        let live = status == "calling" || status == "on_call"
        Task {
            if !live {
                for activity in Activity<CallActivityAttributes>.activities {
                    await activity.end(nil, dismissalPolicy: .immediate)
                }
                return
            }
            let onCall = status == "on_call"
            let existing = Activity<CallActivityAttributes>.activities.first
            let started: Date? = onCall ? (existing?.content.state.started ?? Date()) : nil
            let state = CallActivityAttributes.ContentState(
                title: name.isEmpty ? (german ? "Anruf" : "Arama") : name,
                detail: onCall ? (german ? "Im Gespräch" : "Görüşmede") : (german ? "Wird angerufen…" : "Aranıyor…"),
                started: started,
                onCall: onCall
            )
            let content = ActivityContent(state: state, staleDate: nil)
            if let existing {
                await existing.update(content)
            } else {
                _ = try? Activity.request(attributes: CallActivityAttributes(), content: content, pushType: nil)
            }
        }
    }
}

enum AppLock {
    private static let key = "callin.bioLock"

    static func available() -> Bool {
        LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)
    }

    static func enabled() -> Bool {
        UserDefaults.standard.bool(forKey: key)
    }

    static func setEnabled(_ on: Bool) {
        UserDefaults.standard.set(on, forKey: key)
    }
}
