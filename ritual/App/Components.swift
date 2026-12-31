import SwiftUI

/// The coloured ground behind every screen.
struct Backdrop: View {
    @Environment(\.theme) private var theme

    var body: some View {
        let m = theme.palette.mesh.map { Color($0) }
        MeshGradient(width: 3, height: 3, points: [
            [0, 0], [0.5, 0], [1, 0], [0, 0.45], [0.6, 0.4], [1, 0.55], [0, 1], [0.5, 1], [1, 1],
        ], colors: [m[0], m[3], m[3], m[1], m[0], m[0], m[0], m[2], m[2]])
        .ignoresSafeArea()
    }
}

/// A scrolling screen with the shared look.
struct Screen<Content: View>: View {
    @ViewBuilder var content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) { content }
                .padding(.horizontal, 18)
                .padding(.top, 14)
                .padding(.bottom, 110)
                .frame(maxWidth: 640)
                .frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden)
        .background { Backdrop() }
    }
}

struct Heading: View {
    var text: String
    init(_ text: String) { self.text = text }
    var body: some View { Text(text).font(.title3.bold()).padding(.top, 16).padding(.leading, 4) }
}

struct Title: View {
    var text: String
    init(_ text: String) { self.text = text }
    var body: some View { Text(text).font(.largeTitle.bold()).accessibilityAddTraits(.isHeader) }
}

extension View {
    /// Plain translucent cards; glass stays on the controls, so long lists scroll at full speed.
    func card() -> some View {
        padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(CardGround())
    }
}

private struct CardGround: View {
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 26, style: .continuous)
        shape.fill(.white.opacity(scheme == .dark ? 0.09 : 0.5))
            .overlay(shape.strokeBorder(.white.opacity(scheme == .dark ? 0.16 : 0.6)))
    }
}

/// The big shape. Its petals melt into a circle as `progress` reaches 1.
struct Bloom: View {
    var progress: Double
    var number: String
    var caption: String
    @Environment(\.theme) private var theme
    @Environment(\.accessibilityReduceMotion) private var calm
    @State private var turning = false

    var body: some View {
        PetalShape(amplitude: 0.13 * (1 - progress), petals: theme.petals)
            .fill(theme.gradient)
            .animation(calm ? nil : .bouncy(duration: 0.9, extraBounce: 0.15), value: progress)
            .rotationEffect(.degrees(turning ? 360 : 0))
            .animation(calm ? nil : .linear(duration: 40).repeatForever(autoreverses: false), value: turning)
            .frame(width: 250, height: 250)
            .overlay {
                VStack(spacing: 0) {
                    Text(number).font(.system(size: 60, weight: .heavy, design: .rounded))
                        .contentTransition(.numericText())
                    Text(caption).font(.headline)
                }
                .foregroundStyle(theme.onAccent)
                .animation(.snappy, value: number)
            }
            .frame(maxWidth: .infinity)
            .onAppear { if !calm { turning = true } }
            .accessibilityElement(children: .combine)
    }
}

struct Bar: View {
    var value: Double
    @Environment(\.theme) private var theme

    var body: some View {
        Capsule().fill(theme.ink.opacity(0.12)).frame(height: 10)
            .overlay(alignment: .leading) {
                GeometryReader { g in
                    Capsule().fill(theme.accent).frame(width: g.size.width * min(max(value, 0), 1))
                }
            }
            .clipShape(Capsule())
            .animation(.smooth(duration: 0.7), value: value)
            .accessibilityHidden(true)
    }
}

struct Metric: View {
    var name: String
    var value: String
    var goal = ""
    var progress: Double

    var body: some View {
        VStack(spacing: 6) {
            HStack {
                Text(name)
                Spacer()
                Text(value).bold()
                if !goal.isEmpty { Text(goal).font(.footnote).opacity(0.75) }
            }
            Bar(value: progress)
        }
        .accessibilityElement(children: .combine)
    }
}

struct RowIcon: View {
    var symbol: String
    @Environment(\.theme) private var theme
    var body: some View {
        Image(systemName: symbol).font(.body.weight(.semibold))
            .frame(width: 44, height: 44)
            .background(theme.ink.opacity(0.08), in: .rect(cornerRadius: 15, style: .continuous))
            .accessibilityHidden(true)
    }
}

/// Filled button in the user's colour.
struct AccentButton: ButtonStyle {
    var wide = false
    @Environment(\.theme) private var theme
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.bold())
            .padding(.horizontal, 20)
            .frame(maxWidth: wide ? .infinity : nil, minHeight: 44)
            .background(theme.accent, in: .capsule)
            .foregroundStyle(theme.onAccent)
            .opacity(enabled ? 1 : 0.35)
            .scaleEffect(configuration.isPressed ? 0.95 : 1)
            .animation(.bouncy(duration: 0.35), value: configuration.isPressed)
    }
}

/// For whole rows and cards that can be pressed.
struct PressButton: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(.rect)
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.bouncy(duration: 0.35), value: configuration.isPressed)
    }
}

/// A glass button that turns into a form, as one piece of glass.
struct MorphingAdd<Form: View>: View {
    var label: String
    @ViewBuilder var form: (_ close: @escaping () -> Void) -> Form
    @State private var open = false
    @Namespace private var glass
    @Environment(\.theme) private var theme

    var body: some View {
        GlassEffectContainer(spacing: 20) {
            if open {
                VStack(alignment: .leading, spacing: 14) {
                    HStack {
                        Text(label).font(.title2.bold())
                        Spacer()
                        Button("Închide", systemImage: "xmark") { set(false) }
                            .labelStyle(.iconOnly)
                            .buttonStyle(PressButton())
                            .frame(width: 44, height: 44)
                    }
                    form { set(false) }
                }
                .padding(20)
                .frame(maxWidth: 420)
                .glassEffect(.regular.tint(theme.ground.opacity(0.75)), in: .rect(cornerRadius: 36))
                .glassEffectID("add", in: glass)
            } else {
                Button { set(true) } label: {
                    Image(systemName: "plus").font(.title2.bold()).frame(width: 60, height: 60).contentShape(.circle)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(label)
                .glassEffect(.regular.interactive(), in: .circle)
                .glassEffectID("add", in: glass)
            }
        }
        .padding(16)
    }

    private func set(_ value: Bool) {
        withAnimation(.bouncy(duration: 0.5)) { open = value }
    }
}

/// A number typed by the user, with a label.
struct Field: View {
    var label: String
    @Binding var text: String
    var prompt = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(label).font(.subheadline.weight(.semibold))
            TextField(label, text: $text, prompt: Text(prompt))
                .textFieldStyle(.plain)
                .padding(.horizontal, 14)
                .frame(height: 48)
                .background(.white.opacity(0.25), in: .rect(cornerRadius: 16, style: .continuous))
        }
    }
}

/// Wraps children onto new lines, for chips.
struct Flow: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = place(subviews, width: proposal.width ?? 340)
        return CGSize(width: proposal.width ?? 340, height: rows.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (view, point) in zip(subviews, place(subviews, width: bounds.width).points) {
            view.place(at: CGPoint(x: bounds.minX + point.x, y: bounds.minY + point.y),
                       proposal: ProposedViewSize(width: bounds.width, height: nil))
        }
    }

    private func place(_ views: Subviews, width: CGFloat) -> (points: [CGPoint], height: CGFloat) {
        var points: [CGPoint] = [], x: CGFloat = 0, y: CGFloat = 0, line: CGFloat = 0
        for view in views {
            let size = view.sizeThatFits(ProposedViewSize(width: width, height: nil))
            if x > 0, x + size.width > width {
                x = 0
                y += line + spacing
                line = 0
            }
            points.append(CGPoint(x: x, y: y))
            x += size.width + spacing
            line = max(line, size.height)
        }
        return (points, y + line)
    }
}

struct Chip: View {
    var text: String
    var symbol: String?
    var isOn: Bool
    var action: () -> Void
    @Environment(\.theme) private var theme

    var body: some View {
        Button(action: action) {
            HStack(spacing: 7) {
                if let symbol { Image(systemName: symbol) }
                Text(text)
            }
            .font(.subheadline.weight(.semibold))
            .padding(.horizontal, 15)
            .frame(minHeight: 44)
            .background(isOn ? theme.accent : theme.ink.opacity(0.08), in: .capsule)
            .foregroundStyle(isOn ? theme.onAccent : theme.ink)
        }
        .buttonStyle(PressButton())
        .animation(.smooth(duration: 0.25), value: isOn)
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }
}

enum Clock {
    static func text(_ minute: Int) -> String { String(format: "%02d:%02d", minute / 60, minute % 60) }

    static func binding(_ minute: Binding<Int>) -> Binding<Date> {
        Binding {
            Day(.now).date(minute: minute.wrappedValue)
        } set: {
            let c = Calendar.current.dateComponents([.hour, .minute], from: $0)
            minute.wrappedValue = (c.hour ?? 0) * 60 + (c.minute ?? 0)
        }
    }
}

func money(_ minor: Int, _ currency: String) -> String {
    (Decimal(minor) / 100).formatted(.currency(code: currency).locale(Locale(identifier: "ro_RO")))
}

/// "RON 120, EUR 7": one amount per currency, the user's own first.
func money(_ totals: [String: Int], main: String) -> String {
    if totals.isEmpty { return money(0, main) }
    return totals.sorted { ($0.key != main, $0.key) < ($1.key != main, $1.key) }
        .map { money($0.value, $0.key) }.joined(separator: " + ")
}

private func < (a: (Bool, String), b: (Bool, String)) -> Bool {
    a.0 == b.0 ? a.1 < b.1 : !a.0
}
