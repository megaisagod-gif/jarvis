import XCTest
@testable import RitualCore

final class CoreTests: XCTestCase {
    let start = Day(key: 20261220)
    let t0 = Date(timeIntervalSince1970: 1_800_000_000)
    let bucharest = TimeZone(identifier: "Europe/Bucharest")!

    func fresh() -> AppData {
        var d = AppData()
        d.addPresetsIfNeeded(today: start)
        return d
    }

    func complete(_ d: inout AppData, _ offsets: [Int]) {
        for o in offsets {
            for h in d.habits(on: start.adding(o)) { d.toggle(h, on: start.adding(o), now: t0) }
        }
    }

    func testDayArithmetic() {
        XCTAssertEqual(Day(key: 20261231).adding(1).key, 20270101)
        XCTAssertEqual(Day(key: 20280228).adding(1).key, 20280229)
        XCTAssertEqual(Day(key: 20261231).weekday, 5) // Thursday
        XCTAssertEqual(Day(key: 19700102).ordinal, 1)
        // 23:30 UTC is already tomorrow in Bucharest
        XCTAssertEqual(Day(ISO8601DateFormatter().date(from: "2026-12-30T23:30:00Z")!, timeZone: bucharest).key, 20261231)
    }

    func testXPAndDayBonus() {
        var d = fresh()
        let h = d.habits(on: start)
        XCTAssertEqual(h.count, 3)
        d.toggle(h[0], on: start, now: t0)
        XCTAssertEqual(d.summary(today: start).balance, 10)
        d.toggle(h[0], on: start, now: t0)
        XCTAssertEqual(d.summary(today: start).balance, 0)
        complete(&d, [0])
        XCTAssertEqual(d.summary(today: start).balance, 50)
    }

    func testStreakNeedsThreeDaysAndTodayDoesNotBreakIt() {
        var d = fresh()
        complete(&d, [0, 1])
        XCTAssertFalse(d.summary(today: start.adding(1)).isStreakLive)
        complete(&d, [2])
        XCTAssertTrue(d.summary(today: start.adding(2)).isStreakLive)
        XCTAssertEqual(d.summary(today: start.adding(3)).streak, 3)
        XCTAssertEqual(d.summary(today: start.adding(4)).streak, 0)
        XCTAssertEqual(d.summary(today: start.adding(4)).bestStreak, 3)
    }

    func testRepair() {
        var d = fresh()
        complete(&d, [0, 1, 2, 3, 5])
        let today = start.adding(6)
        XCTAssertEqual(d.summary(today: today).repair, RepairOffer(days: [start.adding(4)], cost: 100, restored: 5))
        XCTAssertTrue(d.repairStreak(today: today, now: t0))
        let s = d.summary(today: today)
        XCTAssertEqual(s.streak, 5)
        XCTAssertEqual(s.balance, 5 * 50 - 100)
        XCTAssertNil(s.repair)
        XCTAssertFalse(d.repairStreak(today: today, now: t0))
    }

    func testRepairLimits() {
        var short = fresh()
        complete(&short, [0, 1])
        XCTAssertNil(short.summary(today: start.adding(3)).repair)
        var long = fresh()
        complete(&long, [0, 1, 2])
        XCTAssertNotNil(long.summary(today: start.adding(6)).repair)
        XCTAssertNil(long.summary(today: start.adding(7)).repair)
        XCTAssertFalse(long.repairStreak(today: start.adding(6), now: t0)) // 150 XP, costs 300
        var old = fresh()
        complete(&old, [0, 1, 2] + Array(4...11))
        XCTAssertNotNil(old.summary(today: start.adding(10)).repair)
        XCTAssertNil(old.summary(today: start.adding(11)).repair)
    }

    func testBuyingRewards() {
        var d = fresh()
        let r = d.rewards["reward.play"]!
        XCTAssertFalse(d.buy(r, today: start, now: t0))
        complete(&d, [0, 1])
        XCTAssertTrue(d.buy(r, today: start.adding(1), now: t0))
        XCTAssertEqual(d.summary(today: start.adding(1)).balance, 40)
        XCTAssertFalse(d.buy(r, today: start.adding(1), now: t0))
    }

    func testEditsNeverRewriteThePast() {
        var d = fresh()
        complete(&d, [0, 1, 2])
        let today = start.adding(2)
        let new = Habit(id: "gym", name: "Sală", symbol: "x", minute: 1080, weekdays: Habit.everyDay, xp: 20,
                        isBasic: false, createdDay: today, updatedAt: t0)
        d.save(new, today: today, now: t0)
        XCTAssertEqual(d.summary(today: today).streak, 2)
        d.archiveHabit("gym", today: today, now: t0)
        XCTAssertEqual(d.summary(today: today).streak, 3)

        var bed = d.habits["basic.bed"]!
        bed.weekdays = [2]
        let before = d.summary(today: today)
        d.save(bed, today: today, now: t0)
        XCTAssertEqual(d.summary(today: today).streak, before.streak)
        XCTAssertEqual(d.summary(today: today).bestStreak, before.bestStreak)
        XCTAssertEqual(d.habits(on: start).count, 3)
    }

    func testDaysWithNothingDueDoNotBreakTheStreak() {
        var d = AppData()
        // Weekdays only; 20 Dec 2026 is a Sunday
        d.habits["w"] = Habit(id: "w", name: "Work", symbol: "x", minute: 540, weekdays: [2, 3, 4, 5, 6], xp: 10,
                              isBasic: false, createdDay: start, updatedAt: t0)
        complete(&d, Array(1...8))
        XCTAssertEqual(d.summary(today: start.adding(8)).streak, 6)
    }

    func testMergeIsSymmetricAndNewestWins() throws {
        var a = fresh()
        var b = AppData()
        b.addPresetsIfNeeded(today: start.adding(5)) // second device installed later
        complete(&a, [0, 1, 2])
        var bed = b.habits["basic.bed"]!
        bed.minute = 420
        b.save(bed, today: start.adding(5), now: t0)
        let m = a.merged(with: b)
        XCTAssertEqual(m, b.merged(with: a))
        XCTAssertEqual(m.habits["basic.bed"]?.minute, 420)
        XCTAssertEqual(m.habits.values.map(\.createdDay), [start, start, start])
        XCTAssertEqual(m.merged(with: a), m)
        XCTAssertEqual(try JSONDecoder().decode(AppData.self, from: JSONEncoder().encode(m)), m)
    }

    func testMoneyParser() {
        func p(_ s: String) -> String {
            MoneyParser.parse(s, defaultCurrency: "RON").map { "\($0.minor) \($0.currency)" } ?? "nil"
        }
        XCTAssertEqual(p("RON 23,50"), "2350 RON")
        XCTAssertEqual(p("23,5 lei"), "2350 RON")
        XCTAssertEqual(p("1.234,56 lei"), "123456 RON")
        XCTAssertEqual(p("$1,234.56"), "123456 USD")
        XCTAssertEqual(p("1.234"), "123400 RON")
        XCTAssertEqual(p("€12"), "1200 EUR")
        XCTAssertEqual(p("12\u{00a0}EUR"), "1200 EUR")
        XCTAssertEqual(p("0,05"), "5 RON")
        XCTAssertEqual(p(",50"), "50 RON")
        XCTAssertEqual(p("12."), "1200 RON")
        XCTAssertEqual(p("0"), "nil")
        XCTAssertEqual(p("-5"), "nil")
        XCTAssertEqual(p("abc"), "nil")
        XCTAssertEqual(p("99999999999999999999"), "nil")
    }

    func testExpenseTotals() {
        var d = AppData()
        let date = ISO8601DateFormatter().date(from: "2026-12-31T22:30:00Z")! // January in Bucharest
        for (i, (minor, cur, src)) in [(1000, "RON", Expense.Source.card), (500, "RON", .cash), (700, "EUR", .card)].enumerated() {
            d.expenses["\(i)"] = Expense(id: "\(i)", minor: minor, currency: cur, title: "", source: src, date: date, updatedAt: date)
        }
        XCTAssertTrue(d.expenses(year: 2026, month: 12, timeZone: bucharest).isEmpty)
        let jan = d.expenses(year: 2027, month: 1, timeZone: bucharest)
        XCTAssertEqual(jan.totals(), ["RON": 1500, "EUR": 700])
        XCTAssertEqual(jan.totals(.cash), ["RON": 500])
        d.expenses["0"]!.isDeleted = true
        XCTAssertEqual(d.expenses(year: 2027, month: 1, timeZone: bucharest).totals(), ["RON": 500, "EUR": 700])
    }

    func testActivityScore() {
        XCTAssertNil(ActivityScore.score(steps: nil, energy: nil, exercise: nil))
        XCTAssertEqual(ActivityScore.score(steps: 0, energy: 0, exercise: 0), 1)
        XCTAssertEqual(ActivityScore.score(steps: 30_000, energy: 900, exercise: 90), 100)
        XCTAssertEqual(ActivityScore.score(steps: 5_000, energy: nil, exercise: nil), 50)
        XCTAssertEqual(ActivityScore.score(steps: 5_000, energy: 500, exercise: 0), 50)
    }

    func testRomanianCounting() {
        XCTAssertEqual([0, 1, 2, 19, 20, 21, 100, 101, 119, 120].map { counted($0, "zi", "zile") },
                       ["0 zile", "1 zi", "2 zile", "19 zile", "20 de zile", "21 de zile", "100 de zile", "101 zile", "119 zile", "120 de zile"])
    }

    func testReminders() {
        var d = fresh()
        d.profile.name = "Ana"
        let now = start.date(minute: 7 * 60, timeZone: bucharest)
        func plan() -> [PlannedReminder] {
            ReminderPlan.make(data: d, now: now, times: ReminderTimes(), timeZone: bucharest)
        }
        XCTAssertEqual(plan().prefix(3).map(\.id), ["quote.20261220.450", "habits.20261220.480", "mood.20261220.660"])
        XCTAssertTrue(plan()[0].title.hasPrefix("Ana, "))
        XCTAssertLessThanOrEqual(plan().count, 60)
        complete(&d, [0])
        XCTAssertEqual(plan()[1].id, "mood.20261220.660")
        XCTAssertTrue(plan().contains { $0.id == "recap.20261220.1290" }) // a Sunday
        XCTAssertTrue(plan().contains { $0.id == "score.20261221.1290" })
        d.profile.voice = .masculine
        XCTAssertFalse(plan().contains { $0.title.contains("mândră") || $0.title.contains("{") })
    }

    func testColourConversion() {
        for hex in [0xE2335D, 0x8FC9FF, 0x000000, 0xFFFFFF, 0x1E8A4C, 0x808080] {
            let c = HSB(hex: hex).rgb
            let back = [c.r, c.g, c.b].reduce(0) { $0 << 8 | Int(($1 * 255).rounded()) }
            XCTAssertEqual(back, hex)
        }
    }

    func testAnyPickedColourStaysReadable() {
        let steps = [0x00, 0x55, 0xAA, 0xFF]
        var picks: [Int] = []
        for r in steps { for g in steps { for b in steps { picks.append(r << 16 | g << 8 | b) } } }
        for accent in picks {
            for background in picks {
                for dark in [false, true] {
                    var look = Look()
                    look.accent = accent
                    look.background = background
                    let p = Palette(look, dark: dark)
                    let name = String(format: "%06x on %06x dark %d", accent, background, dark ? 1 : 0)
                    XCTAssertGreaterThanOrEqual(HSB.contrast(p.accent, p.mesh[0]), 3, name)
                    XCTAssertGreaterThanOrEqual(HSB.contrast(p.onAccent, p.accent), 2.6, name)
                    for m in p.mesh { XCTAssertGreaterThanOrEqual(HSB.contrast(p.ink, m), 4.5, name) }
                }
            }
        }
    }

    func testDaresClimbStepByStep() {
        var d = fresh()
        XCTAssertNil(d.dare(on: start))
        d.setFear("phone", name: "", active: true, now: t0)
        XCTAssertEqual(d.dare(on: start)?.step, 0)
        d.toggleDare(on: start, now: t0)
        XCTAssertEqual(d.dare(on: start)?.done, true)
        XCTAssertEqual(d.summary(today: start).balance, 30)
        XCTAssertEqual(d.dare(on: start.adding(1))?.step, 1)
        d.toggleDare(on: start, now: t0)
        XCTAssertEqual(d.summary(today: start).balance, 0)
        for i in 0..<5 { d.toggleDare(on: start.adding(i), now: t0) }
        XCTAssertNil(d.dare(on: start.adding(5))) // fear beaten
        XCTAssertTrue(d.badges(d.summary(today: start)).first { $0.id == "dareAll" }!.isEarned)
        XCTAssertEqual(d.dare(on: start)?.done, true)
        d.setFear("phone", name: "", active: false, now: t0)
        XCTAssertEqual(d.dare(on: start)?.done, true)
    }

    func testSkippingADareMovesToAnotherFearAndNeverBreaksTheStreak() {
        var d = fresh()
        d.setFear("phone", name: "", active: true, now: t0)
        d.setFear("no", name: "", active: true, now: t0)
        let first = d.dare(on: start)!.fearID
        d.skipDare(on: start, now: t0)
        XCTAssertNotEqual(d.dare(on: start)!.fearID, first)
        complete(&d, [0, 1, 2])
        XCTAssertEqual(d.summary(today: start.adding(2)).streak, 3)
        d.setFear("mine", name: "Avionul", active: true, now: t0)
        XCTAssertEqual(d.fears["mine"]!.kind.steps.count, 5)
    }

    func testFearCatalog() {
        XCTAssertEqual(Set(Fears.catalog.map(\.id)).count, Fears.catalog.count)
        XCTAssertTrue(Fears.catalog.allSatisfy { $0.steps.count == 5 })
    }

    func testReadiness() {
        var d = fresh()
        XCTAssertNil(d.readiness(on: start))
        d.sleep[String(start.key)] = SleepNight(day: start, asleepMinutes: 480, awakeMinutes: 10, updatedAt: t0)
        XCTAssertEqual(d.readiness(on: start)?.score, 70)
        complete(&d, [0])
        XCTAssertEqual(d.readiness(on: start)?.score, 100)
        d.sleep[String(start.key)] = SleepNight(day: start, asleepMinutes: 240, awakeMinutes: nil, updatedAt: t0)
        XCTAssertEqual(d.readiness(on: start)?.score, 69) // (25 + 30) / 80
    }

    func testLevels() {
        XCTAssertEqual([0, 99, 100, 299, 300, 1000].map { Level(earned: $0).number }, [1, 1, 2, 2, 3, 5])
        XCTAssertEqual(Level(earned: 200).progress, 0.5)
        XCTAssertEqual(Level(earned: 200).missingXP, 100)
        var d = fresh()
        complete(&d, [0, 1])
        let r = d.rewards["reward.play"]!
        XCTAssertTrue(d.buy(r, today: start.adding(1), now: t0))
        XCTAssertEqual(d.summary(today: start.adding(1)).level.number, 2) // spending keeps the level
    }

    func testTimedRewards() {
        var d = fresh()
        complete(&d, [0, 1])
        XCTAssertTrue(d.buy(d.rewards["reward.play"]!, today: start.adding(1), now: t0))
        XCTAssertEqual(d.running(now: t0.addingTimeInterval(3599)).count, 1)
        XCTAssertEqual(d.running(now: t0.addingTimeInterval(3601)).count, 0)
        XCTAssertEqual(ReminderPlan.make(data: d, now: t0, times: ReminderTimes()).filter { $0.kind == .timer }.count, 1)
        d.endReward(d.purchases.keys.first!, now: t0.addingTimeInterval(60))
        XCTAssertTrue(d.running(now: t0.addingTimeInterval(61)).isEmpty)
    }

    func testWeekRecap() {
        var d = fresh()
        complete(&d, [0, 1])
        d.addMood(.great, now: start.date(minute: 600, timeZone: bucharest))
        d.addMood(.good, now: start.date(minute: 900, timeZone: bucharest))
        let r = d.recap(endingOn: start.adding(3), timeZone: bucharest)
        XCTAssertEqual([r.tasksDone, r.tasksDue, r.percent, r.perfectDays, r.xp], [6, 12, 50, 2, 100])
        XCTAssertEqual(r.mood, 3.5)
        XCTAssertNil(r.activity)
    }

    func testCelebrationTalksAboutTheRealDay() {
        var d = fresh()
        complete(&d, [0])
        let plain = Celebration.make(d, day: start, timeZone: bucharest)
        XCTAssertEqual(plain.lines.count, 2)
        XCTAssertTrue(plain.lines[0].contains("prima ta zi"))

        complete(&d, [2])
        XCTAssertTrue(Celebration.make(d, day: start.adding(2), timeZone: bucharest).lines[0].contains("te-ai întors"))

        d.profile.name = "Ana"
        d.addMood(.hard, now: start.date(minute: 600, timeZone: bucharest))
        d.sleep[String(start.key)] = SleepNight(day: start, asleepMinutes: 320, updatedAt: t0)
        d.setFear("phone", name: "", active: true, now: t0)
        d.toggleDare(on: start, now: t0)
        let full = Celebration.make(d, day: start, timeZone: bucharest)
        XCTAssertEqual(full.lines.count, 3)
        XCTAssertTrue(full.title.hasPrefix("Ana, "))
        XCTAssertTrue(full.lines[1].contains("5h 20m"))
        XCTAssertTrue(full.lines[2].contains("mesaj vocal"))
    }

    func testSleepRecordedTwiceCountsOnce() {
        func piece(_ a: Double, _ b: Double) -> DateInterval {
            DateInterval(start: t0.addingTimeInterval(a * 60), end: t0.addingTimeInterval(b * 60))
        }
        let n = SleepNight(day: start, asleep: [piece(0, 200), piece(10, 190), piece(220, 400)], awake: [piece(200, 220)], now: t0)
        XCTAssertEqual(n.asleepMinutes, 380)
        XCTAssertEqual(n.awakeMinutes, 20)
    }

    func testTheFearIsDrawnAtRandom() {
        var d = fresh()
        for f in Fears.catalog.prefix(4) { d.setFear(f.id, name: "", active: true, now: t0) }
        let drawn = (0..<400).map { d.dare(on: start.adding($0))!.fearID }
        let counts = Dictionary(grouping: drawn, by: { $0 }).mapValues(\.count)
        XCTAssertEqual(counts.count, 4)
        XCTAssertTrue(counts.values.allSatisfy { (60...140).contains($0) }, "\(counts)")
        XCTAssertNotEqual(Array(drawn[0..<4]), Array(drawn[4..<8])) // not a fixed rotation
        XCTAssertEqual(d.dare(on: start), d.dare(on: start))
    }
}
