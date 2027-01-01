import SwiftUI
#if os(iOS)
import LocalAuthentication
#endif

@main
struct GloballCloudApp: App {
    #if os(iOS)
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    #endif
    var body: some Scene {
        WindowGroup { MobileRoot() }
    }
}

enum Palette {
    static let night = Color(red: 0.025, green: 0.085, blue: 0.14)
    static let top = Color(red: 0.052, green: 0.165, blue: 0.24)
    static let panel = Color(red: 0.067, green: 0.16, blue: 0.24)
    static let stroke = Color(red: 0.19, green: 0.31, blue: 0.42)
    static let pale = Color(red: 0.76, green: 0.84, blue: 0.9)
    static let aqua = Color(red: 0.45, green: 0.95, blue: 0.88)
    static let teal = Color(red: 0.13, green: 0.77, blue: 0.82)
}

struct MobileRoot: View {
    #if os(iOS)
    @AppStorage("guard") private var guarded = false
    @Environment(\.scenePhase) private var phase
    @ObservedObject private var shortcuts = ShortcutInbox.shared
    @State private var showingStaff = false
    @State private var keepCustomer = false
    @State private var tool: AppAction?
    @State private var unlocked = false
    @State private var admitted = false
    @State private var authenticating = false
    @State private var lockSettings = false
    @State private var unavailable = false
    @State private var leave = false
    private var w: Words {
        let device = Locale.preferredLanguages.first?.split(separator: "-").first.map(String.init)
        return Words(lang: device == "ar" ? "ar" : device == "en" ? "en" : "ckb")
    }
    private var open: Bool { !guarded || unlocked }

    var body: some View {
        ZStack {
            Palette.night.ignoresSafeArea()
            if admitted {
                accounts
                    .opacity(open && tool == nil ? 1 : 0)
                    .allowsHitTesting(open && tool == nil && phase == .active)
                    .accessibilityHidden(!open || tool != nil || phase != .active)
            }
            if let tool {
                utilities(tool)
            } else if guarded && !unlocked {
                VStack(spacing: 20) {
                    Image(systemName: "lock.shield").font(.largeTitle).foregroundColor(Palette.aqua)
                    Text(w.locked).font(.title2).bold()
                    Button(w.unlock) { authenticate(false) }.buttonStyle(.borderedProminent).disabled(authenticating)
                }
            }
            if phase != .active {
                Palette.night.ignoresSafeArea()
                Image("Brand").resizable().frame(width: 60, height: 60).clipShape(RoundedRectangle(cornerRadius: 14))
            }
        }
        .foregroundColor(.white)
        .onAppear {
            AppAction.install(w)
            activate()
        }
        .onChange(of: phase) { _, new in
            if new == .background && guarded { unlocked = false }
            if new == .active { activate() }
        }
        .onChange(of: shortcuts.pending) { _, _ in
            if shortcuts.pending != nil { activate() }
        }
        .alert(w.leave, isPresented: $leave) {
            Button(w.keep, role: .cancel) {}
            Button(w.back) { showingStaff = false }
        } message: { Text(w.leaveHint) }
        .alert(w.accountLock, isPresented: $lockSettings) {
            Button(w.cancel, role: .cancel) {}
            Button(guarded ? w.switchOff : w.switchOn) { authenticate(true) }
        } message: { Text(w.lockHint) }
        .alert(w.accountLock, isPresented: $unavailable) {
            Button(w.ok, role: .cancel) {}
        } message: { Text(w.noLock) }
    }

    @ViewBuilder private var accounts: some View {
        // No persistent controls or insets added to the site's own layout.
        // Retain the customer's current page while looking at the staff console.
        if !showingStaff || keepCustomer {
            PortalHost(staff: false, lang: w.lang, switchAccount: {
                guard open, tool == nil, !showingStaff, phase == .active else { return }
                keepCustomer = true
                showingStaff = true
            })
            .opacity(showingStaff ? 0 : 1)
            .allowsHitTesting(!showingStaff)
            .accessibilityHidden(showingStaff)
        }
        if showingStaff && (open || staffWasOpen) {
            PortalHost(staff: true, lang: w.lang, switchAccount: requestLeave)
                .onAppear { staffWasOpen = true }
                .onDisappear { staffWasOpen = false }
                .accessibilityAction(.escape) { requestLeave() }
        }
    }
    @State private var staffWasOpen = false
    private func requestLeave() {
        if showingStaff && open && tool == nil && phase == .active { leave = true }
    }

    private func utilities(_ action: AppAction) -> some View {
        VStack(spacing: 0) {
            HStack {
                Button {
                    tool = nil
                    activate()
                } label: { Image(systemName: "xmark").frame(width: 44, height: 44) }
                .accessibilityLabel(w.back)
                Spacer()
                Text(action == .help ? w.help : w.track).font(.headline).bold()
                Spacer()
                Image("Brand").resizable().frame(width: 32, height: 32).clipShape(RoundedRectangle(cornerRadius: 8))
            }
            .padding(.horizontal, 12).frame(minHeight: 50)
            if action == .help { BranchView(w: w) }
            else { TrackView(w: w) }
        }
        .environment(\.layoutDirection, w.rtl ? .rightToLeft : .leftToRight)
        .environment(\.locale, Locale(identifier: w.lang))
        .background(Palette.night)
    }

    private func activate() {
        guard phase == .active else { return }
        if let action = shortcuts.pending {
            shortcuts.pending = nil
            switch action {
            case .track, .help: tool = action
            case .lock: lockSettings = true
            case .staff:
                if admitted && !showingStaff { keepCustomer = true }
                tool = nil
                showingStaff = true
            }
        }
        guard tool == nil else { return }
        if open { admitted = true }
        else if !lockSettings && !unavailable { authenticate(false) }
    }

    private func authenticate(_ setting: Bool) {
        guard !authenticating else { return }
        let context = LAContext()
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) else {
            unavailable = true
            return
        }
        let previous = showingStaff
        authenticating = true
        Task { @MainActor in
            defer { authenticating = false }
            let success = (try? await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: w.lockHint)) == true
            guard success, previous == showingStaff, phase != .background else { return }
            if setting { guarded.toggle() }
            unlocked = true
            if tool == nil { admitted = true }
        }
    }
    #else
    // A compiler without WKWebView cannot render the private website.
    var body: some View { Text("globallcloud.com · WebKit required") }
    #endif
}
