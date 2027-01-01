import SwiftUI
#if os(iOS)
import UIKit
#endif

struct BranchView: View {
    let w: Words
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Text(w.localTime).foregroundColor(Palette.pale).font(.subheadline)
                BranchCard(w: w, place: w.erbil, address: w.erbilAddress, days: w.erbilDays,
                           time: "09:00–17:00", map: "https://maps.app.goo.gl/voDBiX3PwevoDjWJ8",
                           numbers: ["+964 751 727 1686", "+964 750 429 1341", "+964 750 768 1884"])
                BranchCard(w: w, place: w.dubai, address: "Global Cloud – GCX Point Cargo & Shipping LLC\nAl Mulla Warehouses, Warehouse B-24\nStreet 5th, Al Qusais Industrial Area 1\nDubai, United Arab Emirates",
                           days: w.dubaiDays, time: "10:30–19:30", map: "https://maps.app.goo.gl/vbaY2AGZgQGQ3XNR9",
                           numbers: ["+971 50 720 6201", "+971 50 451 1341"])
                #if os(iOS)
                Link(w.support, destination: URL(string: "https://wa.me/9647507577137")!)
                    .frame(maxWidth: .infinity, minHeight: 48).background(Palette.aqua).foregroundStyle(Palette.night)
                    .clipShape(RoundedRectangle(cornerRadius: 14))
                Link(w.privacy, destination: URL(string: "https://globallcloud.com/app/privacy/#" + w.lang)!)
                    .frame(maxWidth: .infinity, minHeight: 44)
                Link(w.deleteAccount, destination: URL(string: "https://globallcloud.com/app/delete/#" + w.lang)!)
                    .frame(maxWidth: .infinity, minHeight: 44)
                #endif
            }.padding(18).frame(maxWidth: 540)
        }.frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

struct BranchCard: View {
    let w: Words
    let place: String
    let address: String
    let days: String
    let time: String
    let map: String
    let numbers: [String]
    @State private var copied = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(place).font(.title2).bold()
            Text(days + " · " + time).font(.subheadline).bold().foregroundColor(Palette.aqua)
            Text(address).foregroundColor(Palette.pale).fixedSize(horizontal: false, vertical: true)
            ForEach(numbers, id: \.self) { number in
                #if os(iOS)
                Link(destination: URL(string: "tel:" + number.replacingOccurrences(of: " ", with: ""))!) {
                    Label(number, systemImage: "phone")
                        .environment(\.layoutDirection, .leftToRight)
                        .frame(minHeight: 44).foregroundStyle(Palette.aqua)
                }
                #else
                Text(number).foregroundColor(Palette.aqua).frame(minHeight: 38)
                #endif
            }
            #if os(iOS)
            HStack(spacing: 12) {
                Link(w.maps, destination: URL(string: map)!)
                    .frame(maxWidth: .infinity, minHeight: 48).background(Palette.aqua)
                    .foregroundStyle(Palette.night).clipShape(RoundedRectangle(cornerRadius: 13))
                Button(copied ? w.copied : w.copy) {
                    UIPasteboard.general.string = address
                    copied = true
                }.frame(maxWidth: .infinity, minHeight: 48).background(Palette.top)
                    .clipShape(RoundedRectangle(cornerRadius: 13))
            }.font(.subheadline.bold())
            #endif
        }
        .padding(18).frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.panel).cornerRadius(20)
        .overlay(RoundedRectangle(cornerRadius: 20).stroke(Palette.stroke, lineWidth: 1))
    }
}
