import Foundation

/// The letter for a day with every task done. It only says things that are true about that day.
struct Celebration: Equatable {
    var title: String
    var lines: [String]
    var closing: String

    static func make(_ data: AppData, day: Day, timeZone: TimeZone = .current) -> Celebration {
        let name = data.profile.name.trimmingCharacters(in: .whitespacesAndNewlines)
        let proud = data.profile.voice == .feminine ? "mândră" : "mândru"
        let streak = data.summary(today: day).streak
        let done = data.habits(on: day)
        var lines: [String] = []

        if data.moods(on: day, timeZone: timeZone).contains(where: { $0.mood == .hard }) {
            lines.append("Azi mi-ai spus că e greu. Și totuși ai dus fiecare lucru până la capăt.")
        }
        if let night = data.sleep[String(day.key)], (1..<360).contains(night.asleepMinutes) {
            lines.append("Ai dormit doar \(duration(night.asleepMinutes)) și tot te-ai ținut de cuvânt.")
        }
        if let dare = data.dares[String(day.key)], dare.done, let title = dare.title {
            lines.append("Ai privit o frică în față: „\(title.trimmingCharacters(in: CharacterSet(charactersIn: ".")))”. Asta nu se vede din afară, dar eu am văzut.")
        }
        if lines.count < 3, data.status(of: day.adding(-1)) == .missed {
            lines.append("Ieri nu a ieșit. Azi te-ai întors. Asta e partea cea mai grea.")
        } else if lines.count < 3, streak == 1 {
            lines.append("E prima ta zi întreagă. Orice drum lung are una.")
        } else if lines.count < 3, streak > 1 {
            lines.append("Sunt \(counted(streak, "zi", "zile")) la rând în care ai ales să ai grijă de tine.")
        }
        if lines.count < 3, let last = done.last {
            lines.append(done.count == 1
                ? "„\(last.name)” era singurul lucru de azi, și l-ai făcut."
                : "De la „\(done[0].name)” până la „\(last.name)”, nu ai sărit nimic.")
        }

        let titles = ["Ai făcut-o.", "Asta a fost ziua ta.", "Uite ce ai reușit.", "Toate. Chiar toate."]
        let closings = [
            "Sunt \(proud) de tine. Odihnește-te, ai de ce.",
            "Poți să închizi ziua liniștit. Sunt \(proud) de tine.",
            "Dacă nu ți-a zis nimeni azi: sunt \(proud) de tine.",
        ]
        let title = titles[day.ordinal % titles.count]
        return Celebration(title: name.isEmpty ? title : "\(name), \(title.prefix(1).lowercased())\(title.dropFirst())",
                           lines: lines, closing: closings[day.ordinal % closings.count])
    }
}

/// 320 → "5h 20m"
func duration(_ minutes: Int) -> String {
    let h = minutes / 60, m = minutes % 60
    return h == 0 ? "\(m)m" : m == 0 ? "\(h)h" : "\(h)h \(m)m"
}
