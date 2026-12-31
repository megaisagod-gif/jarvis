import Foundation

/// The one JSON file. The app and its widgets share it through the App Group.
actor Disk {
    static let shared = Disk()

    static let groupID: String = {
        var id = Bundle.main.bundleIdentifier ?? "ritual"
        for suffix in [".widgets", ".watchkitapp"] where id.hasSuffix(suffix) { id.removeLast(suffix.count) }
        return "group." + id
    }()

    static let url: URL = {
        let files = FileManager.default
        let folder = files.containerURL(forSecurityApplicationGroupIdentifier: groupID)
            ?? files.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? files.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder.appendingPathComponent("ritual.json")
    }()

    /// Nil when there is no file yet. Throws when the file exists but can't be read, so nobody writes over it.
    static func read() throws -> AppData? {
        let raw: Data
        do { raw = try Data(contentsOf: url) } catch let e as CocoaError where e.code == .fileReadNoSuchFile { return nil }
        do { return try JSONDecoder().decode(AppData.self, from: raw) } catch {
            // Keep the damaged file for recovery and start again from what sync brings back.
            let copy = url.deletingLastPathComponent().appendingPathComponent("ritual-damaged-\(Int(Date().timeIntervalSince1970)).json")
            try FileManager.default.moveItem(at: url, to: copy)
            return nil
        }
    }

    /// Merges with what is on disk, because a widget may have written in the meantime.
    @discardableResult
    func save(_ data: AppData) throws -> AppData {
        try write(try Self.read().map { $0.merged(with: data) } ?? data)
    }

    @discardableResult
    func update(_ body: @Sendable (inout AppData) -> Void) throws -> AppData {
        var data = try Self.read() ?? AppData()
        body(&data)
        return try write(data)
    }

    private func write(_ data: AppData) throws -> AppData {
        try JSONEncoder().encode(data).write(to: Self.url, options: .atomic)
        return data
    }
}
