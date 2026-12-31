import Observation
import SwiftUI
#if canImport(WidgetKit)
import WidgetKit
#endif

@MainActor @Observable
final class Store {
    static let shared = Store()

    private(set) var data = AppData()
    private(set) var today = Day(.now)
    private(set) var summary = Summary()
    /// Shown to the user when something can't be saved.
    private(set) var problem: String?

    @ObservationIgnored private var saving: Task<Void, Never>?
    @ObservationIgnored private var canWrite = true

    private init() {
        do { data = try Disk.read() ?? AppData() } catch {
            canWrite = false
            problem = "Nu pot citi datele. Repornește aplicația; nu am șters nimic."
        }
        data.addPresetsIfNeeded(today: today)
        refresh()
    }

    /// Starts syncing. Called once, when the app opens.
    func start() {
        WatchLink.shared.start { [weak self] in self?.receive($0) }
        Cloud.start { [weak self] in self?.receive($0) }
    }

    func change(_ body: (inout AppData) -> Void) {
        body(&data)
        refresh()
        scheduleSave()
    }

    /// Picks up a new day and anything a widget or shortcut wrote.
    func reload() {
        today = Day(.now)
        if canWrite, let disk = try? Disk.read() { receive(disk) } else { refresh() }
    }

    func receive(_ other: AppData) {
        let merged = data.merged(with: other)
        if merged != data {
            data = merged
            scheduleSave()
        }
        refresh()
    }

    /// Saves right away, for when the app goes to the background.
    func flush() {
        saving?.cancel()
        saving = Task { await save() }
    }

    private func refresh() {
        let new = data.summary(today: today)
        if new != summary { summary = new }
    }

    /// Waits a moment, so dragging a colour doesn't write the file sixty times a second.
    private func scheduleSave() {
        saving?.cancel()
        saving = Task {
            try? await Task.sleep(for: .milliseconds(350))
            if !Task.isCancelled { await save() }
        }
    }

    private func save() async {
        guard canWrite else { return }
        do {
            let saved = try await Disk.shared.save(data)
            problem = nil
            let merged = data.merged(with: saved)
            if merged != data {
                data = merged
                refresh()
            }
        } catch {
            problem = "Nu am putut salva: \(error.localizedDescription)"
            return
        }
        WatchLink.shared.send(data)
        Cloud.send(data)
        #if os(iOS) || os(macOS)
        WidgetCenter.shared.reloadAllTimelines()
        await Reminders.reschedule(data)
        #endif
    }
}
