import ActivityKit
import Foundation

@available(iOS 16.1, *)
struct CallActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var title: String
        var detail: String
        var started: Date?
        var onCall: Bool
    }
}
