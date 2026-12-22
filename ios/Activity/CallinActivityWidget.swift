import ActivityKit
import SwiftUI
import WidgetKit

@main
struct CallinActivityBundle: WidgetBundle {
    var body: some Widget {
        CallinCallActivity()
    }
}

private let ink = Color(red: 0.043, green: 0.090, blue: 0.212)
private let gold = Color(red: 0.91, green: 0.72, blue: 0.29)

struct CallinCallActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: CallActivityAttributes.self) { context in
            HStack(spacing: 12) {
                Image(systemName: context.state.onCall ? "phone.fill" : "phone.arrow.up.right.fill")
                    .font(.title2)
                    .foregroundColor(context.state.onCall ? .green : gold)
                VStack(alignment: .leading, spacing: 2) {
                    Text(context.state.title)
                        .font(.headline)
                        .foregroundColor(.white)
                        .lineLimit(1)
                    Text(context.state.detail)
                        .font(.subheadline)
                        .foregroundColor(.gray)
                        .lineLimit(1)
                }
                Spacer(minLength: 8)
                if let start = context.state.started {
                    Text(start, style: .timer)
                        .font(.title3.monospacedDigit())
                        .foregroundColor(.white)
                        .multilineTextAlignment(.trailing)
                        .frame(maxWidth: 80, alignment: .trailing)
                }
            }
            .padding(16)
            .activityBackgroundTint(ink)
            .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Image(systemName: "phone.fill")
                        .foregroundColor(context.state.onCall ? .green : gold)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    if let start = context.state.started {
                        Text(start, style: .timer)
                            .font(.body.monospacedDigit())
                            .multilineTextAlignment(.trailing)
                            .frame(maxWidth: 70)
                    }
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(spacing: 2) {
                        Text(context.state.title).font(.headline).lineLimit(1)
                        Text(context.state.detail).font(.caption).foregroundColor(.gray).lineLimit(1)
                    }
                }
            } compactLeading: {
                Image(systemName: "phone.fill")
                    .foregroundColor(context.state.onCall ? .green : gold)
            } compactTrailing: {
                if let start = context.state.started {
                    Text(start, style: .timer)
                        .font(.caption.monospacedDigit())
                        .frame(maxWidth: 44)
                } else {
                    Text("…")
                }
            } minimal: {
                Image(systemName: "phone.fill")
                    .foregroundColor(context.state.onCall ? .green : gold)
            }
        }
    }
}
