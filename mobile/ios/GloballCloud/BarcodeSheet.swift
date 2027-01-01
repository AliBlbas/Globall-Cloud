#if os(iOS)
import SwiftUI
import AVFoundation
import UIKit

struct BarcodeSheet: View {
    let w: Words
    let finish: (String?) -> Void
    @State private var denied = false

    var body: some View {
        ZStack {
            Palette.night.ignoresSafeArea()
            if denied {
                VStack(spacing: 20) {
                    Text(w.cameraDenied).font(.headline).multilineTextAlignment(.center)
                    Button(w.back) { finish(nil) }.buttonStyle(.borderedProminent)
                    Button(w.deviceSettings) {
                        if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                    }
                }.padding(20)
            } else {
                CameraPreview(scanned: { finish($0) }, unavailable: { denied = true })
                RoundedRectangle(cornerRadius: 18)
                    .stroke(Palette.aqua, lineWidth: 2)
                    .frame(maxWidth: 580, maxHeight: 175).padding(24).allowsHitTesting(false)
                VStack {
                    HStack {
                        Button(w.cancel) { finish(nil) }.buttonStyle(.borderedProminent)
                        Spacer()
                    }
                    Spacer()
                    Text(w.cameraHint).font(.headline).multilineTextAlignment(.center)
                        .padding(18).background(Palette.night.opacity(0.87)).cornerRadius(16)
                }.padding()
            }
        }.foregroundStyle(.white)
    }
}

private struct CameraPreview: UIViewControllerRepresentable {
    let scanned: (String) -> Void
    let unavailable: () -> Void

    func makeUIViewController(context: Context) -> LabelReader {
        let reader = LabelReader()
        reader.scanned = scanned
        reader.unavailable = unavailable
        return reader
    }
    func updateUIViewController(_ controller: LabelReader, context: Context) {}
    static func dismantleUIViewController(_ controller: LabelReader, coordinator: ()) { controller.stop() }
}

private final class LabelReader: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    var scanned: ((String) -> Void)?
    var unavailable: (() -> Void)?
    private let camera = AVCaptureSession()
    private let work = DispatchQueue(label: "com.globallcloud.mobile.labels")
    private var preview: AVCaptureVideoPreviewLayer?
    private var done = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        AVCaptureDevice.requestAccess(for: .video) { [weak self] allowed in
            DispatchQueue.main.async {
                guard let self, !self.done else { return }
                if allowed { self.start() } else { self.unavailable?() }
            }
        }
    }
    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        preview?.frame = view.bounds
        if let connection = preview?.connection, connection.isVideoOrientationSupported,
           let orientation = view.window?.windowScene?.interfaceOrientation {
            switch orientation {
            case .landscapeLeft: connection.videoOrientation = .landscapeLeft
            case .landscapeRight: connection.videoOrientation = .landscapeRight
            case .portraitUpsideDown: connection.videoOrientation = .portraitUpsideDown
            default: connection.videoOrientation = .portrait
            }
        }
    }
    private func start() {
        guard let device = AVCaptureDevice.default(for: .video),
              let input = try? AVCaptureDeviceInput(device: device),
              camera.canAddInput(input) else { unavailable?(); return }
        camera.addInput(input)
        let output = AVCaptureMetadataOutput()
        guard camera.canAddOutput(output) else { unavailable?(); return }
        camera.addOutput(output)
        let formats: [AVMetadataObject.ObjectType] = [.code128,.code39,.code93,.ean8,.ean13,.upce,.interleaved2of5,.qr,.dataMatrix,.pdf417]
        let supported = formats.filter { output.availableMetadataObjectTypes.contains($0) }
        guard !supported.isEmpty else { unavailable?(); return }
        output.metadataObjectTypes = supported
        output.setMetadataObjectsDelegate(self, queue: .main)
        let layer = AVCaptureVideoPreviewLayer(session: camera)
        layer.videoGravity = .resizeAspectFill
        view.layer.addSublayer(layer)
        preview = layer
        view.setNeedsLayout()
        let session = camera
        work.async { session.startRunning() }
    }
    func stop() {
        done = true
        let session = camera
        work.async { if session.isRunning { session.stopRunning() } }
    }
    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection) {
        guard !done, let layer = preview else { return }
        let bounds = view.bounds
        let target = CGRect(x: bounds.midX - min(290,bounds.width/2-24), y: bounds.midY-88, width: min(580,bounds.width-48), height: 176)
        let labels = objects.compactMap { item -> AVMetadataMachineReadableCodeObject? in
            guard let transformed = layer.transformedMetadataObject(for: item) as? AVMetadataMachineReadableCodeObject,
                  let value = transformed.stringValue, !value.isEmpty,
                  target.contains(CGPoint(x: transformed.bounds.midX, y: transformed.bounds.midY)) else { return nil }
            return transformed
        }
        guard let label = labels.min(by: { abs($0.bounds.midY-bounds.midY) < abs($1.bounds.midY-bounds.midY) }),
              let code = label.stringValue else { return }
        stop()
        scanned?(code)
    }
}
#endif
