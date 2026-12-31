import Foundation

/// A calendar day without time or time zone, stored as yyyymmdd.
struct Day: Hashable, Comparable, Codable, Identifiable {
    let key: Int
    var id: Int { key }

    private static let utc: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "UTC")!
        return c
    }()

    init(key: Int) { self.key = key }

    /// The day `date` falls on for the user.
    init(_ date: Date, timeZone: TimeZone = .current) {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = timeZone
        self.init(components: c.dateComponents([.year, .month, .day], from: date))
    }

    private init(components c: DateComponents) {
        key = c.year! * 10_000 + c.month! * 100 + c.day!
    }

    init(from decoder: Decoder) throws {
        key = try decoder.singleValueContainer().decode(Int.self)
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(key)
    }

    var year: Int { key / 10_000 }
    var month: Int { key / 100 % 100 }
    var dayOfMonth: Int { key % 100 }

    private var utcNoon: Date {
        Day.utc.date(from: DateComponents(year: year, month: month, day: dayOfMonth, hour: 12))!
    }

    /// 1 = Sunday … 7 = Saturday, same as `Calendar`.
    var weekday: Int { Day.utc.component(.weekday, from: utcNoon) }

    /// Days since 1 January 1970.
    var ordinal: Int { Int((utcNoon.timeIntervalSince1970 / 86_400).rounded(.down)) }

    func adding(_ days: Int) -> Day {
        let date = Day.utc.date(byAdding: .day, value: days, to: utcNoon)!
        return Day(components: Day.utc.dateComponents([.year, .month, .day], from: date))
    }

    /// The moment `minute` minutes after midnight on this day, on the user's clock.
    func date(minute: Int, timeZone: TimeZone = .current) -> Date {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = timeZone
        return c.date(from: DateComponents(year: year, month: month, day: dayOfMonth,
                                           hour: minute / 60, minute: minute % 60))!
    }

    static func < (a: Day, b: Day) -> Bool { a.key < b.key }
}
