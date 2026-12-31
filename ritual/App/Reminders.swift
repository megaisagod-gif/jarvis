import SwiftUI
import UserNotifications

/// Notifications on this device. Each device has its own switch, so the same one doesn't ring three times.
@MainActor
enum Reminders {
    private static let onKey = "reminders.on", timesKey = "reminders.times"
    private static let center = UNUserNotificationCenter.current()
    private static let listener = Listener()

    static var isOn: Bool { UserDefaults.standard.bool(forKey: onKey) }

    static var times: ReminderTimes {
        get {
            UserDefaults.standard.data(forKey: timesKey)
                .flatMap { try? JSONDecoder().decode(ReminderTimes.self, from: $0) } ?? ReminderTimes()
        }
        set { UserDefaults.standard.set(try? JSONEncoder().encode(newValue), forKey: timesKey) }
    }

    /// Must run at launch, before a tapped notification is delivered.
    static func prepare() {
        center.delegate = listener
        let actions = Mood.allCases.reversed().map { mood in
            UNNotificationAction(identifier: "mood.\(mood.rawValue)", title: mood.name, options: [],
                                 icon: UNNotificationActionIcon(systemImageName: mood.symbol))
        }
        center.setNotificationCategories([UNNotificationCategory(identifier: "mood", actions: actions, intentIdentifiers: [])])
    }

    /// False if the user said no to notifications.
    static func turnOn() async -> Bool {
        let allowed = (try? await center.requestAuthorization(options: [.alert, .sound])) ?? false
        UserDefaults.standard.set(allowed, forKey: onKey)
        await reschedule(Store.shared.data)
        return allowed
    }

    static func turnOff() async {
        UserDefaults.standard.set(false, forKey: onKey)
        await reschedule(Store.shared.data)
    }

    static func reschedule(_ data: AppData) async {
        center.removeAllPendingNotificationRequests()
        guard isOn else { return }
        let calendar = Calendar.current
        for r in ReminderPlan.make(data: data, now: .now, times: times) {
            let content = UNMutableNotificationContent()
            content.title = r.title
            content.body = r.body
            content.sound = .default
            if r.kind == .mood { content.categoryIdentifier = "mood" }
            let parts = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second], from: r.date)
            let trigger = UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)
            try? await center.add(UNNotificationRequest(identifier: r.id, content: content, trigger: trigger))
        }
    }

    private final class Listener: NSObject, UNUserNotificationCenterDelegate {
        func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
            let action = response.actionIdentifier
            guard action.hasPrefix("mood."), let value = Int(action.dropFirst(5)), let mood = Mood(rawValue: value) else { return }
            await MainActor.run {
                Store.shared.change { $0.addMood(mood, now: .now) }
                Store.shared.flush()
            }
        }

        func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
            [.banner, .sound]
        }
    }
}
