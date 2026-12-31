import AppIntents

/// Used by a Shortcuts automation: Apple Pay tap → this action. iOS gives no direct access to Wallet payments in Romania.
struct LogCardExpense: AppIntent {
    static let title: LocalizedStringResource = "Adaugă cheltuială cu cardul"
    static let description = IntentDescription("Salvează o plată în Ritual. Pune-o într-o automatizare Wallet, ca să meargă singură.")

    @Parameter(title: "Sumă") var amount: String
    @Parameter(title: "Comerciant") var merchant: String?

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let text = amount
        let title = merchant?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let currency = try Disk.read()?.profile.currency ?? "RON"
        guard let money = MoneyParser.parse(text, defaultCurrency: currency) else { throw Problem.badAmount }
        try await Disk.shared.update { data in
            let now = Date.now
            let e = Expense(id: UUID().uuidString, minor: money.minor, currency: money.currency,
                            title: title.isEmpty ? "Plată cu cardul" : title, source: .card, date: now, updatedAt: now)
            data.expenses[e.id] = e
        }
        await Store.shared.reload()
        return .result(dialog: "Salvat: \(text)")
    }

    enum Problem: Error, CustomLocalizedStringResourceConvertible {
        case badAmount
        var localizedStringResource: LocalizedStringResource { "Nu am înțeles suma." }
    }
}
