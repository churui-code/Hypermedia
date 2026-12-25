// 生成演示影库：在 movies/ 和 shorts/ 下铺一棵真实的目录树，视频是色块在渐变背景上游动的 H.264 MP4。
// 服务端对它没有任何特殊处理——识别、目录浏览、播放都和真硬盘走同一条路。
//
// 做法：每部片先编码一段 30 秒的基础循环，再用 AVFoundation 的 passthrough 导出把它拼成目标时长（不重新编码，一秒出几部）。
//
// 用法：swift scripts/gen-demo-videos.swift [动漫目录] [影片目录] [短视频目录]   默认 demo/动漫、demo/影片、demo/短视频（项目根下）
// 产物：按真实习惯铺的目录树，以及 demo/.demo-library 标记文件（服务端据此显示「演示数据」）
import AVFoundation
import CoreGraphics
import CoreMedia
import CoreVideo
import Foundation

struct Spec {
    /// 相对根目录的路径（含文件名）
    let rel: String
    let colors: (String, String)
    let width: Int
    let height: Int
    let seconds: Double
}

func film(_ rel: String, _ c: (String, String), seconds: Double = 3600) -> Spec { Spec(rel: rel, colors: c, width: 480, height: 270, seconds: seconds) }
func episode(_ rel: String, _ c: (String, String), seconds: Double = 150) -> Spec { Spec(rel: rel, colors: c, width: 480, height: 270, seconds: seconds) }
func short(_ rel: String, _ c: (String, String), seconds: Double = 45) -> Spec { Spec(rel: rel, colors: c, width: 270, height: 480, seconds: seconds) }

// 演示影库按目录约定铺三个根目录：第一层 动漫 / 影片 / 短视频；第二层 来源（片商 / 分类 / 作者 / 其他）；
// 第三层 影片本身：单个文件 = 一部片，文件夹里多个视频 = 合集 / 多集
let anime: [Spec] = [
  episode("热血/海贼王/第01集.mp4", ("#1a2a4a", "#5aa0e0")),
  episode("热血/海贼王/第02集.mp4", ("#1a2a4a", "#5aa0e0")),
  episode("热血/海贼王/第03集.mp4", ("#1a2a4a", "#5aa0e0")),
  episode("热血/海贼王/第10集.mp4", ("#1a2a4a", "#5aa0e0")),
  episode("热血/进击的巨人/S01E01.mp4", ("#2a1a1a", "#8a4a3a")),
  episode("热血/进击的巨人/S01E02.mp4", ("#2a1a1a", "#8a4a3a")),
  episode("热血/进击的巨人/S01E03.mp4", ("#2a1a1a", "#8a4a3a")),
  // 剧场版：一个作品一个文件夹（只有一个视频，不会被当成合集）
  film("剧场版/千与千寻 (2001)/千与千寻 (2001).mp4", ("#1b3a4b", "#3f8f8a")),
  film("剧场版/疯狂动物城 (2016)/疯狂动物城 (2016).mp4", ("#3a2b5f", "#b06fa8")),
]
let films: [Spec] = [
  // 第二层是片商或明星（来源），第三层直接是影片
  film("漫威/钢铁侠.mp4", ("#4a1f1f", "#b5503f")),
  film("漫威/美国队长.mp4", ("#1f2a4a", "#3f6fb5")),
  film("漫威/雷神.mp4", ("#2a2a3a", "#8a8fcf")),
  film("DC/蝙蝠侠 2005.avi", ("#101018", "#3a3a55")),          // .avi 浏览器不能直接播，用来模拟「不可播放」
  film("DC/超人.mp4", ("#1a2a4a", "#5aa0e0")),
  film("诺兰/星际穿越.mp4", ("#0b1d3a", "#2a6fb5")),
  film("诺兰/盗梦空间.mp4", ("#1a1a3a", "#6a5fcf")),
  film("诺兰/奥本海默.mp4", ("#3a2a1a", "#c09a5a"), seconds: 5400),
  film("吉卜力/龙猫.mp4", ("#1f3a2a", "#6fb56a")),
  film("周星驰/功夫.mp4", ("#4a1f1f", "#b5503f")),
  film("周星驰/少林足球.mp4", ("#1f3a2a", "#6fb56a")),
  film("周星驰/食神.mp4", ("#3a2a1e", "#a67845")),
  film("成龙/警察故事.mp4", ("#2a2a2a", "#e0603a")),
  film("成龙/醉拳.mp4", ("#3a2f1f", "#a38542")),
  // 「其他」：来源不确定的；合集文件夹里多个视频 = 一部作品的多集
  film("其他/临时下载的片.mp4", ("#2a2a2a", "#6a6a8a")),
  film("其他/教父合集/教父1.mp4", ("#1a1a1a", "#8a7a5a")),
  film("其他/教父合集/教父2.mp4", ("#1a1a1a", "#8a7a5a")),
  film("其他/教父合集/教父3.mp4", ("#1a1a1a", "#8a7a5a")),
]
let shorts: [Spec] = [
  // 第二层是作者
  short("某摄影up/海边日落.mp4", ("#3d1f2e", "#ff8c5a")),
  short("某摄影up/极光之夜.mp4", ("#0b1f2a", "#3fd0a0")),
  short("某摄影up/云海日出.mp4", ("#2a1f3d", "#e0a05a")),
  short("生活记录/猫的下午.mp4", ("#3a3226", "#d9b36c")),
  short("生活记录/一杯手冲.mp4", ("#3b2a1a", "#c08a4e")),
  short("街头/街头滑板.mp4", ("#2a2a2a", "#e0603a")),
  short("街头/夜景延时.mp4", ("#1a1f3d", "#5a4fcf")),
  short("其他/早高峰.mp4", ("#1a1a2a", "#8a8ab0")),
]

func hex(_ s: String) -> CGColor {
  var h = s; if h.hasPrefix("#") { h.removeFirst() }
  var v: UInt64 = 0; Scanner(string: h).scanHexInt64(&v)
  return CGColor(srgbRed: CGFloat((v >> 16) & 0xff) / 255, green: CGFloat((v >> 8) & 0xff) / 255, blue: CGFloat(v & 0xff) / 255, alpha: 1)
}
func rgba(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat, _ a: CGFloat) -> CGColor { CGColor(srgbRed: r, green: g, blue: b, alpha: a) }

let loopSeconds: Double = 30
let fps: Int32 = 4
let bitrate = 48_000

// MARK: - 画面
struct Block { let size: CGFloat; let ax: CGFloat; let ay: CGFloat; let kx: Double; let ky: Double; let phase: Double; let fill: CGColor }

func blocks(for spec: Spec) -> [Block] {
  var seed: UInt64 = 0x9E3779B97F4A7C15
  for ch in spec.rel.utf8 { seed = (seed ^ UInt64(ch)) &* 1099511628211 }
  func rnd() -> Double { seed = seed &* 6364136223846793005 &+ 1442695040888963407; return Double((seed >> 33) & 0xFFFFFF) / Double(0xFFFFFF) }
  let c0 = hex(spec.colors.0), c1 = hex(spec.colors.1)
  return (0..<7).map { i in
    let base = i % 3 == 0 ? c1 : c0
    let r = base.components![0], g = base.components![1], b = base.components![2]
    let light = rnd()
    let fill = light > 0.6 ? rgba(min(1, r + 0.45), min(1, g + 0.45), min(1, b + 0.45), 0.55)
              : light > 0.3 ? rgba(min(1, r + 0.2), min(1, g + 0.2), min(1, b + 0.2), 0.6)
              : rgba(max(0, r - 0.1), max(0, g - 0.1), max(0, b - 0.1), 0.75)
    // 频率取整数倍（周期 = 30s / k），保证 30 秒首尾无缝
    return Block(size: CGFloat(0.12 + rnd() * 0.22), ax: CGFloat(0.15 + rnd() * 0.3), ay: CGFloat(0.15 + rnd() * 0.3),
                 kx: Double(1 + Int(rnd() * 4)), ky: Double(1 + Int(rnd() * 4)), phase: rnd() * 2 * .pi, fill: fill)
  }
}

func draw(_ ctx: CGContext, spec: Spec, blocks: [Block], t: Double) {
  let w = CGFloat(spec.width), h = CGFloat(spec.height)
  ctx.setFillColor(rgba(0, 0, 0, 1)); ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
  let shift = CGFloat(0.15 * sin(2 * .pi * t / loopSeconds))
  let grad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: [hex(spec.colors.0), hex(spec.colors.1)] as CFArray, locations: [0, 1])!
  ctx.drawLinearGradient(grad, start: CGPoint(x: w * (0.3 + shift), y: 0), end: CGPoint(x: w * (0.7 + shift), y: h), options: [])
  let lx = w * (0.5 + 0.35 * sin(2 * .pi * t / loopSeconds)), ly = h * (0.5 + 0.35 * cos(2 * .pi * t / (loopSeconds / 2)))
  if let glow = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: [rgba(1, 1, 1, 0.22), rgba(1, 1, 1, 0)] as CFArray, locations: [0, 1]) {
    ctx.drawRadialGradient(glow, startCenter: CGPoint(x: lx, y: ly), startRadius: 0, endCenter: CGPoint(x: lx, y: ly), endRadius: min(w, h) * 0.9, options: [])
  }
  for (i, b) in blocks.enumerated() {
    let ang = 2 * .pi * (i.isMultiple(of: 2) ? b.kx : b.ky) * t / loopSeconds + b.phase
    let cx = w * (0.5 + b.ax * sin(ang)), cy = h * (0.5 + b.ay * cos(ang + b.phase))
    let s = min(w, h) * b.size
    let rect = CGRect(x: cx - s / 2, y: cy - s / 2, width: s, height: s * 0.7)
    ctx.setFillColor(b.fill)
    ctx.addPath(CGPath(roundedRect: rect, cornerWidth: s * 0.12, cornerHeight: s * 0.12, transform: nil))
    ctx.fillPath()
  }
}

// MARK: - 编码
func writeBase(spec: Spec, to url: URL) throws {
  try? FileManager.default.removeItem(at: url)
  let writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
  let settings: [String: Any] = [
    AVVideoCodecKey: AVVideoCodecType.h264,
    AVVideoWidthKey: spec.width, AVVideoHeightKey: spec.height,
    AVVideoCompressionPropertiesKey: [
      AVVideoAverageBitRateKey: bitrate,
      AVVideoMaxKeyFrameIntervalKey: Int(fps) * 2,
      AVVideoProfileLevelKey: AVVideoProfileLevelH264BaselineAutoLevel,
      AVVideoExpectedSourceFrameRateKey: Int(fps),
    ],
  ]
  let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
  input.expectsMediaDataInRealTime = false
  let attrs: [String: Any] = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferIOSurfacePropertiesKey as String: [:]]
  let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: attrs)
  writer.add(input)
  writer.startWriting(); writer.startSession(atSourceTime: .zero)
  let blocks = blocks(for: spec)
  let frames = Int(loopSeconds) * Int(fps)
  for n in 0..<frames {
    while !input.isReadyForMoreMediaData { usleep(2000) }
    var pb: CVPixelBuffer?
    CVPixelBufferCreate(kCFAllocatorDefault, spec.width, spec.height, kCVPixelFormatType_32BGRA, attrs as CFDictionary, &pb)
    guard let buffer = pb else { throw NSError(domain: "gen", code: 1) }
    CVPixelBufferLockBaseAddress(buffer, [])
    let ctx = CGContext(data: CVPixelBufferGetBaseAddress(buffer), width: spec.width, height: spec.height, bitsPerComponent: 8,
                        bytesPerRow: CVPixelBufferGetBytesPerRow(buffer), space: CGColorSpace(name: CGColorSpace.sRGB)!,
                        bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
    draw(ctx, spec: spec, blocks: blocks, t: Double(n) / Double(fps))
    CVPixelBufferUnlockBaseAddress(buffer, [])
    adaptor.append(buffer, withPresentationTime: CMTime(value: CMTimeValue(n), timescale: fps))
  }
  input.markAsFinished()
  let sem = DispatchSemaphore(value: 0)
  writer.finishWriting { sem.signal() }
  sem.wait()
  if writer.status != .completed { throw writer.error ?? NSError(domain: "gen", code: 2) }
}

/// 把基础循环无缝拼成目标时长（passthrough 不重新编码）
func loopBase(src: URL, seconds: Double, to url: URL) async throws {
  try? FileManager.default.removeItem(at: url)
  let asset = AVURLAsset(url: src)
  let srcTrack = try await asset.loadTracks(withMediaType: .video).first!
  let baseDur = try await asset.load(.duration)
  let comp = AVMutableComposition()
  let track = comp.addMutableTrack(withMediaType: .video, preferredTrackID: 0)!
  let repeats = max(1, Int((seconds / CMTimeGetSeconds(baseDur)).rounded()))
  for i in 0..<repeats {
    try track.insertTimeRange(CMTimeRange(start: .zero, duration: baseDur), of: srcTrack, at: CMTime(seconds: Double(i) * CMTimeGetSeconds(baseDur), preferredTimescale: 600))
  }
  guard let export = AVAssetExportSession(asset: comp, presetName: AVAssetExportPresetPassthrough) else { throw NSError(domain: "gen", code: 3) }
  export.outputURL = url; export.outputFileType = .mp4; export.shouldOptimizeForNetworkUse = true
  await export.export()
}

// MARK: - main
let args = Array(CommandLine.arguments.dropFirst())
let animeDir = URL(fileURLWithPath: args.count > 0 ? args[0] : "demo/动漫")
let filmsDir = URL(fileURLWithPath: args.count > 1 ? args[1] : "demo/影片")
let shortsDir = URL(fileURLWithPath: args.count > 2 ? args[2] : "demo/短视频")
let groups: [(String, URL, [Spec])] = [("动漫", animeDir, anime), ("影片", filmsDir, films), ("短视频", shortsDir, shorts)]

func generate(_ spec: Spec, root: URL) async throws -> UInt64 {
  let out = root.appendingPathComponent(spec.rel)
  try FileManager.default.createDirectory(at: out.deletingLastPathComponent(), withIntermediateDirectories: true)
  // 目标扩展名不是 .mp4（模拟不可播放的格式）：先按 mp4 生成，再改成目标文件名
  let isMp4 = out.pathExtension.lowercased() == "mp4"
  let tmp = out.deletingLastPathComponent().appendingPathComponent(".base-\(UUID().uuidString).mp4")
  try writeBase(spec: spec, to: tmp)
  try await loopBase(src: tmp, seconds: spec.seconds, to: out.deletingPathExtension().appendingPathExtension("mp4"))
  try? FileManager.default.removeItem(at: tmp)
  if !isMp4 {
    try? FileManager.default.removeItem(at: out)
    try FileManager.default.moveItem(at: out.deletingPathExtension().appendingPathExtension("mp4"), to: out)
  }
  return (try? FileManager.default.attributesOfItem(atPath: out.path)[.size] as? UInt64) ?? 0
}

let t0 = Date()
var count = 0
var total: UInt64 = 0
for (name, root, specs) in groups {
  try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
  print("【\(name)】")
  for spec in specs {
    let t = Date()
    let size = try await generate(spec, root: root)
    count += 1; total += size
    print(String(format: "  %@  %.0f 分钟  %.1f MB  %.1fs", spec.rel, spec.seconds / 60, Double(size) / 1_048_576, -t.timeIntervalSinceNow))
  }
}
// 标记：服务端据此在「我的」里显示来源为「演示数据」
try "generated by scripts/gen-demo-videos.swift\n".write(to: filmsDir.deletingLastPathComponent().appendingPathComponent(".demo-library"), atomically: true, encoding: .utf8)
print(String(format: "完成 %d 个，共 %.0f MB，%.1fs", count, Double(total) / 1_048_576, -t0.timeIntervalSinceNow))
