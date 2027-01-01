// The delivery-proof workflow may leave the previous status in place.
// Match public-track's completion signals before reading that old status.
struct DeliveryDates: Decodable {
    let hasDeliveryDate: Bool

    private enum Keys: String, CodingKey { case delivered }

    init(from decoder: Decoder) throws {
        // Other keys, null dates and legacy non-object values are harmless.
        let stamp = try? decoder.container(keyedBy: Keys.self).decode(String.self, forKey: .delivered)
        hasDeliveryDate = stamp?.contains(where: { !$0.isWhitespace }) == true
    }
}

struct DeliveryProgress {
    let key: String
    let index: Int
    let hasDeliveryDate: Bool

    var step: Int {
        if ["cancelled","canceled"].contains(key) { return -1 }
        if index >= 5 || hasDeliveryDate || ["delivered","completed"].contains(key) { return 3 }
        if ["pending","created","booked","received_origin","received","at_warehouse","stored","verified","ready"].contains(key) { return 0 }
        if ["in_transit","departed","picked_up","at_transit_hub","arrived_hub","customs"].contains(key) { return 1 }
        if ["out_for_delivery","arrived"].contains(key) { return 2 }
        switch index {
        case 4: return 2
        case 1...3: return 1
        default: return -2
        }
    }

    func label(_ w: Words) -> String {
        let stage = step
        if stage == -1 { return w.cancelled }
        if stage < 0 { return w.noUpdate }
        if stage == 3 { return w.delivered }
        switch key {
        case "pending","created","booked": return w.registered
        case "customs": return w.customs
        case "at_transit_hub","arrived_hub": return w.transitHub
        case "out_for_delivery": return w.courier
        default: return [w.origin,w.onWay,w.arrived][stage]
        }
    }
}
