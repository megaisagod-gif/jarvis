import Foundation

enum Rules {
    static let dayBonus = 20
    static let minimumStreak = 3
    static let repairCostPerDay = 100
    static let longestRepairableGap = 3
    static let repairWindow = 7
}

enum DayStatus { case free, done, repaired, missed }

struct RepairOffer: Equatable {
    var days: [Day]
    var cost: Int
    /// The streak after paying.
    var restored: Int
}

struct Summary: Equatable {
    /// XP left to spend.
    var balance = 0
    /// All XP ever earned; spending doesn't lower the level.
    var earned = 0
    var streak = 0
    var bestStreak = 0
    var repair: RepairOffer?
    var level: Level { Level(earned: earned) }
    var isStreakLive: Bool { streak >= Rules.minimumStreak }
}

// MARK: - Reading

extension AppData {
    func habits(on day: Day) -> [Habit] {
        habits.values.filter { $0.isActive(on: day) }
            .sorted { ($0.minute, $0.name, $0.id) < ($1.minute, $1.name, $1.id) }
    }

    func isDone(_ habitID: String, on day: Day) -> Bool {
        completions[Completion.id(habitID, day)]?.done == true
    }

    func status(of day: Day) -> DayStatus {
        let due = habits.values.filter { $0.isActive(on: day) }
        if due.isEmpty { return .free }
        if due.allSatisfy({ isDone($0.id, on: day) }) { return .done }
        return repairs[String(day.key)] == nil ? .missed : .repaired
    }

    var firstDay: Day? { habits.values.map(\.createdDay).min() }

    func summary(today: Day) -> Summary {
        var result = Summary()
        let spent = purchases.values.reduce(0) { $0 + $1.cost } + repairs.values.reduce(0) { $0 + $1.cost }
        result.earned = completions.values.reduce(0) { $0 + ($1.done ? $1.xp : 0) }
            + dares.values.reduce(0) { $0 + ($1.done ? $1.xp : 0) }
        result.balance = result.earned - spent
        guard let first = firstDay, first <= today else { return result }

        var statuses: [(day: Day, status: DayStatus)] = []
        var day = first
        while day <= today {
            statuses.append((day, status(of: day)))
            day = day.adding(1)
        }

        var run = 0
        for (day, status) in statuses {
            switch status {
            case .done:
                run += 1
                result.earned += Rules.dayBonus
            case .missed where day != today: // today isn't over yet
                run = 0
            default:
                break
            }
            result.bestStreak = max(result.bestStreak, run)
        }
        result.balance = result.earned - spent
        result.streak = run
        result.repair = Self.repairOffer(statuses, today: today, current: run)
        return result
    }

    /// Looks at the most recent gap: worth offering only if it broke a real streak and is recent.
    private static func repairOffer(_ statuses: [(day: Day, status: DayStatus)], today: Day, current: Int) -> RepairOffer? {
        let past = statuses.reversed().drop { $0.day == today || $0.status != .missed }
        let gap = past.prefix { $0.status == .missed || $0.status == .free }
        let missed = gap.filter { $0.status == .missed }.map(\.day)
        guard let oldest = missed.last, missed.count <= Rules.longestRepairableGap,
              oldest >= today.adding(-Rules.repairWindow) else { return nil }
        let before = past.dropFirst(gap.count).prefix { $0.status != .missed }.filter { $0.status == .done }.count
        guard before >= Rules.minimumStreak else { return nil }
        return RepairOffer(days: missed.reversed(), cost: missed.count * Rules.repairCostPerDay, restored: before + current)
    }
}

// MARK: - Changing

extension AppData {
    /// Fixed ids, so two devices that both start fresh end up with one copy.
    mutating func addPresetsIfNeeded(today: Day) {
        let never = Date(timeIntervalSinceReferenceDate: 0)
        for (id, name, symbol) in [
            ("basic.bed", "Patul făcut", "bed.double.fill"),
            ("basic.teeth", "Spălat pe dinți", "mouth.fill"),
            ("basic.shower", "Duș de dimineață", "shower.fill"),
        ] where habits[id] == nil {
            habits[id] = Habit(id: id, name: name, symbol: symbol, minute: 8 * 60, weekdays: Habit.everyDay,
                               xp: 10, isBasic: true, createdDay: today, updatedAt: never)
        }
        for (id, name, symbol, cost, minutes) in [
            ("reward.play", "O oră de joacă", "gamecontroller.fill", 60, 60),
            ("reward.episode", "Un episod din serial", "play.tv.fill", 40, 45),
            ("reward.treat", "Ceva dulce", "birthday.cake.fill", 50, nil),
        ] as [(String, String, String, Int, Int?)] where rewards[id] == nil {
            rewards[id] = Reward(id: id, name: name, symbol: symbol, cost: cost, minutes: minutes, updatedAt: never)
        }
    }

    mutating func toggle(_ habit: Habit, on day: Day, now: Date) {
        let id = Completion.id(habit.id, day)
        let old = completions[id]
        completions[id] = Completion(habitID: habit.id, day: day, done: !(old?.done ?? false),
                                     xp: old?.xp ?? habit.xp, updatedAt: now)
    }

    /// Adds or edits. New weekdays start today, so they never turn past days into missed ones.
    mutating func save(_ habit: Habit, today: Day, now: Date) {
        var new = habit
        new.updatedAt = now
        if var old = habits[habit.id], Set(old.weekdays) != Set(habit.weekdays), old.createdDay < today {
            old.archivedDay = today
            old.updatedAt = now
            habits[old.id] = old
            new.id = UUID().uuidString
            new.createdDay = today
            if isDone(old.id, on: today) { // keep today's tick; its XP stays on the old record
                let tick = Completion(habitID: new.id, day: today, done: true, xp: 0, updatedAt: now)
                completions[tick.id] = tick
            }
        }
        habits[new.id] = new
    }

    mutating func archiveHabit(_ id: String, today: Day, now: Date) {
        habits[id]?.archivedDay = today
        habits[id]?.updatedAt = now
    }

    /// False if there isn't enough XP.
    mutating func buy(_ reward: Reward, today: Day, now: Date) -> Bool {
        guard summary(today: today).balance >= reward.cost else { return false }
        let p = Purchase(id: UUID().uuidString, rewardName: reward.name, symbol: reward.symbol, cost: reward.cost, date: now,
                         endsAt: reward.minutes.map { now.addingTimeInterval(Double($0) * 60) }, updatedAt: now)
        purchases[p.id] = p
        return true
    }

    /// False if there is nothing to repair or not enough XP.
    mutating func repairStreak(today: Day, now: Date) -> Bool {
        let s = summary(today: today)
        guard let offer = s.repair, s.balance >= offer.cost else { return false }
        for day in offer.days {
            let r = Repair(day: day, cost: Rules.repairCostPerDay, updatedAt: now)
            repairs[r.id] = r
        }
        return true
    }
}

extension AppData {
    /// Rewards with a time limit that is still running.
    func running(now: Date) -> [Purchase] {
        purchases.values.filter { ($0.endsAt ?? .distantPast) > now }.sorted { $0.endsAt! < $1.endsAt! }
    }

    mutating func endReward(_ id: String, now: Date) {
        purchases[id]?.endsAt = now
        purchases[id]?.updatedAt = now
    }
}

// MARK: - Money

extension AppData {
    /// Newest first.
    func expenses(year: Int, month: Int, timeZone: TimeZone = .current) -> [Expense] {
        expenses.values.filter {
            guard !$0.isDeleted else { return false }
            let d = Day($0.date, timeZone: timeZone)
            return d.year == year && d.month == month
        }.sorted { ($0.date, $0.id) > ($1.date, $1.id) }
    }
}

extension Array where Element == Expense {
    /// Total per currency; amounts in different currencies are never added together.
    func totals(_ source: Expense.Source? = nil) -> [String: Int] {
        reduce(into: [:]) { t, e in
            if source == nil || e.source == source { t[e.currency, default: 0] += e.minor }
        }
    }
}
