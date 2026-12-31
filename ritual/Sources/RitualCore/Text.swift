import Foundation

/// Romanian counting: 1 zi, 2 zile, 20 de zile, 101 zile.
func counted(_ n: Int, _ one: String, _ many: String) -> String {
    if n == 1 { return "1 \(one)" }
    let r = abs(n) % 100
    return n == 0 || (1...19).contains(r) ? "\(n) \(many)" : "\(n) de \(many)"
}

struct MorningNote: Equatable {
    var quote: String
    var love: String
}

enum Quotes {
    static func note(for day: Day, name: String, voice: Profile.Voice) -> MorningNote {
        let n = day.ordinal
        let proud = voice == .feminine ? "mândră" : "mândru"
        let love = loves[n % loves.count].replacingOccurrences(of: "{proud}", with: proud)
        let clean = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return MorningNote(quote: quotes[n % quotes.count],
                           love: clean.isEmpty ? love : "\(clean), \(love.prefix(1).lowercased())\(love.dropFirst())")
    }

    static let quotes = [
        "Nu trebuie să fie perfect. Trebuie doar să începi.",
        "Disciplina e felul în care îți arăți că ții la tine.",
        "Un pas mic, făcut azi, bate un plan mare lăsat pe mâine.",
        "Ești mai aproape decât erai ieri.",
        "Omul care vrei să fii se construiește în dimineți ca asta.",
        "Lucrurile mici, repetate, devin viața ta.",
        "Nu aștepta motivația. Pornește, și te ajunge ea din urmă.",
        "Azi e o zi bună să te ții de cuvânt față de tine.",
        "Progresul e liniștit. Se vede abia când te uiți înapoi.",
        "Fă-o pentru tine, cel de peste un an.",
        "Poți s-o iei de la capăt oricând. Chiar și acum.",
        "Un pat făcut, o zi începută cu o victorie.",
        "Constanța bate talentul în zilele în care talentul doarme.",
        "Respiră. Ai trecut și prin zile mai grele.",
        "Ce faci zilnic contează mai mult decât ce faci uneori.",
        "Îți construiești încrederea o promisiune ținută pe rând.",
        "Nu te compara cu alții. Compară-te cu tine de luna trecută.",
        "Azi nu trebuie să câștigi tot. Doar dimineața.",
        "Energia vine după primul pas, nu înainte.",
    ]

    static let loves = [
        "Sunt {proud} de tine.",
        "Mă bucur că ești aici.",
        "Sunt {proud} de cât de mult încerci.",
        "Meriți o zi frumoasă.",
        "Te descurci mai bine decât crezi.",
        "Sunt {proud} de tine, orice ar ieși azi.",
        "Ai grijă de tine azi. Contezi.",
    ]
}

struct PlannedReminder: Equatable {
    enum Kind: String { case quote, habits, mood, score, recap, timer }
    var kind: Kind
    var id: String
    var date: Date
    var title: String
    var body: String
}

/// When this device sends notifications, in minutes after midnight.
struct ReminderTimes: Codable, Equatable {
    var quote = 7 * 60 + 30
    var moods = [11 * 60, 15 * 60, 19 * 60]
    var score = 21 * 60 + 30
}

enum ReminderPlan {
    /// The next notifications, soonest first. iOS keeps at most 64 per app.
    static func make(data: AppData, now: Date, times: ReminderTimes, days: Int = 14,
                     limit: Int = 60, timeZone: TimeZone = .current) -> [PlannedReminder] {
        let today = Day(now, timeZone: timeZone)
        var plan: [PlannedReminder] = []
        func add(_ kind: PlannedReminder.Kind, _ day: Day, _ minute: Int, _ title: String, _ body: String) {
            plan.append(PlannedReminder(kind: kind, id: "\(kind.rawValue).\(day.key).\(minute)",
                                        date: day.date(minute: minute, timeZone: timeZone), title: title, body: body))
        }
        for p in data.running(now: now) {
            plan.append(PlannedReminder(kind: .timer, id: "timer.\(p.id)", date: p.endsAt!, title: "Timpul a expirat",
                                        body: "\(p.rewardName) s-a terminat. Ai meritat pauza."))
        }
        for offset in 0..<days {
            let day = today.adding(offset)
            let note = Quotes.note(for: day, name: data.profile.name, voice: data.profile.voice)
            add(.quote, day, times.quote, note.love, note.quote)
            for (i, minute) in times.moods.enumerated() {
                add(.mood, day, minute, "Cum te simți?", moodLines[(day.ordinal + i) % moodLines.count])
            }
            if day.weekday == 1 { // Sunday
                add(.recap, day, times.score, "Săptămâna ta e gata", "Vezi ce ai construit în ultimele 7 zile.")
            } else {
                add(.score, day, times.score, "Scorul zilei", "Vezi cât de activ ai fost azi.")
            }
            // One notification per time slot, not one per task.
            let open = data.habits(on: day).filter { !data.isDone($0.id, on: day) }
            for (minute, habits) in Dictionary(grouping: open, by: \.minute) {
                add(.habits, day, minute, habits.count == 1 ? "E timpul" : "E timpul pentru \(counted(habits.count, "task", "taskuri"))",
                    habits.map(\.name).joined(separator: ", "))
            }
        }
        return Array(plan.filter { $0.date > now }.sorted { ($0.date, $0.id) < ($1.date, $1.id) }.prefix(limit))
    }

    private static let moodLines = [
        "O secundă pentru tine. Apasă și alege.",
        "Respiră. Cum e ziua până acum?",
        "Mă gândeam la tine. Cum merge?",
        "Orice răspuns e bun.",
    ]
}
