import Foundation
#if canImport(WatchConnectivity)
import WatchConnectivity
#endif

enum Packed {
    static func pack(_ data: AppData) -> Data? {
        guard let json = try? JSONEncoder().encode(data) else { return nil }
        return try? (json as NSData).compressed(using: .zlib) as Data
    }

    static func unpack(_ raw: Data) -> AppData? {
        guard let json = try? (raw as NSData).decompressed(using: .zlib) as Data else { return nil }
        return try? JSONDecoder().decode(AppData.self, from: json)
    }
}

/// Sync between the user's own devices through iCloud. Needs a paid developer account.
@MainActor
enum Cloud {
    #if TIER_Pro
    private static let key = "data"
    private static let limit = 1_000_000 // iCloud's cap for this kind of storage
    private static var observer: NSObjectProtocol?

    static func start(_ receive: @escaping @MainActor (AppData) -> Void) {
        let cloud = NSUbiquitousKeyValueStore.default
        observer = NotificationCenter.default.addObserver(
            forName: NSUbiquitousKeyValueStore.didChangeExternallyNotification, object: cloud, queue: .main
        ) { _ in
            MainActor.assumeIsolated { pull(receive) }
        }
        cloud.synchronize()
        pull(receive)
    }

    private static func pull(_ receive: @MainActor (AppData) -> Void) {
        if let raw = NSUbiquitousKeyValueStore.default.data(forKey: key), let data = Packed.unpack(raw) { receive(data) }
    }

    static func send(_ data: AppData) {
        guard let raw = Packed.pack(data), raw.count < limit else { return }
        NSUbiquitousKeyValueStore.default.set(raw, forKey: key)
    }
    #else
    static func start(_ receive: @escaping @MainActor (AppData) -> Void) {}
    static func send(_ data: AppData) {}
    #endif
}

/// iPhone and Apple Watch talk directly. Works with a free account too.
#if canImport(WatchConnectivity)
final class WatchLink: NSObject, WCSessionDelegate {
    @MainActor static let shared = WatchLink()
    @MainActor private var receive: ((AppData) -> Void)?
    @MainActor private var waiting: AppData?

    @MainActor func start(_ receive: @escaping @MainActor (AppData) -> Void) {
        self.receive = receive
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    @MainActor func send(_ data: AppData) {
        guard WCSession.isSupported() else { return }
        guard WCSession.default.activationState == .activated else {
            waiting = data
            return
        }
        guard let raw = Packed.pack(data) else { return }
        try? WCSession.default.updateApplicationContext(["data": raw])
    }

    private func take(_ context: [String: Any]) {
        guard let raw = context["data"] as? Data, let data = Packed.unpack(raw) else { return }
        Task { @MainActor in self.receive?(data) }
    }

    func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        take(session.receivedApplicationContext)
        Task { @MainActor in
            if let data = self.waiting {
                self.waiting = nil
                self.send(data)
            }
        }
    }

    func session(_ session: WCSession, didReceiveApplicationContext context: [String: Any]) { take(context) }

    #if os(iOS)
    func sessionDidBecomeInactive(_ session: WCSession) {}
    func sessionDidDeactivate(_ session: WCSession) { session.activate() }
    #endif
}
#else
@MainActor
final class WatchLink {
    static let shared = WatchLink()
    func start(_ receive: @escaping @MainActor (AppData) -> Void) {}
    func send(_ data: AppData) {}
}
#endif
