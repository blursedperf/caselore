// Shifts the red wax of the app-icon source towards the app's orange-red accent, leaving the paper as it is:
//   swift scripts/recolour-seal.swift <in.jpeg> <out.jpeg> [hueShift=10] [saturation=1.08] [brightness=1.16]
// docs/design/app-icon-source.jpeg was made this way from the original red seal (in git history before 0.26.3),
// which brings the wax to hue 13°, the accent's (#c93c14).
// Pixels are moved by how much they are wax: a strong red (hue near 0°, saturation above about 0.4), fading out
// towards orange and towards the pale paper, so the seal's edge and shading stay smooth.
import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
let a = CommandLine.arguments
let shift = a.count > 3 ? Double(a[3])! : 10, satK = a.count > 4 ? Double(a[4])! : 1.08, valK = a.count > 5 ? Double(a[5])! : 1.16
let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: a[1]) as CFURL, nil)!
let img = CGImageSourceCreateImageAtIndex(src, 0, nil)!
let w = img.width, h = img.height
var d = [UInt8](repeating: 0, count: w * h * 4)
let cs = CGColorSpace(name: CGColorSpace.sRGB)!
let ctx = CGContext(data: &d, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: cs, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
func smooth(_ e0: Double, _ e1: Double, _ x: Double) -> Double { let t = min(max((x - e0) / (e1 - e0), 0), 1); return t * t * (3 - 2 * t) }
for i in stride(from: 0, to: d.count, by: 4) {
	let r = Double(d[i]) / 255, g = Double(d[i + 1]) / 255, b = Double(d[i + 2]) / 255
	let mx = max(r, g, b), mn = min(r, g, b), dl = mx - mn
	if dl == 0 || mx == 0 { continue }
	var hue = mx == r ? (g - b) / dl : mx == g ? (b - r) / dl + 2 : (r - g) / dl + 4
	hue *= 60; if hue < 0 { hue += 360 }
	let s = dl / mx, v = mx
	let dist = hue > 180 ? hue - 360 : hue          // -180…180, red near 0
	// How much this is wax: red-ish hue (fading out by 22° towards orange, 30° towards magenta) and saturated.
	let byHue = dist >= 0 ? 1 - smooth(12, 22, dist) : 1 - smooth(18, 30, -dist)
	let k = max(0, byHue) * smooth(0.32, 0.48, s)
	if k == 0 { continue }
	var nh = hue + shift * k; if nh >= 360 { nh -= 360 }
	let ns = min(1, s * (1 + (satK - 1) * k)), nv = min(1, v * (1 + (valK - 1) * k))
	// HSV back to RGB.
	let c = nv * ns, x = c * (1 - abs((nh / 60).truncatingRemainder(dividingBy: 2) - 1)), m = nv - c
	let (r1, g1, b1): (Double, Double, Double) = nh < 60 ? (c, x, 0) : nh < 120 ? (x, c, 0) : nh < 180 ? (0, c, x) : nh < 240 ? (0, x, c) : nh < 300 ? (x, 0, c) : (c, 0, x)
	d[i] = UInt8(min(255, max(0, (r1 + m) * 255).rounded()))
	d[i + 1] = UInt8(min(255, max(0, (g1 + m) * 255).rounded()))
	d[i + 2] = UInt8(min(255, max(0, (b1 + m) * 255).rounded()))
}
let out = CGContext(data: &d, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: cs, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!.makeImage()!
let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: a[2]) as CFURL, UTType.jpeg.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(dest, out, [kCGImageDestinationLossyCompressionQuality: 0.95] as CFDictionary)
CGImageDestinationFinalize(dest)
