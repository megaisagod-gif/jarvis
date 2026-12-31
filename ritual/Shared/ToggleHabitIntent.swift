#if os(iOS) || os(macOS)
import AppIntents
import WidgetKit

/// Ticks a task straight from a widget.
struct ToggleHabitIntent: AppIntent {
    static let title: LocalizedStringResource = "Bifează un task"
    static let isDiscoverable = false

    @Parameter(title: "Task") var habitID: String

    init() {}
    init(habitID: String) { self.habitID = habitID }

    func perform() async throws -> some IntentResult {
        let id = habitID
        try await Disk.shared.update { data in
            let now = Date.now
            if let habit = data.habits[id] { data.toggle(habit, on: Day(now), now: now) }
        }
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}
#endif
