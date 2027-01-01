// These checks have no network access and accept only fixed test cases.
#if os(macOS)
import Foundation
#endif

struct ProgressChecks {
    static func run() -> String {
        var cases = 0
        for language in ["ckb", "ar", "en"] {
            let w = Words(lang: language)
            func check(_ key: String, _ index: Int, _ dated: Bool, _ step: Int, _ label: String) {
                let state = DeliveryProgress(key: key, index: index, hasDeliveryDate: dated)
                precondition(state.step == step && state.label(w) == label, key)
                cases += 1
            }
            for old in ["pending", "registered", "received_origin", "in_transit", "customs",
                        "at_transit_hub", "arrived", "out_for_delivery"] {
                check(old, 5, false, 3, w.delivered)
                check(old, 2, true, 3, w.delivered)
            }
            check("completed", 0, false, 3, w.delivered)
            check("delivered", 1, false, 3, w.delivered)
            check("cancelled", 5, true, -1, w.cancelled)
            check("canceled", 3, false, -1, w.cancelled)
            check("in_transit", 6, false, 3, w.delivered)
            check("stored", 0, false, 0, w.origin)
            check("pending", 0, false, 0, w.registered)
            check("customs", 3, false, 1, w.customs)
            check("out_for_delivery", 4, false, 2, w.courier)
            check("", 0, false, -2, w.noUpdate)
            check("", 4, false, 2, w.arrived)
        }
        return "Passed " + String(cases) + " delivery checks"
    }
}

#if os(macOS)
@main
struct ProgressTestRunner {
    static func main() throws {
        print(ProgressChecks.run())
        for (json, expected) in [
            (#"{"delivered":"2026-12-30T14:32:00Z"}"#, true),
            (#"{"delivered":null}"#, false), (#"{"delivered":"  "}"#, false),
            (#"{"received":"2026-12-01"}"#, false), ("[]", false)
        ] {
            let dates = try JSONDecoder().decode(DeliveryDates.self, from: Data(json.utf8))
            precondition(dates.hasDeliveryDate == expected)
        }
        print("Passed 5 delivery date checks")
    }
}
#endif
