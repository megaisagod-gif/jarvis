import Foundation

enum Mood: Int, Codable, CaseIterable, Identifiable {
    case hard = 1, meh, good, great
    var id: Int { rawValue }

    var name: String {
        switch self {
        case .hard: "Greu"
        case .meh: "Așa și-așa"
        case .good: "Bine"
        case .great: "Super"
        }
    }

    var symbol: String {
        switch self {
        case .hard: "cloud.rain.fill"
        case .meh: "cloud.fill"
        case .good: "cloud.sun.fill"
        case .great: "sun.max.fill"
        }
    }

    func reply(_ voice: Profile.Voice) -> String {
        let proud = voice == .feminine ? "mândră" : "mândru"
        switch self {
        case .hard: return "Îmi pare rău că e greu. Sunt \(proud) de tine că ai spus-o."
        case .meh: return "E în regulă. Un pas mic e destul azi."
        case .good: return "Mă bucur. Ține-o tot așa."
        case .great: return "Asta vreau să aud. Sunt \(proud) de tine."
        }
    }
}

struct MoodEntry: Record {
    var id: String
    var mood: Mood
    var date: Date
    var updatedAt: Date { date }
}

/// Last night's sleep, filed under the morning it ended.
struct SleepNight: Record {
    var day: Day
    var asleepMinutes: Int
    var awakeMinutes: Int?
    var updatedAt: Date
    var id: String { String(day.key) }
}

extension SleepNight {
    /// Phone and watch often record the same night twice, so overlapping pieces count once.
    init(day: Day, asleep: [DateInterval], awake: [DateInterval], now: Date) {
        let slept = Self.minutes(asleep)
        self.init(day: day, asleepMinutes: slept,
                  awakeMinutes: awake.isEmpty ? nil : Self.minutes(asleep + awake) - slept, updatedAt: now)
    }

    static func minutes(_ pieces: [DateInterval]) -> Int {
        var total = 0.0, end = Date.distantPast
        for p in pieces.sorted(by: { $0.start < $1.start }) where p.end > end {
            total += p.end.timeIntervalSince(max(p.start, end))
            end = p.end
        }
        return Int((total / 60).rounded())
    }
}

struct Readiness: Equatable {
    var score: Int
    var asleepMinutes: Int
    var morningDone: Int
    var morningTotal: Int

    var message: String {
        switch score {
        case 80...: "Ești gata de orice. Fă azi lucrul greu."
        case 60..<80: "Ai energie bună. Folosește dimineața."
        case 40..<60: "Merge, dar ia-o treptat."
        default: "Corpul tău cere odihnă. Fii blând cu tine azi."
        }
    }
}

struct Level: Equatable {
    var number: Int
    /// 0…1 towards the next one.
    var progress: Double
    var missingXP: Int

    static let titles = ["Început", "Trezire", "Ritm", "Curaj", "Echilibru", "Forță", "Claritate", "Măiestrie", "Legendă"]
    var title: String { Self.titles[min(number - 1, Self.titles.count - 1)] }

    /// Level n starts at 50·n·(n−1) XP: 0, 100, 300, 600, 1000…
    init(earned: Int) {
        func start(_ n: Int) -> Int { 50 * n * (n - 1) }
        var n = 1
        while start(n + 1) <= earned { n += 1 }
        number = n
        progress = Double(max(0, earned - start(n))) / Double(start(n + 1) - start(n))
        missingXP = start(n + 1) - max(0, earned)
    }
}

struct Badge: Identifiable, Equatable {
    var id: String
    var name: String
    var detail: String
    var symbol: String
    var isEarned: Bool
}

struct WeekRecap: Equatable {
    var days: [Day]
    var tasksDone = 0
    var tasksDue = 0
    var perfectDays = 0
    var dares = 0
    var xp = 0
    var activity: Int?
    var readiness: Int?
    var mood: Double?
    var spent: [String: Int] = [:]
    var percent: Int { tasksDue == 0 ? 0 : Int((Double(tasksDone) / Double(tasksDue) * 100).rounded()) }

    var headline: String {
        switch percent {
        case 90...: "Săptămână de vis."
        case 60..<90: "O săptămână solidă."
        case 30..<60: "Ai pus bazele."
        default: "Săptămâna viitoare e a ta."
        }
    }
}

extension AppData {
    static let sleepGoal = 480.0
    static let noon = 12 * 60

    /// 50 points for how long you slept, 20 for how little you woke up, 30 for the morning tasks.
    /// Nil without sleep data: morning tasks alone say nothing about rest.
    func readiness(on day: Day) -> Readiness? {
        guard let night = sleep[String(day.key)], night.asleepMinutes > 0 else { return nil }
        let morning = habits(on: day).filter { $0.minute < Self.noon }
        let done = morning.filter { isDone($0.id, on: day) }.count
        var points = 50 * min(Double(night.asleepMinutes) / Self.sleepGoal, 1), weight = 50.0
        if let awake = night.awakeMinutes {
            let efficiency = Double(night.asleepMinutes) / Double(night.asleepMinutes + awake)
            points += 20 * min(max((efficiency - 0.7) / 0.25, 0), 1)
            weight += 20
        }
        if !morning.isEmpty {
            points += 30 * Double(done) / Double(morning.count)
            weight += 30
        }
        return Readiness(score: min(100, max(1, Int((points / weight * 100).rounded()))), asleepMinutes: night.asleepMinutes,
                         morningDone: done, morningTotal: morning.count)
    }

    func moods(on day: Day, timeZone: TimeZone = .current) -> [MoodEntry] {
        moods.values.filter { Day($0.date, timeZone: timeZone) == day }.sorted { $0.date < $1.date }
    }

    mutating func addMood(_ mood: Mood, now: Date) {
        let m = MoodEntry(id: UUID().uuidString, mood: mood, date: now)
        moods[m.id] = m
    }

    /// The seven days that end with `last`.
    func recap(endingOn last: Day, timeZone: TimeZone = .current) -> WeekRecap {
        var r = WeekRecap(days: (0..<7).map { last.adding($0 - 6) })
        var active: [Int] = [], ready: [Int] = [], felt: [Int] = []
        for day in r.days {
            let due = habits(on: day)
            r.tasksDue += due.count
            r.tasksDone += due.filter { isDone($0.id, on: day) }.count
            if status(of: day) == .done {
                r.perfectDays += 1
                r.xp += Rules.dayBonus
            }
            if let d = dares[String(day.key)], d.done {
                r.dares += 1
                r.xp += d.xp
            }
            if let a = activity[String(day.key)] { active.append(a.score) }
            if let s = readiness(on: day) { ready.append(s.score) }
            felt += moods(on: day, timeZone: timeZone).map(\.mood.rawValue)
        }
        let span = Set(r.days)
        r.xp += completions.values.reduce(0) { $0 + ($1.done && span.contains($1.day) ? $1.xp : 0) }
        for e in expenses.values where !e.isDeleted && span.contains(Day(e.date, timeZone: timeZone)) {
            r.spent[e.currency, default: 0] += e.minor
        }
        func mean(_ v: [Int]) -> Double? { v.isEmpty ? nil : Double(v.reduce(0, +)) / Double(v.count) }
        r.activity = mean(active).map { Int($0.rounded()) }
        r.readiness = mean(ready).map { Int($0.rounded()) }
        r.mood = mean(felt)
        return r
    }

    func badges(_ s: Summary) -> [Badge] {
        let ticks = completions.values.filter(\.done).count
        let brave = dares.values.filter(\.done)
        let beaten = Set(brave.compactMap(\.fearID)).contains { id in
            stepsDone(id) >= Fears.kind(id: id, name: "").steps.count
        }
        let list: [(String, String, String, String, Bool)] = [
            ("first", "Primul pas", "Bifează un task", "figure.walk", ticks >= 1),
            ("streak3", "Pornit", "3 zile la rând", "flame.fill", s.bestStreak >= 3),
            ("streak7", "O săptămână", "7 zile la rând", "calendar", s.bestStreak >= 7),
            ("streak30", "O lună", "30 de zile la rând", "moon.fill", s.bestStreak >= 30),
            ("streak100", "Suta", "100 de zile la rând", "crown.fill", s.bestStreak >= 100),
            ("ticks100", "Constanță", "100 de taskuri", "checkmark.seal.fill", ticks >= 100),
            ("dare1", "Curaj", "Primul task norocos", "bolt.heart.fill", !brave.isEmpty),
            ("dareAll", "Fără frică", "O frică dusă până la capăt", "shield.fill", beaten),
            ("repair", "Înapoi în joc", "Recuperează un streak", "arrow.uturn.up", !repairs.isEmpty),
            ("active", "În formă", "Scor de activitate peste 80", "figure.run", activity.values.contains { $0.score >= 80 }),
        ]
        return list.map { Badge(id: $0.0, name: $0.1, detail: $0.2, symbol: $0.3, isEarned: $0.4) }
    }
}
