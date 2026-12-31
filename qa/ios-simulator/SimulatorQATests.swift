import UIKit
import XCTest

/// Opens the installed app signed out, in light and in dark, and proves it got
/// past the splash and the opening animation to screens that work.
///
/// run.sh sets the phone to light or dark before each test. The test never sets
/// it: it checks the phone first, so a wrong app theme can only be the app's.
final class SimulatorQATests: XCTestCase {
  private struct Problem: Error, CustomStringConvertible {
    let description: String
  }

  @MainActor func testLight() throws { try openApp(dark: false, named: "light") }

  @MainActor func testDark() throws { try openApp(dark: true, named: "dark") }

  @MainActor private func openApp(dark: Bool, named name: String) throws {
    try checkPhone(dark: dark, named: name)
    let app = XCUIApplication(bundleIdentifier: try setting("QA_BUNDLE_ID"))
    app.launch()
    defer { app.terminate() }
    do {
      try checkScreens(of: app, dark: dark, named: name)
    } catch {
      keepPicture("failure-\(name)")
      throw error
    }
  }

  /// Apple's Settings always follows the phone, so it shows the mode in effect.
  @MainActor private func checkPhone(dark: Bool, named name: String) throws {
    let settings = XCUIApplication(bundleIdentifier: "com.apple.Preferences")
    settings.launch()
    defer { settings.terminate() }
    try require(settings.wait(for: .runningForeground, timeout: 60), "Settings did not open, so the phone's mode is unknown")
    _ = waitUntil(20) { (try? edgeBrightness(of: XCUIScreen.main.screenshot())).map { matches($0, dark: dark) } ?? false }
    settle()
    let brightness = try edgeBrightness(of: keepPicture("phone-\(name)"))
    try require(
      matches(brightness, dark: dark),
      "the phone is not in \(name) mode: Settings brightness is \(brightness). The app was not checked")
  }

  @MainActor private func checkScreens(of app: XCUIApplication, dark: Bool, named name: String) throws {
    try require(app.wait(for: .runningForeground, timeout: 60), "the app did not come to the front")

    // The opening animation covers the welcome screen, so its words alone
    // prove nothing: the button has to be reachable by a finger.
    let signIn = element(labelled: try setting("QA_SIGN_IN_BUTTON"), in: app)
    try require(signIn.waitForExistence(timeout: 60), "the welcome screen never appeared")
    try require(waitUntil(30) { signIn.isHittable }, "the welcome screen stayed covered")
    try require(element(labelled: try setting("QA_WELCOME_TEXT"), in: app).exists, "the welcome text is missing")
    let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    try require(system.alerts.count == 0, "a system prompt is covering the first screen")
    settle()
    keepPicture("welcome-\(name)")

    signIn.tap()
    let proof = element(labelled: try setting("QA_SIGN_IN_TEXT"), in: app)
    try require(proof.waitForExistence(timeout: 20), "the sign-in screen did not open")
    try require(waitUntil(10) { proof.isHittable }, "the sign-in screen stayed covered")
    try require(app.textFields.count > 0, "there is no email field")
    try require(app.secureTextFields.count > 0, "there is no password field")
    settle()
    let picture = keepPicture("sign-in-\(name)")

    let brightness = try edgeBrightness(of: picture)
    try require(matches(brightness, dark: dark), "wrong theme: background brightness is \(brightness)")
    try require(app.state == .runningForeground, "the app closed")
  }

  // MARK: Helpers

  private func setting(_ name: String) throws -> String {
    guard let value = ProcessInfo.processInfo.environment[name], !value.isEmpty else {
      throw Problem(description: "\(name) is not set")
    }
    return value
  }

  private func require(_ condition: Bool, _ message: String) throws {
    if !condition { throw Problem(description: message) }
  }

  /// A button with a second line reads as both, joined by a comma. Its first
  /// line is enough to find it.
  @MainActor private func element(labelled label: String, in app: XCUIApplication) -> XCUIElement {
    let named = NSPredicate(format: "label == %@ OR label BEGINSWITH %@", label, label + ", ")
    return app.descendants(matching: .any).matching(named).firstMatch
  }

  @MainActor private func waitUntil(_ seconds: TimeInterval, _ condition: () -> Bool) -> Bool {
    let deadline = Date().addingTimeInterval(seconds)
    while Date() < deadline {
      if condition() { return true }
      RunLoop.current.run(until: Date().addingTimeInterval(0.5))
    }
    return condition()
  }

  /// Lets a screen transition finish before the picture.
  @MainActor private func settle() {
    RunLoop.current.run(until: Date().addingTimeInterval(2))
  }

  @discardableResult
  @MainActor private func keepPicture(_ name: String) -> XCUIScreenshot {
    let screenshot = XCUIScreen.main.screenshot()
    let attachment = XCTAttachment(data: screenshot.pngRepresentation, uniformTypeIdentifier: "public.png")
    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)
    return screenshot
  }

  private func matches(_ brightness: Double, dark: Bool) -> Bool {
    dark ? brightness < 0.25 : brightness > 0.75
  }

  /// 0 is black and 1 is white, read from the page margin halfway down.
  @MainActor private func edgeBrightness(of screenshot: XCUIScreenshot) throws -> Double {
    guard let image = screenshot.image.cgImage,
      let pixel = image.cropping(to: CGRect(x: image.width / 50, y: image.height / 2, width: 1, height: 1))
    else { throw Problem(description: "the picture could not be read") }
    var value: UInt8 = 0
    let drawn = withUnsafeMutableBytes(of: &value) { buffer -> Bool in
      guard let context = CGContext(
        data: buffer.baseAddress, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 1,
        space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)
      else { return false }
      context.draw(pixel, in: CGRect(x: 0, y: 0, width: 1, height: 1))
      return true
    }
    try require(drawn, "the picture could not be read")
    return Double(value) / 255
  }
}
