import AuthenticationServices
import CryptoKit
import Observation
import SwiftUI

struct Track: Equatable {
    var title: String
    var artist: String
    var cover: URL?
    var link: URL?
    var isPlaying: Bool
}

/// Shows and controls what plays on Spotify, through its Web API (sign-in with PKCE, no secret in the app).
/// Spotify requires Premium for this.
@MainActor @Observable
final class Spotify {
    static let shared = Spotify()
    static let redirect = "ritual-login://spotify"

    private(set) var track: Track?
    private(set) var isConnected = false
    private(set) var message: String?

    var clientID: String {
        didSet { UserDefaults.standard.set(clientID, forKey: "spotify.client") }
    }

    private struct Tokens: Codable {
        var access: String
        var refresh: String
        var expires: Date
    }

    private struct TokenReply: Decodable {
        var access_token: String
        var refresh_token: String?
        var expires_in: Double
    }

    private struct Playing: Decodable {
        struct Item: Decodable {
            struct Named: Decodable { var name: String }
            struct Album: Decodable { var images: [Picture] }
            struct Picture: Decodable { var url: String }
            var name: String
            var artists: [Named]?
            var album: Album?
            var external_urls: [String: String]?
        }
        var is_playing: Bool
        var item: Item?
    }

    private enum Failure: Error { case signedOut, http(Int) }

    @ObservationIgnored private var tokens: Tokens? {
        didSet {
            Keychain.set(tokens.flatMap { try? JSONEncoder().encode($0) }, for: "spotify")
            isConnected = tokens != nil
        }
    }

    private init() {
        clientID = UserDefaults.standard.string(forKey: "spotify.client") ?? ""
        if let raw = Keychain.get("spotify"), let saved = try? JSONDecoder().decode(Tokens.self, from: raw) {
            tokens = saved
            isConnected = true // didSet doesn't run in init
        }
    }

    func connect(_ web: WebAuthenticationSession) async {
        message = nil
        let verifier = Self.random(64), state = Self.random(16)
        let challenge = Self.base64(Data(SHA256.hash(data: Data(verifier.utf8))))
        var page = URLComponents(string: "https://accounts.spotify.com/authorize")!
        page.queryItems = [
            "client_id": clientID, "response_type": "code", "redirect_uri": Self.redirect, "state": state,
            "scope": "user-read-playback-state user-modify-playback-state",
            "code_challenge_method": "S256", "code_challenge": challenge,
        ].map { URLQueryItem(name: $0.key, value: $0.value) }
        do {
            let back = try await web.authenticate(using: page.url!, callbackURLScheme: "ritual-login")
            let items = URLComponents(url: back, resolvingAgainstBaseURL: false)?.queryItems ?? []
            func value(_ name: String) -> String? { items.first { $0.name == name }?.value }
            guard value("state") == state, let code = value("code") else {
                message = "Spotify nu a confirmat conectarea."
                return
            }
            try await exchange(["grant_type": "authorization_code", "code": code, "redirect_uri": Self.redirect, "code_verifier": verifier])
            await refresh()
        } catch let e as ASWebAuthenticationSessionError where e.code == .canceledLogin {
            return
        } catch {
            message = "Conectarea nu a mers. Verifică Client ID-ul și adresa de redirect."
        }
    }

    func disconnect() {
        tokens = nil
        track = nil
        message = nil
    }

    func refresh() async {
        guard tokens != nil else { return }
        do {
            let raw = try await call("GET", "me/player")
            guard !raw.isEmpty else { // 204: nothing is playing
                track = nil
                message = nil
                return
            }
            let now = try JSONDecoder().decode(Playing.self, from: raw)
            track = now.item.map {
                Track(title: $0.name, artist: ($0.artists ?? []).map(\.name).joined(separator: ", "),
                      cover: $0.album?.images.first.flatMap { URL(string: $0.url) },
                      link: $0.external_urls?["spotify"].flatMap(URL.init), isPlaying: now.is_playing)
            }
            message = nil
        } catch { explain(error) }
    }

    func playPause() async {
        await command("PUT", track?.isPlaying == true ? "me/player/pause" : "me/player/play")
    }

    func next() async { await command("POST", "me/player/next") }

    private func command(_ method: String, _ path: String) async {
        do {
            _ = try await call(method, path)
            try await Task.sleep(for: .milliseconds(400)) // Spotify needs a moment before it reports the change
            await refresh()
        } catch { explain(error) }
    }

    private func explain(_ error: Error) {
        switch error {
        case Failure.signedOut: message = "Reconectează Spotify din Profil."
        case Failure.http(403): message = "Spotify cere Premium pentru asta."
        case Failure.http(404): message = "Pornește muzica în Spotify, apoi o controlezi de aici."
        case Failure.http(429): message = "Prea multe cereri. Încearcă în câteva minute."
        case is CancellationError: break
        default: message = "Nu pot ajunge la Spotify acum."
        }
    }

    private func call(_ method: String, _ path: String) async throws -> Data {
        guard let current = tokens else { throw Failure.signedOut }
        if current.expires < .now.addingTimeInterval(60) {
            try await exchange(["grant_type": "refresh_token", "refresh_token": current.refresh])
        }
        guard let access = tokens?.access else { throw Failure.signedOut }
        var request = URLRequest(url: URL(string: "https://api.spotify.com/v1/\(path)")!)
        request.httpMethod = method
        request.setValue("Bearer \(access)", forHTTPHeaderField: "Authorization")
        let (body, reply) = try await URLSession.shared.data(for: request)
        let status = (reply as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401 {
            tokens = nil
            throw Failure.signedOut
        }
        guard (200..<300).contains(status) else { throw Failure.http(status) }
        return body
    }

    private func exchange(_ fields: [String: String]) async throws {
        var form = fields
        form["client_id"] = clientID
        var safe = CharacterSet.alphanumerics
        safe.insert(charactersIn: "-._~")
        var request = URLRequest(url: URL(string: "https://accounts.spotify.com/api/token")!)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        request.httpBody = Data(form.map { "\($0.key)=\($0.value.addingPercentEncoding(withAllowedCharacters: safe) ?? "")" }
            .joined(separator: "&").utf8)
        let (body, reply) = try await URLSession.shared.data(for: request)
        let status = (reply as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else {
            if status == 400, fields["grant_type"] == "refresh_token" {
                tokens = nil
                throw Failure.signedOut
            }
            throw Failure.http(status)
        }
        let new = try JSONDecoder().decode(TokenReply.self, from: body)
        guard let refresh = new.refresh_token ?? tokens?.refresh else { throw Failure.signedOut }
        tokens = Tokens(access: new.access_token, refresh: refresh, expires: .now.addingTimeInterval(new.expires_in))
    }

    private static func random(_ count: Int) -> String {
        base64(Data((0..<count).map { _ in UInt8.random(in: .min ... .max) }))
    }

    private static func base64(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
}

enum Keychain {
    private static func query(_ key: String) -> [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: "ritual", kSecAttrAccount: key]
    }

    static func set(_ data: Data?, for key: String) {
        SecItemDelete(query(key) as CFDictionary)
        guard let data else { return }
        var item = query(key)
        item[kSecValueData] = data
        item[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(item as CFDictionary, nil)
    }

    static func get(_ key: String) -> Data? {
        var item = query(key)
        item[kSecReturnData] = true
        var result: CFTypeRef?
        return SecItemCopyMatching(item as CFDictionary, &result) == errSecSuccess ? result as? Data : nil
    }
}
