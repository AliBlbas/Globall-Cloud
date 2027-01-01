#if os(iOS)
import SwiftUI
import WebKit
import UIKit

/// Website identities are isolated by persistent WebKit profiles. Native code
/// never copies a password or token, interprets a role, or auto-retries a save.
struct PortalHost: View {
    let staff: Bool
    let lang: String
    let switchAccount: () -> Void
    @State private var error = false
    @State private var loading = true
    @State private var attempt = 0

    var body: some View {
        ZStack {
            if error {
                let w = Words(lang: lang)
                VStack(spacing: 18) {
                    Image(systemName: "wifi.exclamationmark").font(.largeTitle).foregroundStyle(Palette.aqua)
                    Text(w.network).font(.title2.bold())
                    Text(w.networkHint).multilineTextAlignment(.center).foregroundColor(Palette.pale)
                    Button(w.retry) {
                        attempt += 1
                        loading = true
                        error = false
                    }.buttonStyle(.borderedProminent)
                    if staff { Button(w.back, action: switchAccount).buttonStyle(.bordered) }
                }.padding(24)
            } else {
                AccountBrowser(staff: staff, lang: lang, switchAccount: switchAccount, loading: $loading, error: $error)
                    .id(attempt)
                if loading { ProgressView().tint(Palette.teal).padding(18).background(.regularMaterial, in: Circle()) }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

private struct AccountBrowser: UIViewRepresentable {
    let staff: Bool
    let lang: String
    let switchAccount: () -> Void
    @Binding var loading: Bool
    @Binding var error: Bool

    private static let customers = UUID(uuidString: "75744980-5CD8-4C56-AE69-0695633E2921")!
    private static let employees = UUID(uuidString: "CE750B77-3357-441D-A654-45ADC1EA5E43")!

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = WKWebsiteDataStore(forIdentifier: staff ? Self.employees : Self.customers)
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        configuration.limitsNavigationsToAppBoundDomains = true
        configuration.allowsInlineMediaPlayback = true
        configuration.applicationNameForUserAgent = "GloballCloudMobile/1.0"
        let actions = configuration.userContentController
        // Native Web Share wins on devices where WebKit already implements it.
        if let path = Bundle.main.url(forResource: "share", withExtension: "js"),
           let source = try? String(contentsOf: path, encoding: .utf8) {
            actions.addScriptMessageHandler(context.coordinator.share, contentWorld: .page, name: "gcShare")
            actions.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        }
        let web = WKWebView(frame: .zero, configuration: configuration)
        context.coordinator.share.browser = web
        context.coordinator.share.staff = staff
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsLinkPreview = false
        web.allowsBackForwardNavigationGestures = false
        web.isOpaque = false
        web.backgroundColor = UIColor(Palette.night)
        if staff {
            let edge = UIScreenEdgePanGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.leaveStaff(_:)))
            edge.edges = .left
            web.addGestureRecognizer(edge)
        }
        let route = staff ? "/staff" : "/"
        guard let url = URL(string: "https://globallcloud.com" + route) else { return web }
        web.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 25))
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) { context.coordinator.owner = self }

    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        web.navigationDelegate = nil
        web.uiDelegate = nil
        coordinator.share.detach()
        web.configuration.userContentController.removeScriptMessageHandler(forName: "gcShare", contentWorld: .page)
        web.stopLoading()
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        var owner: AccountBrowser
        let share = MobileShare()
        init(_ owner: AccountBrowser) { self.owner = owner }

        @objc func leaveStaff(_ edge: UIScreenEdgePanGestureRecognizer) {
            guard owner.staff, edge.state == .ended, let view = edge.view,
                  edge.translation(in: view).x > max(75, view.bounds.width * 0.25) else { return }
            owner.switchAccount()
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { decisionHandler(.cancel); return }
            if action.targetFrame?.isMainFrame == false {
                decisionHandler(.allow)
                return
            }
            if trustedSite(url) {
                let path = url.path
                let toStaff = !owner.staff && path.hasPrefix("/staff")
                let toCustomer = owner.staff && ["/", "/app", "/app/", "/index.html"].contains(path)
                if toStaff || toCustomer {
                    decisionHandler(.cancel)
                    // Existing site links only. Never pass a URL or tokens across stores.
                    guard action.sourceFrame.isMainFrame, action.navigationType == .linkActivated,
                          trustedSite(webView.url), toCustomer || path == "/staff" || path == "/staff/" else { return }
                    owner.switchAccount()
                    return
                }
                if action.targetFrame == nil {
                    decisionHandler(.cancel)
                    if action.navigationType == .linkActivated { webView.load(action.request) }
                    return
                }
                decisionHandler(.allow)
                return
            }
            decisionHandler(.cancel)
            guard action.sourceFrame.isMainFrame, trustedSite(webView.url), action.navigationType == .linkActivated,
                  let scheme = url.scheme?.lowercased() else { return }
            let approved: Set<String> = ["wa.me","api.whatsapp.com","maps.app.goo.gl"]
            if (scheme == "https" && approved.contains(url.host?.lowercased() ?? "") && url.user == nil && url.password == nil)
                || scheme == "mailto" || (scheme == "tel" && url.absoluteString.range(of: #"^tel:\+?[0-9-]{3,22}$"#, options: .regularExpression) != nil) {
                UIApplication.shared.open(url)
            } else if scheme == "https", let host = url.host, url.user == nil, url.password == nil {
                let w = Words(lang: owner.lang)
                let alert = UIAlertController(title: w.browser, message: host, preferredStyle: .alert)
                alert.addAction(UIAlertAction(title: w.cancel, style: .cancel))
                alert.addAction(UIAlertAction(title: w.browser, style: .default) { _ in UIApplication.shared.open(url) })
                webView.presenter?.present(alert, animated: true)
            }
        }
        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            share.detachTransfer()
            owner.loading = true
        }
        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { owner.loading = false }
        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            fail(error)
        }
        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            fail(error)
        }
        private func fail(_ error: Error) {
            let ns = error as NSError
            if ns.domain == NSURLErrorDomain && ns.code == NSURLErrorCancelled { return }
            if ns.domain == WKError.errorDomain && ns.code == 102 { return }
            owner.error = true
        }
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { owner.error = true }
        func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                     decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
            if response.isForMainFrame, let status = (response.response as? HTTPURLResponse)?.statusCode, status >= 400 {
                decisionHandler(.cancel)
                owner.error = true
            } else { decisionHandler(.allow) }
        }

        func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                     initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                     decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            let allowed = type == .camera && frame.isMainFrame && trustedSite(webView.url) &&
                origin.protocol == "https" && origin.host == "globallcloud.com" && [0,443].contains(origin.port)
            decisionHandler(allowed ? .prompt : .deny)
        }

        func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
            guard frame.isMainFrame, trustedSite(webView.url), let controller = webView.presenter else { completionHandler(); return }
            let alert = UIAlertController(title: "Globall Cloud", message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: Words(lang: owner.lang).ok, style: .default) { _ in completionHandler() })
            controller.present(alert, animated: true)
        }
        func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
            guard frame.isMainFrame, trustedSite(webView.url), let controller = webView.presenter else { completionHandler(false); return }
            let w = Words(lang: owner.lang)
            let alert = UIAlertController(title: "Globall Cloud", message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: w.cancel, style: .cancel) { _ in completionHandler(false) })
            alert.addAction(UIAlertAction(title: w.ok, style: .default) { _ in completionHandler(true) })
            controller.present(alert, animated: true)
        }
        func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
                     defaultText: String?, initiatedByFrame frame: WKFrameInfo,
                     completionHandler: @escaping (String?) -> Void) {
            guard frame.isMainFrame, trustedSite(webView.url), let controller = webView.presenter else { completionHandler(nil); return }
            let w = Words(lang: owner.lang)
            let alert = UIAlertController(title: "Globall Cloud", message: prompt, preferredStyle: .alert)
            alert.addTextField { $0.text = defaultText }
            alert.addAction(UIAlertAction(title: w.cancel, style: .cancel) { _ in completionHandler(nil) })
            alert.addAction(UIAlertAction(title: w.ok, style: .default) { [weak alert] _ in completionHandler(alert?.textFields?.first?.text) })
            controller.present(alert, animated: true)
        }
    }
}

func trustedSite(_ url: URL?) -> Bool {
    guard let url, url.scheme?.lowercased() == "https", url.host?.lowercased() == "globallcloud.com",
          url.port == nil || url.port == 443 else { return false }
    return url.user == nil && url.password == nil
}

extension WKWebView {
    var presenter: UIViewController? {
        guard window?.windowScene?.activationState == .foregroundActive, !isHidden,
              let root = window?.rootViewController, root.presentedViewController == nil else { return nil }
        return root
    }
}
#endif
