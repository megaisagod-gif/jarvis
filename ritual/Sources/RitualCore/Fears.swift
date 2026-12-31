import Foundation

/// A fear the user wants to work on, faced in small steps. The daily lucky task comes from here.
struct FearKind: Identifiable, Equatable {
    var id: String
    var name: String
    var symbol: String
    /// Easiest first. Each one can be done in a day and stays safe.
    var steps: [String]
}

struct Fear: Record {
    var id: String
    var name: String
    var isActive: Bool
    var updatedAt: Date

    var kind: FearKind { Fears.kind(id: id, name: name) }
}

/// The lucky task of one day.
struct Dare: Record {
    var day: Day
    /// How many times "another one" was tapped.
    var skips = 0
    var fearID: String?
    var step: Int?
    var title: String?
    var done = false
    var xp = 0
    var updatedAt: Date
    var id: String { String(day.key) }
}

struct DareOffer: Equatable {
    var fearID: String
    var fearName: String
    var symbol: String
    var step: Int
    var stepCount: Int
    var title: String
    var xp: Int
    var done: Bool
}

enum Fears {
    static let safety = "Mergi în ritmul tău și oprește-te dacă e prea mult. Dacă o frică îți dă atacuri de panică sau îți blochează viața, vorbește cu un psiholog."

    static let catalog: [FearKind] = [
        FearKind(id: "speaking", name: "Vorbitul în public", symbol: "music.mic", steps: [
            "Vorbește 1 minut cu voce tare, singur, despre ziua ta.",
            "Înregistrează-te video 2 minute și uită-te până la capăt.",
            "Povestește ceva 3 minute unui prieten, fără telefon în mână.",
            "Pune o întrebare sau spune o părere într-un grup.",
            "Ține un toast, o prezentare sau o poveste în fața a cel puțin 4 oameni.",
        ]),
        FearKind(id: "rejection", name: "Să fiu refuzat", symbol: "hand.raised.fill", steps: [
            "Cere un mic favor cuiva apropiat.",
            "Întreabă într-un magazin dacă au o reducere.",
            "Cere o părere sinceră despre ceva făcut de tine.",
            "Invită pe cineva la o cafea sau la o plimbare.",
            "Cere un lucru la care te aștepți la „nu”. Dacă vine „nu”, ai câștigat.",
        ]),
        FearKind(id: "strangers", name: "Să vorbesc cu necunoscuți", symbol: "person.2.fill", steps: [
            "Salută 3 oameni pe care nu îi cunoști.",
            "Întreabă pe cineva cât e ceasul sau cum ajungi undeva.",
            "Fă un compliment sincer unui necunoscut, într-un loc public.",
            "Poartă o conversație de 2 minute cu cineva nou.",
            "Mergi la un eveniment sau la un curs unde nu știi pe nimeni.",
        ]),
        FearKind(id: "phone", name: "Apelurile telefonice", symbol: "phone.fill", steps: [
            "Trimite un mesaj vocal în loc de text.",
            "Sună pe cineva drag, fără să anunți înainte.",
            "Sună la un magazin și întreabă programul.",
            "Fă o programare prin telefon.",
            "Dă apelul pe care îl tot amâni.",
        ]),
        FearKind(id: "judged", name: "Ce cred alții despre mine", symbol: "eye.fill", steps: [
            "Poartă azi ceva ce îți place, dar de obicei eviți.",
            "Spune ce film sau ce muzică îți place, fără să te scuzi.",
            "Mănâncă singur la o terasă, fără telefon.",
            "Spune politicos că nu ești de acord cu ceva.",
            "Arată cuiva un lucru creat de tine.",
        ]),
        FearKind(id: "failure", name: "Eșecul", symbol: "arrow.counterclockwise", steps: [
            "Scrie 3 eșecuri și ce ai învățat din fiecare.",
            "Încearcă 15 minute ceva la care ești începător.",
            "Termină un lucru la 80% și trimite-l așa.",
            "Povestește cuiva despre o greșeală de-a ta.",
            "Începe azi proiectul pe care îl amâni de teamă că nu iese.",
        ]),
        FearKind(id: "no", name: "Să spun „nu”", symbol: "xmark.seal.fill", steps: [
            "Refuză azi un lucru mic pe care nu îl vrei.",
            "Spune „mă mai gândesc” în loc de un „da” automat.",
            "Refuză o invitație fără să inventezi o scuză.",
            "Spune cuiva o limită de-a ta, calm și clar.",
            "Ai conversația pe care o tot eviți.",
        ]),
        FearKind(id: "alone", name: "Singurătatea", symbol: "person.fill", steps: [
            "Stai 10 minute singur, fără telefon.",
            "Fă o plimbare de 20 de minute singur, ziua.",
            "Bea o cafea singur în oraș.",
            "Mergi singur la un film sau la un muzeu.",
            "Petrece o seară întreagă doar cu tine și fă ceva ce îți place.",
        ]),
        FearKind(id: "heights", name: "Înălțimile", symbol: "mountain.2.fill", steps: [
            "Uită-te 3 minute la poze făcute de la înălțime.",
            "Stai 2 minute la o fereastră închisă de la etajul 2 sau 3.",
            "Urcă pe scări un etaj mai sus decât de obicei și respiră lent.",
            "Stai 5 minute într-un loc înalt cu balustradă, cu cineva lângă tine.",
            "Vizitează un punct de belvedere amenajat, cu cineva.",
        ]),
        FearKind(id: "small", name: "Spațiile închise", symbol: "door.left.hand.closed", steps: [
            "Stai 2 minute într-o cameră mică, cu ușa deschisă.",
            "Stai 2 minute în aceeași cameră, cu ușa închisă, dar neîncuiată.",
            "Mergi un etaj cu liftul, cu cineva.",
            "Mergi un etaj cu liftul, singur.",
            "Mergi cu liftul până sus și înapoi, respirând lent.",
        ]),
        FearKind(id: "bugs", name: "Insectele și păianjenii", symbol: "ant.fill", steps: [
            "Uită-te un minut la un desen cu un păianjen.",
            "Uită-te 2 minute la poze reale.",
            "Urmărește un documentar scurt despre insecte.",
            "Privește o insectă mică de la 2 metri, un minut.",
            "Scoate o insectă inofensivă afară, cu un pahar și o foaie.",
        ]),
        FearKind(id: "dark", name: "Întunericul", symbol: "moon.stars.fill", steps: [
            "Stai 2 minute în camera ta, cu lumina stinsă.",
            "Stai 5 minute pe întuneric și respiră lent.",
            "Mergi prin casă fără să aprinzi toate luminile.",
            "Adormi cu lumina stinsă.",
            "Stai 10 minute pe întuneric și ascultă muzica preferată.",
        ]),
    ]

    private static let generic = [
        "Scrie ce te sperie exact și ce e cel mai rău care se poate întâmpla.",
        "Povestește-i cuiva de încredere despre frica asta.",
        "Citește sau urmărește povestea cuiva care a depășit-o.",
        "Fă cel mai mic pas sigur spre ea, 5 minute.",
        "Repetă pasul de ieri, puțin mai mult timp.",
    ]

    static func kind(id: String, name: String) -> FearKind {
        catalog.first { $0.id == id } ?? FearKind(id: id, name: name, symbol: "bolt.heart.fill", steps: generic)
    }

    /// Harder steps pay more.
    static func xp(step: Int) -> Int { [30, 40, 50, 65, 80][min(step, 4)] }
}

extension AppData {
    /// Steps of this fear already finished on other days.
    func stepsDone(_ fearID: String, before day: Day? = nil) -> Int {
        let steps = dares.values.filter { $0.done && $0.fearID == fearID && $0.day != day }.compactMap(\.step)
        return Set(steps).count
    }

    /// Nil until a fear is chosen, or once every step of every fear is done.
    func dare(on day: Day) -> DareOffer? {
        let saved = dares[String(day.key)]
        if let saved, saved.done, let id = saved.fearID, let step = saved.step {
            let kind = Fears.kind(id: id, name: fears[id]?.name ?? "")
            return DareOffer(fearID: id, fearName: kind.name, symbol: kind.symbol, step: step, stepCount: kind.steps.count,
                             title: saved.title ?? kind.steps[min(step, kind.steps.count - 1)], xp: saved.xp, done: true)
        }
        let open = fears.values.filter { $0.isActive && stepsDone($0.id, before: day) < $0.kind.steps.count }
            .sorted { (Self.luck(day, $0.id), $0.id) < (Self.luck(day, $1.id), $1.id) }
        guard !open.isEmpty else { return nil }
        let fear = open[(saved?.skips ?? 0) % open.count]
        let step = stepsDone(fear.id, before: day)
        return DareOffer(fearID: fear.id, fearName: fear.kind.name, symbol: fear.kind.symbol, step: step,
                         stepCount: fear.kind.steps.count, title: fear.kind.steps[step], xp: Fears.xp(step: step), done: false)
    }

    /// Shuffles the fears anew each day. Looks random, but all of the user's devices draw the same one.
    private static func luck(_ day: Day, _ id: String) -> UInt64 {
        var h: UInt64 = 0xcbf2_9ce4_8422_2325
        for byte in "\(day.key)|\(id)".utf8 { h = (h ^ UInt64(byte)) &* 0x100_0000_01b3 }
        h = (h ^ (h >> 30)) &* 0xbf58_476d_1ce4_e5b9
        h = (h ^ (h >> 27)) &* 0x94d0_49bb_1331_11eb
        return h ^ (h >> 31)
    }

    mutating func toggleDare(on day: Day, now: Date) {
        guard let offer = dare(on: day) else { return }
        var d = dares[String(day.key)] ?? Dare(day: day, updatedAt: now)
        d.done.toggle()
        d.fearID = offer.fearID
        d.step = offer.step
        d.title = offer.title
        d.xp = offer.xp
        d.updatedAt = now
        dares[d.id] = d
    }

    mutating func skipDare(on day: Day, now: Date) {
        var d = dares[String(day.key)] ?? Dare(day: day, updatedAt: now)
        guard !d.done else { return }
        d.skips += 1
        d.updatedAt = now
        dares[d.id] = d
    }

    mutating func setFear(_ id: String, name: String, active: Bool, now: Date) {
        fears[id] = Fear(id: id, name: name, isActive: active, updatedAt: now)
    }
}
