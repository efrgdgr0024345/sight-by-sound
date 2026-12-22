import ARKit
import SceneKit
import SwiftUI
import UniformTypeIdentifiers

@main
struct SightMeasure: App {
    var body: some Scene {
        WindowGroup { MeasureView() }
    }
}

// The desktop viewer treats a local snapshot as a single scan in metres.
// ARKit uses +Y up and -Z forward. The point viewer puts height last.
struct SurfacePoint: Encodable {
    let x, y, height: Float
    let name: String
    let time: Int64
    let source = "surface"
    let survey = 1

    init(_ position: SIMD3<Float>, name: String) {
        x = position.x
        y = position.z
        height = position.y
        self.name = name
        time = Int64(Date().timeIntervalSince1970 * 1000)
    }

    var position: SIMD3<Float> { SIMD3(x, height, y) }
}

struct Snapshot: Encodable {
    let schema = "sbs.points/1"
    let frame = "local"
    let name = "iPhone surface measurement"
    let points: [SurfacePoint]
}

struct Export: FileDocument {
    static var readableContentTypes: [UTType] { [.json] }
    let data: Data
    init(_ points: [SurfacePoint]) throws {
        data = try JSONEncoder().encode(Snapshot(points: points))
    }
    init(configuration: ReadConfiguration) throws {
        throw CocoaError(.fileReadUnsupportedScheme)
    }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: data)
    }
}

@MainActor
final class MeasureModel: NSObject, ObservableObject, ARSessionDelegate {
    let view = ARSCNView(frame: .zero)
    @Published var points: [SurfacePoint] = []
    @Published var message = "Move slowly to let the phone find a flat surface."
    private var markers: [SCNNode] = []
    private var active = false

    func start() {
        guard !active else { return }
        guard ARWorldTrackingConfiguration.isSupported else {
            message = "World tracking unavailable on this device."
            return
        }
        reset()
        active = true
        let config = ARWorldTrackingConfiguration()
        config.planeDetection = [.horizontal, .vertical]
        config.worldAlignment = .gravity
        view.session.delegate = self
        view.session.run(config, options: [.resetTracking, .removeExistingAnchors])
    }

    func pause() {
        active = false
        view.session.pause()
        reset()
    }

    func reset() {
        for marker in markers { marker.removeFromParentNode() }
        markers.removeAll()
        points.removeAll()
        message = "Move slowly, then tap a flat surface or use the centre cross."
    }

    private func announce(_ text: String) {
        message = text
        UIAccessibility.post(notification: .announcement, argument: text)
    }

    func mark(at tap: CGPoint? = nil) {
        guard points.count < 2 else { return }
        guard active, let frame = view.session.currentFrame,
              case .normal = frame.camera.trackingState,
              abs(CACurrentMediaTime() - frame.timestamp) < 0.3 else {
            reset()
            announce("Tracking unavailable. Start the measurement again.")
            return
        }
        let centre = CGPoint(x: view.bounds.midX, y: view.bounds.midY)
        guard let query = view.raycastQuery(from: tap ?? centre,
                                            allowing: .existingPlaneGeometry, alignment: .any),
              let hit = view.session.raycast(query).first else {
            announce("No mapped surface here. Scan slowly and try again.")
            return
        }
        let column = hit.worldTransform.columns.3
        let p = SIMD3<Float>(column.x, column.y, column.z)
        let range = simd_distance(p, query.origin)
        guard (0.25...6).contains(range) else {
            announce("Surface out of range.")
            return
        }
        let sphere = SCNSphere(radius: 0.008)
        sphere.firstMaterial?.diffuse.contents = UIColor.systemYellow
        sphere.firstMaterial?.lightingModel = .constant
        let marker = SCNNode(geometry: sphere)
        marker.simdPosition = p
        view.scene.rootNode.addChildNode(marker)
        markers.append(marker)
        points.append(SurfacePoint(p, name: points.isEmpty ? "Start" : "End"))
        if points.count == 1 {
            announce("Start marked. Select the second point.")
        } else {
            let metres = simd_distance(points[0].position, p)
            announce(String(format: "Approximate straight-line distance %.2f metres", metres))
        }
    }

    // Crossing a tracking gap could combine different coordinate systems.
    private func invalidate(_ reason: String, force: Bool = false) {
        guard active, force || points.count == 1 else { return }
        reset()
        announce(reason)
    }

    nonisolated func session(_ session: ARSession, cameraDidChangeTrackingState camera: ARCamera) {
        if case .normal = camera.trackingState { return }
        Task { @MainActor in self.invalidate("Tracking changed. Start again.") }
    }

    nonisolated func sessionWasInterrupted(_ session: ARSession) {
        Task { @MainActor in self.invalidate("Scan interrupted.", force: true) }
    }

    nonisolated func session(_ session: ARSession, didFailWithError error: Error) {
        Task { @MainActor in
            self.invalidate("AR session failed. Check camera permission and restart.", force: true)
            self.active = false
        }
    }
}

struct Camera: UIViewRepresentable {
    let model: MeasureModel
    func makeUIView(context: Context) -> ARSCNView { model.view }
    func updateUIView(_ uiView: ARSCNView, context: Context) {}
}

struct MeasureView: View {
    @StateObject private var model = MeasureModel()
    @Environment(\.scenePhase) private var phase
    @State private var output: Export?
    @State private var exporting = false

    var body: some View {
        VStack(spacing: 12) {
            Text(model.message).font(.headline).multilineTextAlignment(.center)
            Camera(model: model)
                .contentShape(Rectangle())
                .onTapGesture(coordinateSpace: .local) { position in model.mark(at: position) }
                .overlay {
                    Image(systemName: "plus").font(.largeTitle.bold())
                        .foregroundColor(.white).shadow(radius: 2)
                        .allowsHitTesting(false)
                }
                .accessibilityHidden(true)
            HStack {
                if model.points.count == 2 {
                    Button("Export points") {
                        do {
                            output = try Export(model.points)
                            exporting = true
                        } catch { model.message = "Could not encode these points." }
                    }
                } else {
                    Button(model.points.isEmpty ? "Mark start" : "Mark end") { model.mark() }
                }
                Button("Reset") { model.reset() }
            }
            .buttonStyle(.borderedProminent).controlSize(.large)
            Text("Experimental · Flat surfaces only · Never use for navigation.").font(.footnote)
        }
        .padding(.vertical)
        .onAppear { if phase == .active { model.start() } }
        .onChange(of: phase) { state in
            if state == .active { model.start() } else { model.pause() }
        }
        .onDisappear { model.pause() }
        .fileExporter(isPresented: $exporting, document: output, contentType: .json,
                      defaultFilename: "sbs-points-iphone") { result in
            output = nil
            if case .failure = result { model.message = "Export failed." }
        }
    }
}
