// Renders the Windows app icon from docs/design/app-icon-source.jpeg (the same seal as the other icons):
//   swift scripts/app-icon-windows.swift docs/design/app-icon-source.jpeg packages/app/packaging/icon-win.png
// Windows shows icons edge to edge (taskbar, Start menu, desktop, at 16 to 256 px), so the macOS-style icon, an 896 px
// rounded square with a margin and a shadow, looked small there. This one fills the 1024 px canvas, with small
// rounded corners, and zooms in on the seal so it still reads at 16 to 32 px. An optional third argument "x,y,size"
// sets the square crop of the source (top-left origin); by default 840 px around the seal and its ribbons
// (the seal sits above the source's centre, its ribbons below it).
import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
let a = CommandLine.arguments
let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: a[1]) as CFURL, nil)!
let img = CGImageSourceCreateImageAtIndex(src, 0, nil)!
let n = a.count > 3 ? a[3].split(separator: ",").map { Double($0)! } : [92, 175, 840]
let crop = img.cropping(to: CGRect(x: n[0], y: n[1], width: n[2], height: n[2]))!
let cs = CGColorSpace(name: CGColorSpace.sRGB)!
let d = CGContext(data: nil, width: 1024, height: 1024, bitsPerComponent: 8, bytesPerRow: 0, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
d.interpolationQuality = .high
let r = CGRect(x: 0, y: 0, width: 1024, height: 1024)
d.addPath(CGPath(roundedRect: r, cornerWidth: 112, cornerHeight: 112, transform: nil)); d.clip()
d.draw(crop, in: r)
let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: a[2]) as CFURL, UTType.png.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(dest, d.makeImage()!, nil); CGImageDestinationFinalize(dest)
