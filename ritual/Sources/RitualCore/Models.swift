import Foundation

/// Something that syncs between devices. The newest edit wins.
protocol Record: Codable, Equatable, Identifiable where ID == String {
    var id: String { get }
    var updatedAt: Date { get }
    func merged(with other: Self) -> Self
}

extension Record {
    func merged(with other: Self) -> Self { other.updatedAt > updatedAt ? other : self }
}

struct Habit: Record {
    var id: String
    var name: String
    var symbol: String
    /// Minutes after midnight.
    var minute: Int
    /// 1 = Sunday … 7 = Saturday.
    var weekdays: [Int]
    var xp: Int
    var isBasic: Bool
    var createdDay: Day
    /// The first day it no longer counts.
    var archivedDay: Day?
    var updatedAt: Date

    static let everyDay = [1, 2, 3, 4, 5, 6, 7]

    func isActive(on day: Day) -> Bool {
        guard createdDay <= day, weekdays.contains(day.weekday) else { return false }
        guard let archivedDay else { return true }
        return day < archivedDay
    }

    /// Each device creates the basic tasks on its own first launch; the earliest one is the real start.
    func merged(with other: Habit) -> Habit {
        var winner = other.updatedAt > updatedAt ? other : self
        winner.createdDay = min(createdDay, other.createdDay)
        return winner
    }
}

struct Completion: Record {
    var habitID: String
    var day: Day
    var done: Bool
    /// The XP earned, fixed at the time, so later edits don't rewrite the past.
    var xp: Int
    var updatedAt: Date

    var id: String { Completion.id(habitID, day) }
    static func id(_ habitID: String, _ day: Day) -> String { "\(habitID)|\(day.key)" }
}

struct Reward: Record {
    var id: String
    var name: String
    var symbol: String
    var cost: Int
    /// Time limit; nil means none.
    var minutes: Int?
    var isArchived = false
    var updatedAt: Date
}

struct Purchase: Record {
    var id: String
    var rewardName: String
    var symbol: String
    var cost: Int
    var date: Date
    /// When the time limit runs out.
    var endsAt: Date?
    var updatedAt: Date
}

/// A missed day bought back with XP.
struct Repair: Record {
    var day: Day
    var cost: Int
    var updatedAt: Date
    var id: String { String(day.key) }
}

struct Expense: Record {
    enum Source: String, Codable, CaseIterable { case card, cash }

    var id: String
    /// In the smallest unit (bani, cents).
    var minor: Int
    var currency: String
    var title: String
    var source: Source
    var date: Date
    var isDeleted = false
    var updatedAt: Date
}

struct ActivityDay: Record {
    var day: Day
    var steps: Int
    var energy: Int?
    var exercise: Int?
    var score: Int
    var updatedAt: Date
    var id: String { String(day.key) }
}

struct Profile: Codable, Equatable {
    enum Voice: String, Codable, CaseIterable { case feminine, masculine }

    var name = ""
    var voice = Voice.feminine
    var currency = "RON"
    var look = Look()
    /// Monthly budget in the smallest unit of `currency`.
    var budget: Int?
    var updatedAt = Date(timeIntervalSinceReferenceDate: 0)
}

/// Everything the app knows. Saved as one JSON file and merged between devices.
struct AppData: Codable, Equatable {
    var habits: [String: Habit] = [:]
    var completions: [String: Completion] = [:]
    var rewards: [String: Reward] = [:]
    var purchases: [String: Purchase] = [:]
    var repairs: [String: Repair] = [:]
    var expenses: [String: Expense] = [:]
    var activity: [String: ActivityDay] = [:]
    var fears: [String: Fear] = [:]
    var dares: [String: Dare] = [:]
    var moods: [String: MoodEntry] = [:]
    var sleep: [String: SleepNight] = [:]
    var profile = Profile()

    func merged(with other: AppData) -> AppData {
        var r = self
        r.habits = Self.merge(habits, other.habits)
        r.completions = Self.merge(completions, other.completions)
        r.rewards = Self.merge(rewards, other.rewards)
        r.purchases = Self.merge(purchases, other.purchases)
        r.repairs = Self.merge(repairs, other.repairs)
        r.expenses = Self.merge(expenses, other.expenses)
        r.activity = Self.merge(activity, other.activity)
        r.fears = Self.merge(fears, other.fears)
        r.dares = Self.merge(dares, other.dares)
        r.moods = Self.merge(moods, other.moods)
        r.sleep = Self.merge(sleep, other.sleep)
        if other.profile.updatedAt > profile.updatedAt { r.profile = other.profile }
        return r
    }

    private static func merge<R: Record>(_ a: [String: R], _ b: [String: R]) -> [String: R] {
        a.merging(b) { $0.merged(with: $1) }
    }
}
