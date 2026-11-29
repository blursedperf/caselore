// The App Store's screenshots at its sizes: 1320 × 2868 (6.9-inch iPhone), 1206 × 2622 (6.3-inch), 2064 × 2752
// (13-inch iPad). The app keeps its page below the status bar (the top safe area), so a snapshot of the page is
// shorter: this extends each one upwards with the colour of its own top edge, where the status bar would be.
//   swift scripts/store-canvas.swift <folder>…
import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
/** The store's height for each width it accepts. */
let heights = [1320: 2868, 1206: 2622, 2064: 2752]
let cs = CGColorSpace(name: CGColorSpace.sRGB)!
for arg in CommandLine.arguments.dropFirst() {
let folder = URL(fileURLWithPath: arg, isDirectory: true)
for name in (try FileManager.default.contentsOfDirectory(atPath: folder.path)).sorted() where name.hasSuffix(".png") {
	let url = folder.appendingPathComponent(name)
	let src = CGImageSourceCreateWithURL(url as CFURL, nil)!
	let img = CGImageSourceCreateImageAtIndex(src, 0, nil)!
	guard let height = heights[img.width], img.height <= height else { print("\(name): \(img.width)×\(img.height), left as it is"); continue }
	let width = img.width
	// The colour of the top edge: one pixel, a little in from the left.
	var px = [UInt8](repeating: 0, count: 4)
	let one = CGContext(data: &px, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
	one.draw(img.cropping(to: CGRect(x: 24, y: 0, width: 1, height: 1))!, in: CGRect(x: 0, y: 0, width: 1, height: 1))
	let ctx = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: cs, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
	ctx.setFillColor(CGColor(srgbRed: CGFloat(px[0]) / 255, green: CGFloat(px[1]) / 255, blue: CGFloat(px[2]) / 255, alpha: 1))
	ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
	ctx.draw(img, in: CGRect(x: 0, y: 0, width: img.width, height: img.height))   // at the bottom (CG's origin)
	let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil)!
	CGImageDestinationAddImage(dest, ctx.makeImage()!, nil)
	CGImageDestinationFinalize(dest)
	print("\(folder.lastPathComponent)/\(name): \(width)×\(height)")
}
}
