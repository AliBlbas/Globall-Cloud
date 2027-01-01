import SwiftUI
#if os(iOS)
import Foundation
#endif

struct TrackView: View {
    let w: Words
    @State private var input = ""
    @State private var note = ""
    @State private var loading = false
    #if os(iOS)
    @State private var scanner = false
    @State private var request: Task<Void,Never>?
    @State private var result: Parcel?
    @State private var generation = 0
    @FocusState private var typing: Bool
    #endif

    var body: some View {
        ScrollView {
            VStack(spacing: 15) {
                VStack(alignment: .leading, spacing: 13) {
                    Text(w.number).font(.title2).bold()
                    Text(w.lookupHint).foregroundColor(Palette.pale)
                        .fixedSize(horizontal: false, vertical: true)
                    TextField("GC-2027-…", text: $input)
                        #if os(iOS)
                        .environment(\.layoutDirection, .leftToRight)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled().submitLabel(.search)
                        .focused($typing).onSubmit { lookup() }
                        .onChange(of: input) { _, _ in cancel(); note = "" }
                        #endif
                        .accessibilityLabel(w.number)
                        .padding(14).frame(minHeight: 52).background(Palette.night).cornerRadius(14)
                        .overlay(RoundedRectangle(cornerRadius: 14).stroke(Palette.stroke, lineWidth: 1))
                    #if os(iOS)
                    Button(action: { typing = false; scanner = true }) {
                        Label(w.camera, systemImage: "barcode.viewfinder").font(.headline)
                            .frame(maxWidth: .infinity, minHeight: 50)
                            .background(Palette.top).foregroundColor(Palette.aqua).cornerRadius(14)
                    }
                    #endif
                    Button(action: lookup) {
                        Text(loading ? w.searching : w.search).font(.headline)
                            .frame(maxWidth: .infinity, minHeight: 50)
                            .background(Palette.aqua).foregroundColor(Palette.night).cornerRadius(14)
                    }.disabled(loading)
                    if !note.isEmpty { Text(note).foregroundColor(Palette.pale).fixedSize(horizontal: false, vertical: true) }
                }
                .padding(18).frame(maxWidth: .infinity, alignment: .leading)
                .background(Palette.panel).cornerRadius(20)
                .overlay(RoundedRectangle(cornerRadius: 20).stroke(Palette.stroke, lineWidth: 1))
                #if os(iOS)
                if let result { TrackingCard(w: w, parcel: result) }
                #endif
            }.padding(18).frame(maxWidth: 540)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        #if os(iOS)
        .onDisappear { cancel() }
        .fullScreenCover(isPresented: $scanner) {
            BarcodeSheet(w: w) { raw in
                scanner = false
                guard let raw else { return }
                guard let proposed = Parcel.code(raw) else { note = w.checkCode; return }
                input = proposed
                DispatchQueue.main.async { note = w.scanReview }
            }
        }
        #endif
    }

    private func lookup() {
        #if os(iOS)
        guard !loading else { return }
        typing = false
        cancel()
        guard let code = Parcel.code(input) else { note = w.checkCode; return }
        if code.range(of: #"^GC-?[0-9]{1,6}$"#, options: [.regularExpression,.caseInsensitive]) != nil {
            note = w.needLogin
            return
        }
        note = ""
        loading = true
        let epoch = generation
        request = Task { @MainActor in
            do {
                let (response,status) = try await Parcel.lookup(code)
                guard !Task.isCancelled && generation == epoch else { return }
                loading = false
                if let response { result = response }
                else {
                    switch status {
                    case 404: note = w.notFound
                    case 401: note = w.needLogin
                    case 400: note = w.checkCode
                    case 429: note = w.tooMany
                    default: note = w.networkHint
                    }
                }
            } catch {
                guard !Task.isCancelled && generation == epoch else { return }
                loading = false
                note = w.networkHint
            }
        }
        #else
        // The offline SwiftUI preview never sends a tracking number.
        note = input.isEmpty ? w.checkCode : w.network
        #endif
    }
    #if os(iOS)
    private func cancel() {
        request?.cancel()
        generation += 1
        loading = false
        result = nil
    }
    #endif
}

#if os(iOS)
private struct Parcel: Decodable {
    let id: String?
    let tracking_id: String?
    let current_location_label: String?
    let current_step_index: Int?
    let status: String?
    let eta: String?

    static func code(_ raw: String) -> String? {
        guard raw.count <= 1024 else { return nil }
        var value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if value.lowercased().hasPrefix("https://") {
            guard let c = URLComponents(string: value),
                  ["globallcloud.com","www.globallcloud.com"].contains(c.host?.lowercased() ?? ""),
                  c.user == nil, c.password == nil, c.port == nil || c.port == 443,
                  ["","/"].contains(c.path) else { return nil }
            let keys = (c.queryItems ?? []).filter { ["id","track","tracking"].contains($0.name) }
            guard keys.count == 1, let number = keys.first?.value else { return nil }
            value = number.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        let cleaned = String(value.map { char -> Character in
            if let n = char.wholeNumberValue, (0...9).contains(n) { return Character(String(n)) }
            return char
        })
        return cleaned.range(of: #"^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$"#, options: .regularExpression) == nil ? nil : cleaned
    }

    static func lookup(_ number: String) async throws -> (Parcel?,Int) {
        var url = URLComponents(string: TrackingService.endpoint)!
        url.queryItems = [URLQueryItem(name: "id", value: number)]
        var request = URLRequest(url: url.url!, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 14)
        request.setValue(TrackingService.publicKey, forHTTPHeaderField: "apikey")
        request.setValue("no-store", forHTTPHeaderField: "Cache-Control")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        let service = URLSession(configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)
        defer { service.invalidateAndCancel() }
        let (bytes, response) = try await service.bytes(for: request)
        guard let http = response as? HTTPURLResponse else { return (nil,0) }
        guard http.statusCode == 200 else { return (nil,http.statusCode) }
        var data = Data()
        for try await byte in bytes {
            if data.count >= 1_048_576 { return (nil,0) }
            data.append(byte)
        }
        struct Envelope: Decodable { let shipment: Parcel }
        let parcel = try JSONDecoder().decode(Envelope.self, from: data).shipment
        guard [parcel.id,parcel.tracking_id].compactMap({$0?.lowercased()}).contains(number.lowercased()) else {
            return (nil,404)
        }
        return (parcel,200)
    }
    private var key: String { (status ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }
    var progress: Int {
        let index = current_step_index ?? 0
        if ["cancelled","canceled"].contains(key) { return -1 }
        if ["delivered","completed"].contains(key) { return 3 }
        if ["pending","created","booked","received_origin","received","at_warehouse","stored","verified","ready"].contains(key) { return 0 }
        if ["in_transit","departed","picked_up","at_transit_hub","arrived_hub","customs"].contains(key) { return 1 }
        if ["out_for_delivery","arrived"].contains(key) { return 2 }
        switch index {
        case 5: return 3
        case 4: return 2
        case 1...3: return 1
        default: return -2
        }
    }
    func label(_ w: Words) -> String {
        switch key {
        case "pending","created","booked": return w.registered
        case "customs": return w.customs
        case "at_transit_hub","arrived_hub": return w.transitHub
        case "out_for_delivery": return w.courier
        default:
            let step = progress
            if step == -1 { return w.cancelled }
            if step < 0 { return w.noUpdate }
            return [w.origin,w.onWay,w.arrived,w.delivered][step]
        }
    }
}

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

private struct TrackingCard: View {
    let w: Words
    let parcel: Parcel
    var body: some View {
        let step = parcel.progress
        let code = parcel.tracking_id ?? parcel.id ?? ""
        VStack(alignment: .leading, spacing: 12) {
            Text(w.status).font(.subheadline).foregroundColor(Palette.pale)
            Text(parcel.label(w))
                .font(.title2.bold()).foregroundColor(Palette.aqua)
            if step >= 0 {
                HStack(spacing: 5) {
                    ForEach(0..<4) { i in
                        Capsule().fill(i <= step ? Palette.aqua : Palette.stroke).frame(height: 6)
                    }
                }.accessibilityHidden(true)
            }
            Text(w.location + " · " + (parcel.current_location_label ?? w.unknown))
            if let eta = parcel.eta, eta.count >= 10, step >= 0 && step < 3 {
                Text(w.eta + " · " + String(eta.prefix(10)))
            }
            if !code.isEmpty {
                Text(w.verify).font(.footnote).foregroundStyle(Palette.pale)
                ShareLink(item: "Globall Cloud\n" + w.number + " · " + code + "\nhttps://globallcloud.com/#track") {
                    Label(w.share, systemImage: "square.and.arrow.up").frame(minHeight: 44)
                }
            }
        }.padding(18).frame(maxWidth: .infinity, alignment: .leading)
            .background(Palette.panel).cornerRadius(20)
    }
}
#endif
