// swift-tools-version:5.9
// Only for testing the logic (`swift test`). The apps compile these same files directly.
import PackageDescription

let package = Package(
    name: "RitualCore",
    targets: [
        .target(name: "RitualCore"),
        .testTarget(name: "RitualCoreTests", dependencies: ["RitualCore"]),
    ]
)
