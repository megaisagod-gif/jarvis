import SwiftUI

extension Color {
    init(_ c: HSB) { self.init(hue: c.h, saturation: c.s, brightness: c.b) }
    init(hex: Int) { self.init(HSB(hex: hex)) }

    /// 0xRRGGBB, clamped to sRGB.
    var hex: Int {
        let c = resolve(in: EnvironmentValues())
        return [c.red, c.green, c.blue].reduce(0) { $0 << 8 | Int((min(max($1, 0), 1) * 255).rounded()) }
    }
}

struct Theme: Equatable {
    var palette: Palette
    var petals: Int

    init(_ look: Look = Look(), dark: Bool = false) {
        palette = Palette(look, dark: dark)
        petals = look.petals
    }

    var accent: Color { Color(palette.accent) }
    var onAccent: Color { Color(palette.onAccent) }
    var ink: Color { Color(palette.ink) }
    var ground: Color { Color(palette.mesh[0]) }
    var gradient: LinearGradient {
        LinearGradient(colors: [Color(palette.glow), accent], startPoint: .topLeading, endPoint: .bottomTrailing)
    }
}

extension EnvironmentValues {
    @Entry var theme = Theme()
}

/// A circle with soft waves. `amplitude` animates, so a circle can grow petals and lose them again.
struct PetalShape: Shape {
    var amplitude: Double
    var petals: Int

    var animatableData: Double {
        get { amplitude }
        set { amplitude = newValue }
    }

    func path(in rect: CGRect) -> Path {
        let radius = Double(min(rect.width, rect.height)) / 2
        var path = Path()
        for i in 0..<96 {
            let angle = Double(i) / 96 * 2 * .pi
            let r = radius * (1 - amplitude + amplitude * cos(Double(petals) * angle))
            let point = CGPoint(x: Double(rect.midX) + r * cos(angle), y: Double(rect.midY) + r * sin(angle))
            if i == 0 { path.move(to: point) } else { path.addLine(to: point) }
        }
        path.closeSubpath()
        return path
    }
}

/// The round tick that blooms when a task is done.
struct PetalTick: View {
    var done: Bool
    @Environment(\.theme) private var theme
    @Environment(\.accessibilityReduceMotion) private var calm

    var body: some View {
        let shape = PetalShape(amplitude: done ? 0.09 : 0, petals: theme.petals)
        ZStack {
            shape.fill(done ? theme.accent : .clear)
            shape.stroke(theme.accent, lineWidth: 2)
        }
        .rotationEffect(.degrees(done && !calm ? 80 : 0))
        .overlay {
            Image(systemName: "checkmark")
                .font(.system(size: 17, weight: .heavy))
                .foregroundStyle(theme.onAccent)
                .scaleEffect(done ? 1 : 0.2)
                .opacity(done ? 1 : 0)
        }
        .animation(calm ? nil : .bouncy(duration: 0.6, extraBounce: 0.2), value: done)
    }
}
