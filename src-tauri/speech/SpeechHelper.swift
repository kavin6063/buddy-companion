// speech-helper: on-device macOS speech recognition, streamed as JSON lines on stdout.
// Built by build.rs into a Tauri sidecar; lib.rs spawns it for each listening session.
//
//   speech-helper [--locale=en-US] [--pause=1500] [--silence=8000] [--max=30000] [--allow-server]
//   stdin: "stop" finishes with what was heard so far, "cancel" quits without a result.
//
// Lines: {"type":"listening","onDevice":true} · {"type":"partial","text":…} · {"type":"level","value":0-1}
//        {"type":"final","text":…} · {"type":"error","code":…,"message":…}
import AVFoundation
import Foundation
import Speech

/// macOS blames the *launching app* for privacy prompts (here: Buddy, or in `tauri dev` the editor whose terminal
/// started it) and kills us if that app lacks the usage strings. Re-launching ourselves with "disclaim" makes this
/// helper its own responsible process, judged by the Info.plist embedded in this binary.
func relaunchDisclaimed() {
    if getenv("BUDDY_SPEECH_DISCLAIMED") != nil { return }
    guard let sym = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "responsibility_spawnattrs_setdisclaim") else { return }
    typealias SetDisclaim = @convention(c) (UnsafeMutablePointer<posix_spawnattr_t?>, Int32) -> Int32
    var attr: posix_spawnattr_t?
    posix_spawnattr_init(&attr)
    defer { posix_spawnattr_destroy(&attr) }
    guard unsafeBitCast(sym, to: SetDisclaim.self)(&attr, 1) == 0 else { return }
    setenv("BUDDY_SPEECH_DISCLAIMED", "1", 1)
    var size: UInt32 = 0
    _NSGetExecutablePath(nil, &size)
    var buf = [CChar](repeating: 0, count: Int(size))
    guard _NSGetExecutablePath(&buf, &size) == 0 else { return }
    var argv: [UnsafeMutablePointer<CChar>?] = CommandLine.arguments.enumerated().map { $0.offset == 0 ? strdup(buf) : strdup($0.element) }
    argv.append(nil)
    var pid: pid_t = 0
    guard posix_spawn(&pid, buf, nil, &attr, argv, environ) == 0 else { return }
    // stdin/stdout are inherited, so the child talks to the app directly; we just wait and pass its exit code on
    var status: Int32 = 0
    while waitpid(pid, &status, 0) < 0 && errno == EINTR {}
    if (status & 0x7f) != 0 { // killed by a signal
        FileHandle.standardError.write("speech-helper child died with signal \(status & 0x7f)\n".data(using: .utf8)!)
        exit(1)
    }
    exit((status >> 8) & 0xff)
}
relaunchDisclaimed()

let out = FileHandle.standardOutput
let outLock = NSLock()
func emit(_ obj: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: obj) else { return }
    outLock.lock()
    out.write(data)
    out.write(Data([0x0A]))
    outLock.unlock()
}
func fail(_ code: String, _ message: String) -> Never {
    emit(["type": "error", "code": code, "message": message])
    exit(1)
}
func arg(_ name: String, _ def: String) -> String {
    let prefix = "--\(name)="
    return CommandLine.arguments.first { $0.hasPrefix(prefix) }.map { String($0.dropFirst(prefix.count)) } ?? def
}

let localeId = arg("locale", "en-US")
let pauseSec = (Double(arg("pause", "1500")) ?? 1500) / 1000
let silenceSec = (Double(arg("silence", "8000")) ?? 8000) / 1000
let maxSec = (Double(arg("max", "30000")) ?? 30000) / 1000
let allowServer = CommandLine.arguments.contains("--allow-server")

guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: localeId)) else {
    fail("unavailable", "Speech recognition isn't available for \(localeId).")
}

let main = DispatchQueue.main
let engine = AVAudioEngine()
let request = SFSpeechAudioBufferRecognitionRequest()
var task: SFSpeechRecognitionTask?
var lastText = ""
var gotSpeech = false
var finishing = false
var reported = false
var pauseTimer: DispatchWorkItem?

/// The one exit path: a final transcript, or "no_speech" when nothing was heard.
func report() {
    if reported { return }
    reported = true
    if lastText.isEmpty {
        emit(["type": "error", "code": "no_speech", "message": "I didn't hear anything."])
    } else {
        emit(["type": "final", "text": lastText])
    }
    exit(0)
}

/// Stops the microphone and asks the recognizer for its final result (report() follows, or the 2 s safety net).
func finish() {
    if finishing { return }
    finishing = true
    pauseTimer?.cancel()
    engine.stop()
    engine.inputNode.removeTap(onBus: 0)
    request.endAudio()
    main.asyncAfter(deadline: .now() + 2) { report() }
}

func resetPause() {
    pauseTimer?.cancel()
    let w = DispatchWorkItem { finish() }
    pauseTimer = w
    main.asyncAfter(deadline: .now() + pauseSec, execute: w)
}

func start() {
    guard recognizer.isAvailable else { fail("unavailable", "Speech recognition is temporarily unavailable.") }
    let onDevice = recognizer.supportsOnDeviceRecognition
    if !onDevice && !allowServer {
        fail("on_device_unavailable", "On-device recognition for \(localeId) isn't installed. Enable Dictation for it in System Settings → Keyboard, or allow Apple's servers in Buddy's voice settings.")
    }
    request.shouldReportPartialResults = true
    request.requiresOnDeviceRecognition = onDevice
    if #available(macOS 13.0, *) { request.addsPunctuation = true }

    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else { fail("no_input", "No microphone found.") }

    var frames = 0
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
        request.append(buffer)
        // a rough level meter (~10 Hz) so the UI can show that the mic is picking something up
        frames += 1
        if frames % 5 == 0, let data = buffer.floatChannelData?[0] {
            let n = Int(buffer.frameLength)
            var sum: Float = 0
            for i in 0..<n { sum += data[i] * data[i] }
            let rms = n > 0 ? sqrt(sum / Float(n)) : 0
            emit(["type": "level", "value": min(1.0, Double(rms) * 6)])
        }
    }
    engine.prepare()
    do { try engine.start() } catch { fail("audio_failed", "Couldn't start the microphone: \(error.localizedDescription)") }

    task = recognizer.recognitionTask(with: request) { result, error in
        main.async {
            if let r = result {
                let text = r.bestTranscription.formattedString
                if !text.isEmpty && text != lastText {
                    lastText = text
                    gotSpeech = true
                    emit(["type": "partial", "text": text])
                    resetPause()
                }
                if r.isFinal { report() }
            }
            if let e = error {
                // after endAudio() the task ends with an error-shaped callback; what we have is the answer
                if finishing || gotSpeech { report() }
                else { fail("recognition_failed", e.localizedDescription) }
            }
        }
    }
    emit(["type": "listening", "onDevice": onDevice])
    main.asyncAfter(deadline: .now() + silenceSec) { if !gotSpeech { finish() } }
    main.asyncAfter(deadline: .now() + maxSec) { finish() }

    DispatchQueue.global(qos: .utility).async {
        while let line = readLine() {
            switch line.trimmingCharacters(in: .whitespacesAndNewlines) {
            case "stop": main.async { finish() }
            case "cancel": exit(0)
            default: break
            }
        }
        main.async { finish() } // parent went away
    }
}

SFSpeechRecognizer.requestAuthorization { status in
    guard status == .authorized else {
        fail(status == .notDetermined ? "speech_pending" : "speech_denied", "Speech recognition isn't allowed for Buddy.")
    }
    AVCaptureDevice.requestAccess(for: .audio) { ok in
        guard ok else { fail("mic_denied", "Microphone access isn't allowed for Buddy.") }
        main.async { start() }
    }
}
RunLoop.main.run()
