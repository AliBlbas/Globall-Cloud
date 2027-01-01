#if os(iOS)
import Foundation
import UIKit
import WebKit

/// Receive only bounded attachments deliberately shared by the visible first-party page.
/// This message handler never handles account tokens or reads a path named by the page.
@MainActor
final class MobileShare: NSObject, WKScriptMessageHandlerWithReply {
    weak var browser: WKWebView?
    private var pending: ((Any?, String?) -> Void)?
    private var directory: URL?
    private var urls: [URL] = []
    private var text = ""
    private var count = -1
    private var total = 0
    private var left = 0
    private var bytes = Data()
    private var target: URL?
    private var mime = ""
    private let types = ["image/jpeg":"jpg","image/webp":"webp","image/png":"png","application/pdf":"pdf"]
    private let limit = 48 * 1024 * 1024

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let origin = message.frameInfo.securityOrigin
        guard pending == nil, message.name == "gcShare", message.frameInfo.isMainFrame, message.webView === browser,
              origin.protocol == "https", origin.host == "globallcloud.com", [0,443].contains(origin.port),
              let browser, trustedSite(browser.url), browser.presenter != nil,
              let body = message.body as? String, body.utf8.count <= 68000,
              let packet = try? JSONSerialization.jsonObject(with: Data(body.utf8)) as? [String:Any],
              let op = packet["op"] as? String else { replyHandler("error", nil); return }
        var answer = "error"
        defer {
            if pending == nil {
                if answer != "ok" { clear() }
                replyHandler(answer, nil)
            }
        }
        switch op {
        case "reset":
            clear()
        case "start":
            clear()
            guard let n = packet["count"] as? Int, (0...25).contains(n),
                  let message = packet["text"] as? String, message.utf16.count <= 8000, n != 0 || !message.isEmpty else { return }
            count = n
            text = message
        case "file":
            guard left == 0, target == nil, urls.count < count,
                  let index = packet["index"] as? Int, index == urls.count + 1,
                  let size = packet["size"] as? Int, size > 0, size <= limit-total,
                  let type = packet["type"] as? String, let ext = types[type] else { return }
            let folder = directory ?? FileManager.default.temporaryDirectory
                .appendingPathComponent("gc-export-" + UUID().uuidString, isDirectory: true)
            do {
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true,
                    attributes: [.protectionKey: FileProtectionType.complete])
            } catch { return }
            directory = folder
            let name = (packet["name"] as? String ?? "").split(separator: ".").first.map(String.init) ?? ""
            let clean = name.replacingOccurrences(of: "[^A-Za-z0-9_-]", with: "", options: .regularExpression)
            let base = clean.isEmpty || clean.count > 76 ? "GloballCloud" : clean
            target = folder.appendingPathComponent("\(base)-\(index).\(ext)")
            total += size
            mime = type
            left = size
            bytes = Data()
        case "bytes":
            guard let file = target, let encoded = packet["payload"] as? String,
                  let chunk = Data(base64Encoded: encoded), !chunk.isEmpty, chunk.count <= 49152, chunk.count <= left else { return }
            if bytes.isEmpty && !signature(chunk) { return }
            bytes.append(chunk)
            left -= chunk.count
            if left == 0 {
                do { try bytes.write(to: file, options: [.atomic,.completeFileProtection]) }
                catch { return }
                urls.append(file)
                target = nil
                bytes.removeAll(keepingCapacity: false)
            }
        case "present":
            guard count == urls.count, left == 0, target == nil, let parent = browser.presenter else { return }
            var items: [Any] = []
            for url in urls { items.append(url) }
            if !text.isEmpty { items.append(text) }
            guard !items.isEmpty else { return }
            let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = browser
            sheet.popoverPresentationController?.sourceRect = CGRect(x: browser.bounds.midX, y: browser.bounds.midY, width: 1, height: 1)
            pending = replyHandler
            sheet.completionWithItemsHandler = { [weak self] _, sent, _, error in
                DispatchQueue.main.async {
                    self?.resolve(error == nil ? (sent ? "ok" : "cancel") : "error")
                }
            }
            parent.present(sheet, animated: true)
        default:
            return
        }
        answer = "ok"
    }

    private func signature(_ chunk: Data) -> Bool {
        guard chunk.count >= 12 else { return false }
        switch mime {
        case "image/jpeg": return chunk.starts(with: [0xff,0xd8,0xff])
        case "image/png": return chunk.starts(with: [0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])
        case "image/webp": return chunk.starts(with: Data("RIFF".utf8)) && chunk[8..<12] == Data("WEBP".utf8)
        case "application/pdf": return chunk.starts(with: Data("%PDF-".utf8))
        default: return false
        }
    }

    private func clear() {
        if let directory { try? FileManager.default.removeItem(at: directory) }
        directory = nil
        target = nil
        total = 0
        count = -1
        left = 0
        text = ""
        bytes = Data()
        urls.removeAll()
    }
    private func resolve(_ result: String) {
        let reply = pending
        pending = nil
        clear()
        reply?(result,nil)
    }
    func detachTransfer() { resolve("cancel") }
    func detach() { detachTransfer(); browser = nil }
}
#endif
