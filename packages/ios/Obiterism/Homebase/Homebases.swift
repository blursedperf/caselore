import Foundation

/**
 * The homebases this device knows (decisions.md §5): folders picked with the system picker, each kept as a
 * security-scoped bookmark in UserDefaults (on this device only); the example homebase in the app's own Documents
 * folder; and homebases in the app's own iCloud folder ("iCloud Drive › Obiterism"), found by name there, so every
 * device signed in to the same iCloud sees them. One is open at a time; its folder access lasts until another opens.
 *
 * The page knows each one by where it is, in words ("iCloud Drive/Law"): that is `path` in the recent list, and
 * the key for its bookmark. The page never sees a real path.
 */
final class Homebases {
	struct Entry: Codable, Equatable {
		var location: String
		var name: String
		/** Milliseconds since 1970, when it was last opened. */
		var time: Double
		var bookmark: Data?
		/** The example homebase: found in Documents by `folder`, not by bookmark (the app's folder moves on reinstall). */
		var example: Bool = false
		var folder: String?
		/** In the app's iCloud folder, found there by `folder`. Optional, so lists saved before it decode. */
		var cloud: Bool?
	}

	/** The app's iCloud container (Files shows its Documents as "iCloud Drive › Obiterism"). */
	static let cloudContainer = "iCloud.io.github.blursedperf.obiterism"
	/** Its folder name in a path, as the system writes it. */
	static let cloudFolderName = "iCloud~io~github~blursedperf~obiterism"
	static let cloudLocation = "iCloud Drive/Obiterism"

	static let exampleName = "Obiterism example"
	static let exampleMarker = ".obiterism/example.json"
	static let legacyExampleMarker = ".quire/example.json"
	static let maxRecent = 12

	private let defaults: UserDefaults
	private let key: String
	/** The app's Documents folder (where the example goes; Files shows it under "On My iPad › Obiterism"). */
	let documents: URL
	/** The example homebase in the app bundle. */
	let exampleSource: URL
	/** "On My iPad" or "On My iPhone", as Files says it. */
	let deviceStorage: String

	/** Called on the main thread when a homebase opens (with its files), to start watching it. */
	var onOpen: ((HomebaseFS) -> Void)?

	private let lock = NSLock()
	private var openEntry: Entry?
	private var openFolder: URL?
	private var openFS: HomebaseFS?
	private var scoped = false
	/** The iCloud folder's Documents once found (nil: not looked for yet, or iCloud is off). */
	private var cloudDocs: URL?
	/** For tests: an iCloud folder of their own, instead of the system's. */
	var cloudOverride: URL?

	init(defaults: UserDefaults, key: String = "homebases", documents: URL, exampleSource: URL, deviceStorage: String) {
		self.defaults = defaults
		self.key = key
		self.documents = documents
		self.exampleSource = exampleSource
		self.deviceStorage = deviceStorage
	}

	// MARK: The open homebase

	/** The open homebase's files, or nil. Safe from any thread. */
	var fs: HomebaseFS? {
		lock.lock(); defer { lock.unlock() }
		return openFS
	}

	/** The open homebase for host:info: where it is (in words) and its name. */
	var current: (location: String, name: String)? {
		lock.lock(); defer { lock.unlock() }
		return openEntry.map { ($0.location, $0.name) }
	}

	/** At launch: open the homebase that was open last, if it is still there. */
	func reopenLast() {
		if let last = defaults.string(forKey: key + ".current") { _ = open(location: last) }
	}

	/** Open a known homebase. False if it is not known or its folder cannot be reached. */
	@discardableResult
	func open(location: String) -> Bool {
		guard var entry = entries().first(where: { $0.location == location }),
			let (url, isScoped, renewed) = reach(entry) else { return false }
		guard let fs = try? HomebaseFS(root: url) else {
			if isScoped { url.stopAccessingSecurityScopedResource() }
			return false
		}
		if let renewed { entry.bookmark = renewed }
		entry.time = Date().timeIntervalSince1970 * 1000
		setOpen(entry, url, fs, isScoped)
		save([entry] + entries().filter { $0.location != location })
		defaults.set(location, forKey: key + ".current")
		return true
	}

	/** Add a folder from the picker (or bring it to the top of the list), and open it. */
	@discardableResult
	func add(folder url: URL) throws -> String {
		let scopedNow = url.startAccessingSecurityScopedResource()
		defer { if scopedNow { url.stopAccessingSecurityScopedResource() } }
		let bookmark = try url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil)
		let location = Self.location(of: url, documents: documents, deviceStorage: deviceStorage)
		let entry = Entry(location: location, name: url.lastPathComponent, time: Date().timeIntervalSince1970 * 1000, bookmark: bookmark)
		save([entry] + entries().filter { $0.location != location })
		guard open(location: location) else { throw HomebaseError("Obiterism could not open “\(url.lastPathComponent)”.") }
		return location
	}

	/** Copy the example homebase into Documents the first time, then open it. Returns where it is, in words. */
	@discardableResult
	func openExample() throws -> String {
		let fm = FileManager.default
		guard fm.fileExists(atPath: exampleSource.appendingPathComponent(Self.exampleMarker).path) else { throw HomebaseError("The example homebase is missing from this installation") }
		var folder: String?
		for n in 1...99 {
			let name = n == 1 ? Self.exampleName : "\(Self.exampleName) \(n)"
			let dest = documents.appendingPathComponent(name, isDirectory: true)
			if fm.fileExists(atPath: dest.path) {
				if fm.fileExists(atPath: dest.appendingPathComponent(Self.exampleMarker).path)
					|| fm.fileExists(atPath: dest.appendingPathComponent(Self.legacyExampleMarker).path) { folder = name; break }
				continue
			}
			try fm.createDirectory(at: documents, withIntermediateDirectories: true)
			try fm.copyItem(at: exampleSource, to: dest)
			folder = name
			break
		}
		guard let folder else { throw HomebaseError("Too many folders called “\(Self.exampleName)”") }
		let location = "\(deviceStorage)/Obiterism/\(folder)"
		let entry = Entry(location: location, name: folder, time: Date().timeIntervalSince1970 * 1000, bookmark: nil, example: true, folder: folder)
		save([entry] + entries().filter { $0.location != location })
		guard open(location: location) else { throw HomebaseError("Obiterism could not open the example homebase") }
		return location
	}

	/** Take a homebase off the list (its folder is not touched). The open one stays open. */
	func forget(location: String) {
		save(entries().filter { $0.location != location })
		if defaults.string(forKey: key + ".current") == location { defaults.removeObject(forKey: key + ".current") }
	}

	/** The recent list for the page, newest first: `missing` when its folder cannot be reached, `current` for the open one. */
	func recent() -> [[String: Any]] {
		findCloudHomebases()
		let open = current?.location
		return entries().map { e in
			var item: [String: Any] = ["path": e.location, "name": e.name, "time": e.time]
			if e.location == open {
				item["current"] = true
			} else if let (url, isScoped, _) = reach(e) {
				if isScoped { url.stopAccessingSecurityScopedResource() }
			} else {
				item["missing"] = true
			}
			return item
		}
	}

	// MARK: The iCloud folder

	/**
	 * The app's iCloud folder (its Documents), made if missing, or nil when iCloud Drive is off or the app has no
	 * container (a simulator, an unsigned build). The system may take a moment the first time; the answer is kept.
	 */
	func cloudFolder() -> URL? {
		if let cloudOverride { return cloudOverride }
		lock.lock(); let known = cloudDocs; lock.unlock()
		if let known { return known }
		guard let container = FileManager.default.url(forUbiquityContainerIdentifier: Self.cloudContainer) else { return nil }
		let docs = container.appendingPathComponent("Documents", isDirectory: true)
		try? FileManager.default.createDirectory(at: docs, withIntermediateDirectories: true)
		lock.lock(); cloudDocs = docs; lock.unlock()
		return docs
	}

	/** Whether new homebases can go in the iCloud folder. */
	var canUseCloud: Bool { cloudFolder() != nil }

	/** A name for a new folder: trimmed, no slashes or colons, not hidden, not empty, not too long. */
	static func folderName(_ raw: String) -> String? {
		let name = raw.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-")
			.trimmingCharacters(in: .whitespacesAndNewlines)
		guard !name.isEmpty, !name.hasPrefix("."), name.count <= 100 else { return nil }
		return name
	}

	/** Make a homebase called `name` in the iCloud folder (a new name if taken: "Law 2"), and open it. */
	@discardableResult
	func createInCloud(name raw: String) throws -> String {
		guard let docs = cloudFolder() else { throw HomebaseError("iCloud Drive is not available. Turn it on in Settings, or choose another folder.") }
		guard let base = Self.folderName(raw) else { throw HomebaseError("Give the homebase a name.") }
		let fm = FileManager.default
		var folder = base
		for n in 2...99 where fm.fileExists(atPath: docs.appendingPathComponent(folder).path) { folder = "\(base) \(n)" }
		guard !fm.fileExists(atPath: docs.appendingPathComponent(folder).path) else { throw HomebaseError("Too many folders called “\(base)”") }
		try fm.createDirectory(at: docs.appendingPathComponent(folder, isDirectory: true), withIntermediateDirectories: true)
		let location = "\(Self.cloudLocation)/\(folder)"
		let entry = Entry(location: location, name: folder, time: Date().timeIntervalSince1970 * 1000, bookmark: nil, folder: folder, cloud: true)
		save([entry] + entries().filter { $0.location != location })
		guard open(location: location) else { throw HomebaseError("Obiterism could not open “\(folder)”.") }
		return location
	}

	/**
	 * Homebases in the iCloud folder that this device does not know yet (made on another device): added to the end of
	 * the list, so they can be opened. Folders starting with "." are skipped.
	 */
	func findCloudHomebases() {
		guard let docs = cloudFolder(),
			let names = try? FileManager.default.contentsOfDirectory(atPath: docs.path) else { return }
		let known = Set(entries().map(\.location))
		let found = names.sorted().filter { !$0.hasPrefix(".") && HomebaseFS.isFolder(docs.appendingPathComponent($0).path) }
			.map { Entry(location: "\(Self.cloudLocation)/\($0)", name: $0, time: 0, bookmark: nil, folder: $0, cloud: true) }
			.filter { !known.contains($0.location) }
		if !found.isEmpty { save(entries() + found) }
	}

	// MARK: Inside

	/** The folder of an entry, with access started if it is security-scoped, and a renewed bookmark if it was stale. */
	private func reach(_ e: Entry) -> (URL, Bool, Data?)? {
		if e.cloud == true {
			guard let folder = e.folder, let docs = cloudFolder() else { return nil }
			let url = docs.appendingPathComponent(folder, isDirectory: true)
			return HomebaseFS.isFolder(url.path) ? (url, false, nil) : nil
		}
		if e.example {
			guard let folder = e.folder else { return nil }
			let url = documents.appendingPathComponent(folder, isDirectory: true)
			return HomebaseFS.isFolder(url.path) ? (url, false, nil) : nil
		}
		guard let bookmark = e.bookmark else { return nil }
		var stale = false
		guard let url = try? URL(resolvingBookmarkData: bookmark, options: [], relativeTo: nil, bookmarkDataIsStale: &stale) else { return nil }
		let isScoped = url.startAccessingSecurityScopedResource()
		guard HomebaseFS.isFolder(url.path) else {
			if isScoped { url.stopAccessingSecurityScopedResource() }
			return nil
		}
		let renewed = stale ? try? url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil) : nil
		return (url, isScoped, renewed)
	}

	private func setOpen(_ entry: Entry, _ url: URL, _ fs: HomebaseFS, _ isScoped: Bool) {
		lock.lock()
		let (oldURL, oldScoped) = (openFolder, scoped)
		openEntry = entry
		openFolder = url
		openFS = fs
		scoped = isScoped
		lock.unlock()
		// Access is counted: the new one was started already, so the old one ends even when it is the same folder.
		if let oldURL, oldScoped { oldURL.stopAccessingSecurityScopedResource() }
		onOpen?(fs)
	}

	func entries() -> [Entry] {
		guard let data = defaults.data(forKey: key), let list = try? JSONDecoder().decode([Entry].self, from: data) else { return [] }
		return list
	}

	private func save(_ list: [Entry]) {
		defaults.set(try? JSONEncoder().encode(Array(list.prefix(Self.maxRecent))), forKey: key)
	}

	/**
	 * Where a folder is, in the words Files uses: "iCloud Drive/Law/Torts", "On My iPad/Obiterism/…", or, for
	 * another provider, its last three folders.
	 */
	static func location(of url: URL, documents: URL, deviceStorage: String) -> String {
		let parts = url.standardizedFileURL.pathComponents
		// The app's own iCloud folder: "iCloud Drive/Obiterism/…" (what is inside its Documents).
		if let i = parts.firstIndex(of: cloudFolderName), parts.count > i + 1, parts[i + 1] == "Documents" {
			return (["iCloud Drive", "Obiterism"] + parts[(i + 2)...]).joined(separator: "/")
		}
		if let i = parts.firstIndex(of: "com~apple~CloudDocs") {
			return (["iCloud Drive"] + parts[(i + 1)...]).joined(separator: "/")
		}
		let docs = documents.standardizedFileURL.pathComponents
		if parts.count > docs.count, Array(parts.prefix(docs.count)) == docs {
			return ([deviceStorage, "Obiterism"] + parts[docs.count...]).joined(separator: "/")
		}
		if let i = parts.firstIndex(of: "File Provider Storage") {
			return ([deviceStorage] + parts[(i + 1)...]).joined(separator: "/")
		}
		return parts.suffix(3).joined(separator: "/")
	}
}
