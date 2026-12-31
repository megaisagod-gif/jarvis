import Foundation
#if os(iOS)
import HealthKit

/// Reads activity and sleep. Watch data arrives here through the iPhone's Health app.
@MainActor
enum Health {
    static let isAvailable = HKHealthStore.isHealthDataAvailable()
    private static let health = HKHealthStore()
    private static let askedKey = "health.asked"

    static var isOn: Bool { UserDefaults.standard.bool(forKey: askedKey) }

    static func connect() async throws {
        let types: Set<HKObjectType> = [HKQuantityType(.stepCount), HKQuantityType(.activeEnergyBurned),
                                        HKQuantityType(.appleExerciseTime), HKCategoryType(.sleepAnalysis)]
        try await health.requestAuthorization(toShare: [], read: types)
        UserDefaults.standard.set(true, forKey: askedKey)
        await refresh()
    }

    /// Today and yesterday, so the last hours of yesterday are never lost.
    static func refresh() async {
        guard isAvailable, isOn else { return }
        let today = Day(.now)
        for day in [today.adding(-1), today] {
            let steps = await sum(.stepCount, .count(), day)
            let energy = await sum(.activeEnergyBurned, .kilocalorie(), day)
            let exercise = await sum(.appleExerciseTime, .minute(), day)
            let night = await sleep(day)
            Store.shared.change { data in
                let key = String(day.key)
                if let score = ActivityScore.score(steps: steps, energy: energy, exercise: exercise) {
                    var new = ActivityDay(day: day, steps: steps ?? 0, energy: energy, exercise: exercise, score: score, updatedAt: .now)
                    if let old = data.activity[key] {
                        new.updatedAt = old.updatedAt
                        if new != old { new.updatedAt = .now }
                    }
                    data.activity[key] = new
                }
                if var night, night.asleepMinutes > 0 {
                    if let old = data.sleep[key] {
                        let now = night.updatedAt
                        night.updatedAt = old.updatedAt
                        if night != old { night.updatedAt = now }
                    }
                    data.sleep[key] = night
                }
            }
        }
    }

    private static func sum(_ id: HKQuantityTypeIdentifier, _ unit: HKUnit, _ day: Day) async -> Int? {
        let range = HKQuery.predicateForSamples(withStart: day.date(minute: 0), end: day.adding(1).date(minute: 0), options: .strictStartDate)
        let query = HKStatisticsQueryDescriptor(predicate: .quantitySample(type: HKQuantityType(id), predicate: range), options: .cumulativeSum)
        guard let result = try? await query.result(for: health), let total = result.sumQuantity() else { return nil }
        return Int(total.doubleValue(for: unit).rounded())
    }

    /// From 6 in the evening before until 3 in the afternoon.
    private static func sleep(_ day: Day) async -> SleepNight? {
        let range = HKQuery.predicateForSamples(withStart: day.adding(-1).date(minute: 18 * 60), end: day.date(minute: 15 * 60))
        let query = HKSampleQueryDescriptor(predicates: [.categorySample(type: HKCategoryType(.sleepAnalysis), predicate: range)],
                                            sortDescriptors: [SortDescriptor(\.startDate)])
        guard let samples = try? await query.result(for: health) else { return nil }
        let asleepValues = Set(HKCategoryValueSleepAnalysis.allAsleepValues.map(\.rawValue))
        func pieces(_ keep: (Int) -> Bool) -> [DateInterval] {
            samples.filter { keep($0.value) }.map { DateInterval(start: $0.startDate, end: $0.endDate) }
        }
        return SleepNight(day: day, asleep: pieces { asleepValues.contains($0) },
                          awake: pieces { $0 == HKCategoryValueSleepAnalysis.awake.rawValue }, now: .now)
    }
}
#endif
