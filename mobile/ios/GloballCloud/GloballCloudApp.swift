import SwiftUI
#if os(iOS)
import LocalAuthentication
#endif

@main
struct GloballCloudApp: App {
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
    @AppStorage("language") private var language = "ckb"
    @AppStorage("guard") private var guarded = false
    @Environment(\.scenePhase) private var phase
    @State private var unlocked = false
    @State private var authenticating = false
    @State private var lockSettings = false
    @State private var unavailable = false
    @State private var leave = false
    #else
    @State private var language = "ckb"
    @State private var guarded = false
    #endif
    @State private var section = "home"

    private var w: Words { Words(lang: language) }
    private var account: Bool { section == "customer" || section == "staff" }

    private func open(_ page: String) {
        #if os(iOS)
        alreadyLoaded = false
        unlocked = !guarded
        #endif
        section = page
        #if os(iOS)
        if guarded && (page == "customer" || page == "staff") { authenticate(false) }
        #endif
    }
    private func closePage() {
        #if os(iOS)
        if account && (unlocked || !guarded) { leave = true; return }
        #endif
        open("home")
    }
    private func changeLock() {
        #if os(iOS)
        lockSettings = true
        #else
        section = "guard"
        #endif
    }

    var body: some View {
        ZStack {
            LinearGradient(colors: [Palette.top, Palette.night, Palette.night],
                           startPoint: .topLeading, endPoint: .bottomTrailing).ignoresSafeArea()
            content
            #if os(iOS)
            if phase != .active && (account || section == "track") {
                Palette.night.ignoresSafeArea()
                Image("Brand").resizable().frame(width: 60, height: 60).clipShape(RoundedRectangle(cornerRadius: 14))
            }
            #endif
        }
        .foregroundColor(.white)
        .environment(\.layoutDirection, w.rtl ? .rightToLeft : .leftToRight)
        #if os(iOS)
        .environment(\.locale, Locale(identifier: w.lang))
        .preferredColorScheme(.dark)
        .onChange(of: phase) { _, new in
            if new == .background && guarded && account {
                unlocked = false
            }
        }
        .alert(w.leave, isPresented: $leave) {
            Button(w.keep, role: .cancel) {}
            Button(w.home) { open("home") }
        } message: { Text(w.leaveHint) }
        .alert(w.accountLock, isPresented: $lockSettings) {
            Button(w.cancel, role: .cancel) {}
            Button(guarded ? w.switchOff : w.switchOn) { authenticate(true) }
        } message: { Text(w.lockHint) }
        .alert(w.accountLock, isPresented: $unavailable) {
            Button(w.ok, role: .cancel) {}
        } message: { Text(w.noLock) }
        #endif
    }

    @ViewBuilder private var content: some View {
        if section == "home" {
            Landing(w: w, language: $language, guarded: guarded, open: open, changeLock: changeLock)
        } else {
            VStack(spacing: 0) {
                HStack {
                    Button(action: closePage) {
                        #if os(iOS)
                        Image(systemName: "xmark").frame(width: 44, height: 44)
                        #else
                        Text(w.back).bold().padding(10)
                        #endif
                    }
                    .accessibilityLabel(w.back)
                    Spacer()
                    Text(section == "help" ? w.help : section == "track" ? w.track : section == "customer" ? w.customer : section == "staff" ? w.staff : w.accountLock)
                        .font(.headline).bold()
                    Spacer()
                    Brand(size: 32)
                }
                .padding(.horizontal, 12)
                .frame(minHeight: 50)
                if section == "help" {
                    BranchView(w: w)
                } else if section == "track" {
                    TrackView(w: w)
                } else {
                    #if os(iOS)
                    ZStack {
                        if unlocked || !guarded || alreadyLoaded {
                            PortalHost(staff: section == "staff", lang: w.lang, home: { open("home") })
                                .id(section)
                                .onAppear { alreadyLoaded = true }
                                .onDisappear { alreadyLoaded = false }
                                .opacity(unlocked || !guarded ? 1 : 0)
                                .allowsHitTesting(unlocked || !guarded)
                                .accessibilityHidden(guarded && !unlocked)
                        }
                        if guarded && !unlocked {
                            Palette.night
                            VStack(spacing: 20) {
                                Image(systemName: "lock.shield").font(.largeTitle).foregroundColor(Palette.aqua)
                                Text(w.locked).font(.title2).bold()
                                Button(w.unlock) { authenticate(false) }.buttonStyle(.borderedProminent).disabled(authenticating)
                                Button(w.home) { open("home") }
                            }
                        }
                    }
                    #else
                    Spacer()
                    VStack(spacing: 16) {
                        Brand(size: 56)
                        Text("Globall Cloud").font(.title2).bold()
                        Text(section == "guard" ? w.lockHint : section == "staff" ? w.staffInfo : w.customerInfo)
                            .multilineTextAlignment(.center)
                        Text(section == "guard" ? "iPhone · Face ID / Touch ID" : section == "staff" ? "globallcloud.com/staff" : "globallcloud.com")
                            .foregroundColor(Palette.aqua)
                        Button(w.home) { open("home") }.buttonStyle(.borderedProminent)
                    }.padding(24)
                    Spacer()
                    #endif
                }
            }
        }
    }

    #if os(iOS)
    @State private var alreadyLoaded = false

    private func authenticate(_ setting: Bool) {
        guard !authenticating else { return }
        let context = LAContext()
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) else {
            unavailable = true
            return
        }
        let savedSection = section
        authenticating = true
        Task { @MainActor in
            defer { authenticating = false }
            let success = (try? await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: w.lockHint)) == true
            guard success, savedSection == section, phase != .background else { return }
            if setting { guarded.toggle() }
            else { unlocked = true }
        }
    }
    #endif
}
