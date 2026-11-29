import XCTest
@testable import Obiterism

/** Homebases in the app's iCloud folder, with a temporary folder standing in for it (cloudOverride). */
final class HomebasesCloudTests: XCTestCase {
	private var temp: URL!
	private var defaults: UserDefaults!
	private var homebases: Homebases!

	override func setUpWithError() throws {
		temp = FileManager.default.temporaryDirectory.appendingPathComponent("cloud-\(UUID().uuidString)", isDirectory: true)
		let cloud = temp.appendingPathComponent("Mobile Documents/\(Homebases.cloudFolderName)/Documents", isDirectory: true)
		try FileManager.default.createDirectory(at: cloud, withIntermediateDirectories: true)
		let suite = "cloud-tests-\(UUID().uuidString)"
		defaults = UserDefaults(suiteName: suite)!
		homebases = Homebases(defaults: defaults, documents: temp.appendingPathComponent("Documents", isDirectory: true),
			exampleSource: temp.appendingPathComponent("example", isDirectory: true), deviceStorage: "On My iPhone")
		homebases.cloudOverride = cloud
	}

	override func tearDownWithError() throws {
		try? FileManager.default.removeItem(at: temp)
	}

	func testANewHomebaseGoesInTheICloudFolderAndOpens() throws {
		let location = try homebases.createInCloud(name: "  Law  ")
		XCTAssertEqual(location, "iCloud Drive/Obiterism/Law")
		XCTAssertTrue(HomebaseFS.isFolder(homebases.cloudFolder()!.appendingPathComponent("Law").path))
		XCTAssertEqual(homebases.current?.location, location)
		// The same name again: a new folder, not the old one.
		XCTAssertEqual(try homebases.createInCloud(name: "Law"), "iCloud Drive/Obiterism/Law 2")
	}

	func testANameMustBeUsable() {
		XCTAssertNil(Homebases.folderName("   "))
		XCTAssertNil(Homebases.folderName(".hidden"))
		XCTAssertEqual(Homebases.folderName("Torts/Contracts: 2026"), "Torts-Contracts- 2026")
		XCTAssertThrowsError(try homebases.createInCloud(name: " "))
	}

	func testHomebasesMadeOnAnotherDeviceAreListedAndOpen() throws {
		let cloud = homebases.cloudFolder()!
		try FileManager.default.createDirectory(at: cloud.appendingPathComponent("From the iPad"), withIntermediateDirectories: true)
		try FileManager.default.createDirectory(at: cloud.appendingPathComponent(".hidden"), withIntermediateDirectories: true)
		let listed = homebases.recent().compactMap { $0["path"] as? String }
		XCTAssertEqual(listed, ["iCloud Drive/Obiterism/From the iPad"])
		XCTAssertTrue(homebases.open(location: "iCloud Drive/Obiterism/From the iPad"))
		// Listed once, however often the list is asked for.
		XCTAssertEqual(homebases.recent().count, 1)
	}

	func testAListSavedBeforeTheICloudFolderStillLoads() throws {
		// As 0.26.5 saved it: no "cloud" key.
		let old = #"[{"location":"iCloud Drive/Law","name":"Law","time":1,"example":false}]"#
		defaults.set(Data(old.utf8), forKey: "homebases")
		XCTAssertEqual(homebases.entries().map(\.location), ["iCloud Drive/Law"])
	}

	func testWhereTheICloudFolderIsInWords() {
		let url = URL(fileURLWithPath: "/private/var/mobile/Library/Mobile Documents/\(Homebases.cloudFolderName)/Documents/Law/Torts")
		XCTAssertEqual(Homebases.location(of: url, documents: URL(fileURLWithPath: "/nowhere"), deviceStorage: "On My iPhone"), "iCloud Drive/Obiterism/Law/Torts")
	}
}
