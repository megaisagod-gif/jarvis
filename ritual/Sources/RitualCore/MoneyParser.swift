import Foundation

/// Reads amounts the way people and Apple Wallet write them: "RON 23,50", "1.234,56 lei", "€12".
enum MoneyParser {
    private static let names = [
        "LEI": "RON", "LEU": "RON", "€": "EUR", "$": "USD", "£": "GBP",
        "RON": "RON", "EUR": "EUR", "USD": "USD", "GBP": "GBP", "HUF": "HUF", "BGN": "BGN",
        "MDL": "MDL", "CHF": "CHF", "PLN": "PLN", "CZK": "CZK", "TRY": "TRY", "SEK": "SEK",
    ]

    static func parse(_ text: String, defaultCurrency: String) -> (minor: Int, currency: String)? {
        let upper = text.uppercased()
        var digits = upper.filter { $0.isASCII && $0.isNumber || $0 == "," || $0 == "." }
        while digits.last == "," || digits.last == "." { digits.removeLast() }
        guard !digits.isEmpty, !upper.contains("-") else { return nil }

        var whole = digits, fraction = ""
        if let i = digits.lastIndex(where: { $0 == "," || $0 == "." }) {
            let tail = digits[digits.index(after: i)...]
            // Three digits after the last separator are thousands: 1.234 is not 1 leu and 23 bani.
            if tail.count <= 2 {
                whole = String(digits[..<i])
                fraction = String(tail)
            }
        }
        whole = whole.filter(\.isNumber)
        guard whole.count <= 9, let units = Int(whole.isEmpty ? "0" : whole),
              let cents = Int(fraction.padding(toLength: 2, withPad: "0", startingAt: 0)) else { return nil }
        let minor = units * 100 + cents
        guard minor > 0 else { return nil }

        let words = upper.split { !$0.isLetter }.map(String.init) + upper.filter { "€$£".contains($0) }.map(String.init)
        return (minor, words.compactMap { names[$0] }.first ?? defaultCurrency)
    }
}
