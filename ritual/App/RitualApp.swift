import SwiftUI

@main
struct RitualApp: App {
    @State private var store = Store.shared

    init() {
        Reminders.prepare()
        Store.shared.start()
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .environment(Spotify.shared)
                .environment(\.locale, Locale(identifier: "ro_RO"))
                .preferredColorScheme(store.data.profile.look.colorScheme)
        }
        #if os(macOS)
        .defaultSize(width: 980, height: 760)
        #endif
    }
}

extension Look {
    var colorScheme: ColorScheme? {
        switch appearance {
        case .system: nil
        case .light: .light
        case .dark: .dark
        }
    }
}

enum Page: Hashable { case today, rewards, money, activity, profile }

struct RootView: View {
    @Environment(Store.self) private var store
    @Environment(\.colorScheme) private var scheme
    @Environment(\.scenePhase) private var phase
    @AppStorage("onboarded") private var onboarded = false
    @AppStorage("celebrated") private var celebrated = 0
    @State private var page = Page.today
    @State private var party: Celebration?

    var body: some View {
        TabView(selection: $page) {
            Tab("Azi", systemImage: "sun.max.fill", value: Page.today) { TodayView() }
            Tab("Recompense", systemImage: "gift.fill", value: Page.rewards) { RewardsView() }
            Tab("Bani", systemImage: "creditcard.fill", value: Page.money) { MoneyView() }
            Tab("Activitate", systemImage: "heart.fill", value: Page.activity) { ActivityView() }
            Tab("Profil", systemImage: "person.fill", value: Page.profile) { ProfileView() }
        }
        .tabViewStyle(.sidebarAdaptable)
        .overlay {
            if !onboarded {
                OnboardingView { withAnimation(.smooth(duration: 0.6)) { onboarded = true } }
                    .transition(.opacity.combined(with: .scale(scale: 1.06)))
            }
        }
        .overlay {
            if let party {
                CelebrationView(letter: party) { withAnimation(.smooth(duration: 0.5)) { self.party = nil } }
                    .transition(.opacity)
            }
        }
        .fontDesign(.rounded)
        .tint(theme.accent)
        .foregroundStyle(theme.ink)
        .environment(\.theme, theme)
        .animation(.smooth(duration: 0.6), value: theme)
        .onChange(of: store.data.status(of: store.today)) { old, new in
            guard new == .done, old != .done, celebrated != store.today.key else { return }
            celebrated = store.today.key
            let letter = Celebration.make(store.data, day: store.today)
            Task {
                try? await Task.sleep(for: .milliseconds(700)) // let the last tick bloom first
                party = letter
            }
        }
        .onChange(of: phase, initial: true) { _, new in
            switch new {
            case .active: wake()
            case .background: store.flush()
            default: break
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: .NSCalendarDayChanged).receive(on: RunLoop.main)) { _ in wake() }
    }

    private var theme: Theme { Theme(store.data.profile.look, dark: scheme == .dark) }

    private func wake() {
        store.reload()
        Task {
            #if os(iOS)
            await Health.refresh()
            #endif
            await Spotify.shared.refresh()
        }
    }
}
