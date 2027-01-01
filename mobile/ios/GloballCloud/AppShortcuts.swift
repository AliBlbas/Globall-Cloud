#if os(iOS)
import UIKit
import Combine

/// Only the app icon owns quick actions. A normal launch always uses the
/// original website, including its original link to the staff console.
enum AppAction: String {
    case staff = "com.globallcloud.mobile.staff"
    case track = "com.globallcloud.mobile.track"
    case help = "com.globallcloud.mobile.help"
    case lock = "com.globallcloud.mobile.lock"

    @MainActor static func install(_ w: Words) {
        func item(_ action: AppAction, _ label: String, _ symbol: String) -> UIApplicationShortcutItem {
            UIApplicationShortcutItem(type: action.rawValue, localizedTitle: label, localizedSubtitle: nil,
                icon: UIApplicationShortcutIcon(systemImageName: symbol), userInfo: nil)
        }
        UIApplication.shared.shortcutItems = [
            item(.staff, w.staff, "person.badge.key"),
            item(.track, w.track, "barcode.viewfinder"),
            item(.help, w.help, "phone"),
            item(.lock, w.accountLock, "lock")
        ]
    }
}

@MainActor
final class ShortcutInbox: ObservableObject {
    static let shared = ShortcutInbox()
    @Published var pending: AppAction?

    func accept(_ item: UIApplicationShortcutItem) -> Bool {
        guard let action = AppAction(rawValue: item.type) else { return false }
        pending = action
        return true
    }
}

@MainActor
final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        if let item = options.shortcutItem { _ = ShortcutInbox.shared.accept(item) }
        let config = UISceneConfiguration(name: nil, sessionRole: session.role)
        config.delegateClass = ShortcutScene.self
        return config
    }
}

@MainActor
final class ShortcutScene: NSObject, UIWindowSceneDelegate {
    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem,
                     completionHandler: @escaping (Bool) -> Void) {
        completionHandler(ShortcutInbox.shared.accept(shortcutItem))
    }
}
#endif
