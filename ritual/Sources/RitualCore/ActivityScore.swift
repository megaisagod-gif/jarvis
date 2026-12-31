import Foundation

enum ActivityScore {
    static let stepGoal = 10_000.0
    static let energyGoal = 500.0
    static let exerciseGoal = 30.0

    /// 1–100, or nil when Health has nothing. Without a watch some values are missing,
    /// so the score uses only what exists instead of counting it as zero.
    static func score(steps: Int?, energy: Int?, exercise: Int?) -> Int? {
        let parts: [(value: Int?, goal: Double, weight: Double)] = [
            (steps, stepGoal, 40), (exercise, exerciseGoal, 30), (energy, energyGoal, 30),
        ]
        var points = 0.0, weight = 0.0
        for p in parts {
            guard let v = p.value else { continue }
            points += p.weight * min(Double(v) / p.goal, 1)
            weight += p.weight
        }
        guard weight > 0 else { return nil }
        return min(100, max(1, Int((points / weight * 100).rounded())))
    }

    static func message(_ score: Int) -> String {
        switch score {
        case 80...: "Zi de campion. Corpul tău îți mulțumește."
        case 50..<80: "Zi bună. Te-ai mișcat, și se simte."
        case 25..<50: "Un început. O plimbare scurtă schimbă tot."
        default: "Zi de odihnă. E voie. Mâine e altă zi."
        }
    }
}
