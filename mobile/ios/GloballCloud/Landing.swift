import SwiftUI

struct Brand: View {
    let size: CGFloat
    var body: some View {
        #if os(iOS)
        Image("Brand").resizable().scaledToFit().padding(size / 12)
            .frame(width: size, height: size).background(Color.white)
            .clipShape(RoundedRectangle(cornerRadius: size / 4))
            .accessibilityHidden(true)
        #else
        Text("GC").font(.headline).bold().foregroundColor(Palette.top)
            .frame(width: size, height: size).background(.white).cornerRadius(10)
        #endif
    }
}

struct Landing: View {
    let w: Words
    @Binding var language: String
    let guarded: Bool
    let open: (String) -> Void
    let changeLock: () -> Void

    var body: some View {
        GeometryReader { frame in
            ScrollView {
                VStack(spacing: frame.size.height < 700 ? 12 : 17) {
                    HStack(spacing: 11) {
                        Brand(size: 40)
                        Text("Globall Cloud").font(.title3).bold().minimumScaleFactor(0.78)
                        Spacer()
                        #if os(iOS)
                        Menu {
                            Button("کوردی") { language = "ckb" }
                            Button("العربية") { language = "ar" }
                            Button("English") { language = "en" }
                        } label: { languages }
                        .accessibilityLabel(w.language)
                        #else
                        Button(action: { language = language == "ckb" ? "en" : language == "en" ? "ar" : "ckb" }) {
                            languages
                        }
                        #endif
                    }
                    .environment(\.layoutDirection, .leftToRight)
                    .padding(.bottom, 4)

                    ZStack(alignment: .bottomLeading) {
                        RoundedRectangle(cornerRadius: 24)
                            .fill(LinearGradient(colors: [Palette.stroke, Palette.top], startPoint: .topLeading, endPoint: .bottomTrailing))
                            .frame(height: frame.size.height < 700 ? 155 : 208)
                            #if os(iOS)
                            .overlay {
                                GeometryReader { area in
                                    Image("Freight").resizable().scaledToFill()
                                        .frame(width: area.size.width, height: area.size.height)
                                        .clipped()
                                        .overlay(LinearGradient(colors: [.clear, Palette.night.opacity(0.14), Palette.night.opacity(0.96)], startPoint: .top, endPoint: .bottom))
                                }
                            }
                            #else
                            .overlay(RouteArt(), alignment: .topLeading)
                            #endif
                        VStack(alignment: .leading, spacing: 4) {
                            Text(w.welcome).font(.largeTitle).bold()
                            Text(w.choose).font(.body).bold().fixedSize(horizontal: false, vertical: true)
                        }
                        .padding(19)
                    }
                    .background(Palette.panel)
                    .clipShape(RoundedRectangle(cornerRadius: 24))
                    .overlay(RoundedRectangle(cornerRadius: 24).stroke(Palette.stroke, lineWidth: 1))

                    Button(action: { open("customer") }) {
                        RoleCard(first: true, title: w.customer, note: w.customerInfo)
                    }
                    .buttonStyle(.plain)
                    Button(action: { open("staff") }) {
                        RoleCard(first: false, title: w.staff, note: w.staffInfo)
                    }
                    .buttonStyle(.plain)
                    Button(action: { open("track") }) {
                        HStack(spacing: 9) {
                            #if os(iOS)
                            Image(systemName: "barcode.viewfinder").font(.title2)
                            #endif
                            Text(w.track).font(.headline).bold()
                            Text(w.trackInfo).font(.footnote).foregroundColor(Palette.pale)
                        }.foregroundColor(Palette.aqua).frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .buttonStyle(.plain)

                    HStack(spacing: 10) {
                        Button(action: { open("help") }) { tool(w.help) }
                        Button(action: changeLock) { tool(w.accountLock + " · " + (guarded ? w.isOn : w.isOff)) }
                    }.buttonStyle(.plain)

                    HStack(spacing: 6) {
                        #if os(iOS)
                        Image(systemName: "checkmark.shield")
                        #endif
                        Text("globallcloud.com")
                    }
                    .font(.footnote)
                    .foregroundColor(Palette.pale)
                }
                .padding(.horizontal, 18).padding(.vertical, 16)
                .frame(maxWidth: 544, minHeight: frame.size.height)
                .frame(maxWidth: .infinity)
            }
        }
    }

    var languages: some View {
        HStack(spacing: 7) {
            #if os(iOS)
            Image(systemName: "globe").foregroundColor(Palette.aqua)
            #endif
            Text(language == "ckb" ? "کوردی" : language == "ar" ? "العربية" : "English")
                .font(.subheadline).bold()
        }
        .padding(.horizontal, 13)
        .frame(minHeight: 44)
        .background(Palette.panel).cornerRadius(14)
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(Palette.stroke, lineWidth: 1))
    }

    private func tool(_ title: String) -> some View {
        Text(title).font(.footnote).bold().foregroundColor(Palette.aqua)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 5).padding(.vertical, 6)
            .frame(maxWidth: .infinity, minHeight: 52)
            .background(Palette.panel).cornerRadius(15)
            .overlay(RoundedRectangle(cornerRadius: 15).stroke(Palette.stroke, lineWidth: 1))
    }
}

struct RoleCard: View {
    let first: Bool
    let title: String
    let note: String
    var body: some View {
        HStack(spacing: 14) {
            Group {
                #if os(iOS)
                Image(systemName: first ? "shippingbox" : "person.text.rectangle")
                    .font(.title2).accessibilityHidden(true)
                #else
                Text(first ? "GC" : "ID").font(.headline).bold()
                #endif
            }
            .frame(width: 48, height: 48)
            .background(first ? Color.white.opacity(0.25) : Palette.stroke)
            .foregroundColor(first ? Palette.night : Palette.aqua).cornerRadius(15)
            VStack(alignment: .leading, spacing: 5) {
                Text(title).font(.title3).bold()
                Text(note).font(.subheadline).foregroundColor(first ? Palette.top : Palette.pale)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
            #if os(iOS)
            Image(systemName: "chevron.forward").font(.subheadline).accessibilityHidden(true)
            #endif
        }
        .padding(17)
        .frame(maxWidth: .infinity, minHeight: 92)
        .foregroundColor(first ? Palette.night : Color.white)
        .background(LinearGradient(colors: first ? [Palette.teal, Palette.aqua] : [Palette.panel, Palette.top],
                                   startPoint: .topLeading, endPoint: .bottomTrailing))
        .cornerRadius(20)
        .overlay(RoundedRectangle(cornerRadius: 20).stroke(first ? Palette.aqua : Palette.stroke, lineWidth: 1))
    }
}

#if !os(iOS)
/// The compiler preview does not load Xcode asset catalogs.
private struct RouteArt: View {
    var body: some View {
        GeometryReader { area in
            let span = area.size.width
            let height = area.size.height * 0.48
            ZStack {
                Path { route in
                    route.move(to: CGPoint(x: span * 0.13, y: height * 0.57))
                    route.addQuadCurve(to: CGPoint(x: span * 0.87, y: height * 0.57),
                                       control: CGPoint(x: span * 0.5, y: 0))
                }
                .stroke(Palette.aqua.opacity(0.7), style: StrokeStyle(lineWidth: 2, dash: [5,5]))
                Circle().fill(Palette.aqua).frame(width: 10,height: 10).position(x: span * 0.13, y: height * 0.57)
                Circle().fill(Palette.aqua).frame(width: 10,height: 10).position(x: span * 0.87, y: height * 0.57)
                Text("DXB").font(.caption).bold().position(x: span * 0.13, y: height * 0.82)
                Text("EBL").font(.caption).bold().position(x: span * 0.87, y: height * 0.82)
                Text("✈︎").font(.largeTitle).foregroundColor(Palette.aqua).position(x: span / 2, y: height * 0.29)
            }.allowsHitTesting(false)
        }
    }
}
#endif
