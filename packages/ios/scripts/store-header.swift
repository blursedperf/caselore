// The App Store product page's header image, at the sizes App Store Connect accepts (5244 × 2950 and 3840 × 1646),
// and its search results image (3840 × 2560 and 1920 × 1280; seen small, so with a larger icon and lettering):
// the wax-seal icon, the name and a line about it on the left, the iPad's case-brief screen on the right, on a warm
// parchment ground like the envelope's. Everything that matters stays clear of the edges, where the store may lay
// its own controls over the image.
//   swift scripts/store-header.swift <icon.png> <ipad-screen.png> <out-folder>
import AppKit

let a = CommandLine.arguments
let icon = NSImage(contentsOfFile: a[1])!
let screen = NSImage(contentsOfFile: a[2])!
let out = URL(fileURLWithPath: a[3], isDirectory: true)
try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
let accent = NSColor(srgbRed: 0xc9 / 255, green: 0x3c / 255, blue: 0x14 / 255, alpha: 1)
let ink = NSColor(srgbRed: 0x4a / 255, green: 0x38 / 255, blue: 0x2b / 255, alpha: 1)

func render(width: Int, height: Int, big: Bool = false) -> Data {
	// Drawn with an alpha channel (AppKit needs one to draw into), then flattened: the store takes no transparency.
	let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: height, bitsPerSample: 8, samplesPerPixel: 4,
		hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
	NSGraphicsContext.saveGraphicsState()
	NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
	// One unit: a thousandth of the height, or less on a narrower image (as if it were 16:9), so the left block fits.
	let W = CGFloat(width), H = CGFloat(height), u = min(H / 1000, W / 1778)
	// Parchment: lighter in the middle, warmer towards the edges.
	let ground = NSGradient(colors: [NSColor(srgbRed: 0.992, green: 0.965, blue: 0.910, alpha: 1), NSColor(srgbRed: 0.925, green: 0.855, blue: 0.735, alpha: 1)])!
	ground.draw(in: NSRect(x: 0, y: 0, width: W, height: H), relativeCenterPosition: NSPoint(x: -0.1, y: 0.15))
	// Left: the icon, the name and the line, one block centred at a quarter of the width.
	let k: CGFloat = big ? 1.3 : 1   // larger for search results, which are seen small
	// The line keeps its size, so it fits on one line in a 3:2 image too.
	let iconSize = 400 * u * k, nameH = 150 * u * k, lineH = 72 * u, gap = 36 * u * k
	let blockH = iconSize + gap + nameH + lineH
	let cx = W * 0.27, top = (H + blockH) / 2
	let iconC = NSPoint(x: cx, y: top - iconSize / 2)
	// A soft orange-red glow behind the seal.
	NSGradient(colors: [accent.withAlphaComponent(0.20), accent.withAlphaComponent(0)])!
		.draw(fromCenter: iconC, radius: 0, toCenter: iconC, radius: iconSize * 1.05, options: [])
	icon.draw(in: NSRect(x: cx - iconSize / 2, y: top - iconSize, width: iconSize, height: iconSize))
	let centred = NSMutableParagraphStyle(); centred.alignment = .center
	let name = NSAttributedString(string: "Obiterism", attributes: [.font: NSFont.systemFont(ofSize: 118 * u * k, weight: .bold), .foregroundColor: accent, .paragraphStyle: centred])
	name.draw(in: NSRect(x: cx - W * 0.25, y: top - iconSize - gap - nameH, width: W * 0.5, height: nameH))
	let line = NSAttributedString(string: "Law notes that stay on your device", attributes: [.font: NSFont.systemFont(ofSize: 52 * u, weight: .medium), .foregroundColor: ink, .paragraphStyle: centred])
	line.draw(in: NSRect(x: cx - W * 0.27, y: top - iconSize - gap - nameH - lineH, width: W * 0.54, height: lineH))

	// Right: the iPad's screen in a rounded frame with a shadow.
	let sh = H * 0.80, sw = sh * screen.size.width / screen.size.height
	let frame = NSRect(x: min(W * 0.74, W - 140 * u - sw / 2) - sw / 2, y: (H - sh) / 2, width: sw, height: sh)
	let radius = 34 * u
	NSGraphicsContext.saveGraphicsState()
	let shadow = NSShadow(); shadow.shadowColor = NSColor(white: 0, alpha: 0.28); shadow.shadowBlurRadius = 60 * u; shadow.shadowOffset = NSSize(width: 0, height: -18 * u)
	shadow.set()
	NSColor(srgbRed: 0.13, green: 0.12, blue: 0.11, alpha: 1).setFill()
	NSBezierPath(roundedRect: frame.insetBy(dx: -16 * u, dy: -16 * u), xRadius: radius + 16 * u, yRadius: radius + 16 * u).fill()
	NSGraphicsContext.restoreGraphicsState()
	NSGraphicsContext.saveGraphicsState()
	NSBezierPath(roundedRect: frame, xRadius: radius, yRadius: radius).addClip()
	screen.draw(in: frame)
	NSGraphicsContext.restoreGraphicsState()

	NSGraphicsContext.restoreGraphicsState()
	let flat = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
	flat.draw(rep.cgImage!, in: CGRect(x: 0, y: 0, width: width, height: height))
	return NSBitmapImageRep(cgImage: flat.makeImage()!).representation(using: .png, properties: [:])!
}
for (kind, w, h) in [("header", 5244, 2950), ("header", 3840, 1646), ("search-results", 3840, 2560), ("search-results", 1920, 1280)] {
	let file = out.appendingPathComponent("\(kind)-\(w)x\(h).png")
	try render(width: w, height: h, big: kind == "search-results").write(to: file)
	print("\(file.lastPathComponent)")
}
