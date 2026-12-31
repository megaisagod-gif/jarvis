import Foundation

/// What the user chose. Everything else on screen is derived from it.
struct Look: Codable, Equatable {
    enum Appearance: String, Codable, CaseIterable { case system, light, dark }

    /// 0xRRGGBB
    var accent = 0xE2335D
    var background = 0xFF9FA6
    /// Waves on the big shape and on the ticks.
    var petals = 9
    var appearance = Appearance.system

    static let petalRange = 4...14

    static let presets: [(name: String, accent: Int, background: Int)] = [
        ("Zori", 0xE2335D, 0xFF9FA6),
        ("Ocean", 0x0A6FD6, 0x8FC9FF),
        ("Pădure", 0x1E8A4C, 0xA5DBAE),
        ("Lavandă", 0x7A3FE0, 0xC9B6FF),
        ("Nisip", 0xC2571A, 0xFFD0A0),
        ("Grafit", 0x2F2F3A, 0xC9C9D2),
    ]
}

/// Hue, saturation and brightness, each 0…1.
struct HSB: Equatable {
    var h: Double, s: Double, b: Double

    init(h: Double, s: Double, b: Double) {
        self.h = h - h.rounded(.down)
        self.s = min(max(s, 0), 1)
        self.b = min(max(b, 0), 1)
    }

    init(hex: Int) {
        let r = Double(hex >> 16 & 255) / 255, g = Double(hex >> 8 & 255) / 255, b = Double(hex & 255) / 255
        let top = max(r, g, b), d = top - min(r, g, b)
        var h = 0.0
        if d > 0 {
            if top == r { h = (g - b) / d } else if top == g { h = 2 + (b - r) / d } else { h = 4 + (r - g) / d }
        }
        self.init(h: h / 6, s: top == 0 ? 0 : d / top, b: top)
    }

    var rgb: (r: Double, g: Double, b: Double) {
        func f(_ n: Double) -> Double {
            let k = (n + h * 6).truncatingRemainder(dividingBy: 6)
            return b - b * s * max(0, min(k, 4 - k, 1))
        }
        return (f(5), f(3), f(1))
    }

    /// Relative luminance as WCAG defines it.
    var luminance: Double {
        func lin(_ v: Double) -> Double { v <= 0.03928 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4) }
        let c = rgb
        return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b)
    }

    func shifted(_ degrees: Double) -> HSB { HSB(h: h + degrees / 360, s: s, b: b) }

    static func contrast(_ a: HSB, _ b: HSB) -> Double {
        let x = a.luminance, y = b.luminance
        return (max(x, y) + 0.05) / (min(x, y) + 0.05)
    }
}

/// The colours on screen, for one appearance.
struct Palette: Equatable {
    var accent: HSB
    /// The other end of the accent gradient.
    var glow: HSB
    /// Text and symbols on top of the accent.
    var onAccent: HSB
    var ink: HSB
    /// Background blobs: main, warm, cool, highlight.
    var mesh: [HSB]

    init(_ look: Look, dark: Bool) {
        let picked = HSB(hex: look.accent)
        let bg = HSB(hex: look.background)
        let strength = min(1, bg.s / 0.35) // a grey pick stays grey
        let grey = 1 - strength // and needs real shadows, or everything turns white

        func blob(_ degrees: Double, _ s: Double, _ b: Double) -> HSB {
            HSB(h: bg.h + degrees / 360, s: s * strength, b: b)
        }
        // The cool corner leans towards violet from any starting hue, so blue never turns mint.
        let toViolet = (265 - bg.h * 360 + 540).truncatingRemainder(dividingBy: 360) - 180
        let cool = min(max(toViolet, -75), 75)
        mesh = dark
            ? [blob(0, 0.55, 0.24), blob(-30, 0.60, 0.36), blob(cool, 0.58, 0.27), blob(25, 0.55, 0.42)]
            : [blob(0, 0.38, 1 - 0.18 * grey), blob(30, 0.40, 1 - 0.10 * grey), blob(cool, 0.28, 1 - 0.26 * grey), blob(38, 0.24, 1 - 0.04 * grey)]

        ink = dark ? HSB(h: bg.h, s: 0.06 * strength, b: 1) : HSB(h: bg.h - 0.05, s: 0.64 * strength, b: 0.20)

        // Any colour can be picked, so move it until it stands out from the main background.
        var a = picked
        let ground = mesh[0]
        for _ in 0..<60 where HSB.contrast(a, ground) < (dark ? 4.5 : 3) {
            a = dark ? HSB(h: a.h, s: a.s - 0.02, b: a.b + 0.04) : HSB(h: a.h, s: a.s, b: a.b - 0.02)
        }
        accent = a
        let g = HSB(h: a.h + 28 / 360, s: a.s * 0.9, b: a.b + 0.12)
        glow = g
        let white = HSB(h: 0, s: 0, b: 1), black = HSB(h: a.h, s: 0.6, b: 0.12)
        let solid = a
        func worst(_ c: HSB) -> Double { min(HSB.contrast(c, solid), HSB.contrast(c, g)) }
        onAccent = worst(white) >= 2.6 || worst(white) >= worst(black) ? white : black
    }
}
