import LocalAuthentication
import UIKit
import WebKit

final class RootViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let bridge = CallinBridge()
    private let shade = UIView()
    private var backgroundAt: Date?
    private var unlocking = false
    private lazy var web: WKWebView = {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        let content = WKUserContentController()
        content.add(bridge, name: "callin")
        content.addUserScript(WKUserScript(source: CallinBridge.source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController = content
        return WKWebView(frame: .zero, configuration: config)
    }()

    override var prefersStatusBarHidden: Bool { true }
    override var preferredStatusBarUpdateAnimation: UIStatusBarAnimation { .fade }

    override func viewDidLoad() {
        super.viewDidLoad()
        bridge.host = self
        view.backgroundColor = UIColor(red: 0.043, green: 0.090, blue: 0.212, alpha: 1)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        let guide = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            web.leadingAnchor.constraint(equalTo: guide.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: guide.trailingAnchor),
            web.topAnchor.constraint(equalTo: guide.topAnchor),
            web.bottomAnchor.constraint(equalTo: guide.bottomAnchor),
        ])
        shade.backgroundColor = view.backgroundColor
        shade.isHidden = true
        shade.frame = view.bounds
        shade.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        shade.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(retryUnlock)))
        view.addSubview(shade)
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(wentBackground), name: UIApplication.didEnterBackgroundNotification, object: nil)
        center.addObserver(self, selector: #selector(cameForeground), name: UIApplication.willEnterForegroundNotification, object: nil)
        web.load(URLRequest(url: URL(string: "https://callin.one/")!))
        if AppLock.enabled() { lock() }
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
        web.configuration.userContentController.removeScriptMessageHandler(forName: "callin")
    }

    func share(_ text: String) {
        guard !text.isEmpty else { return }
        let sheet = UIActivityViewController(activityItems: [text], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.maxY - 40, width: 1, height: 1)
        present(sheet, animated: true)
    }

    func openPage(_ page: String) {
        guard page.range(of: "^[a-z]{2,20}$", options: .regularExpression) != nil else { return }
        let go = page == "stall" ? "openStatsReport('stall')" : "navigate('\(page)')"
        web.evaluateJavaScript("try{\(go)}catch(e){}", completionHandler: nil)
    }

    func pressHeadset() {
        web.evaluateJavaScript("typeof mbHeadsetButton==='function'&&mbHeadsetButton()", completionHandler: nil)
    }

    @objc private func wentBackground() {
        backgroundAt = Date()
    }

    @objc private func cameForeground() {
        guard AppLock.enabled(), let at = backgroundAt, Date().timeIntervalSince(at) > 60 else { return }
        lock()
    }

    @objc private func retryUnlock() {
        lock()
    }

    private func lock() {
        guard !unlocking else { return }
        let ctx = LAContext()
        guard ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) else { return }
        unlocking = true
        shade.isHidden = false
        view.bringSubviewToFront(shade)
        let german = Store.session()?.german == true
        ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: german ? "callin.one entsperren" : "callin.one kilidini aç") { ok, _ in
            DispatchQueue.main.async {
                self.unlocking = false
                if ok { self.shade.isHidden = true }
            }
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.allow)
            return
        }
        let scheme = url.scheme?.lowercased() ?? ""
        if scheme == "tel" || scheme == "mailto" || scheme == "maps" || scheme == "comgooglemaps" {
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        let host = url.host?.lowercased() ?? ""
        let ours = host == "callin.one" || host.hasSuffix(".callin.one")
        if navigationAction.targetFrame?.isMainFrame != false, (scheme == "http" || scheme == "https"), !ours,
           navigationAction.navigationType == .linkActivated {
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url {
            UIApplication.shared.open(url)
        }
        return nil
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        if type == .camera {
            decisionHandler(.deny)
        } else {
            decisionHandler(.grant)
        }
    }
}
