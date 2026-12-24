// Draws the pages of a plan PDF as pictures, with the iPhone's own PDF reader: how many pages it has,
// and one page as a JPEG in the caches folder, as big as asked. Expo runs these off the main thread.

import ExpoModulesCore
import PDFKit
import UIKit

public class PlanPagesModule: Module {
  /// The PDF opened last: its pages are asked for one after another.
  private var opened: (url: URL, document: PDFDocument)?
  /// One page at a time: the PDF reader does not like two at once.
  private let turn = NSLock()

  public func definition() -> ModuleDefinition {
    Name("PlanPages")

    AsyncFunction("count") { (url: URL) throws -> Int in
      self.turn.lock()
      defer { self.turn.unlock() }
      return try self.document(at: url).pageCount
    }

    AsyncFunction("draw") { (url: URL, page: Int, side: Double) throws -> [String: Any] in
      self.turn.lock()
      defer { self.turn.unlock() }
      return try autoreleasepool {
        try self.draw(self.document(at: url), page: page, side: side)
      }
    }

    AsyncFunction("close") { () -> Void in
      self.turn.lock()
      defer { self.turn.unlock() }
      self.opened = nil
    }
  }

  private func document(at url: URL) throws -> PDFDocument {
    if let opened, opened.url == url {
      return opened.document
    }
    guard let document = PDFDocument(url: url), !document.isLocked, document.pageCount > 0 else {
      throw PdfNotOpenedException()
    }
    opened = (url, document)
    return document
  }

  private func draw(_ document: PDFDocument, page number: Int, side: Double) throws -> [String: Any] {
    guard let page = document.page(at: number - 1) else {
      throw PageNotDrawnException()
    }
    // A page turned on its side in the PDF is drawn the way it reads.
    let bounds = page.bounds(for: .cropBox)
    let turned = abs(page.rotation) % 180 == 90
    let width = turned ? bounds.height : bounds.width
    let height = turned ? bounds.width : bounds.height
    guard width > 0, height > 0 else {
      throw PageNotDrawnException()
    }
    let scale = CGFloat(side) / max(width, height)
    let size = CGSize(width: max(1, (width * scale).rounded()), height: max(1, (height * scale).rounded()))

    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    let data = UIGraphicsImageRenderer(size: size, format: format).jpegData(withCompressionQuality: 0.85) { context in
      UIColor.white.setFill()
      context.fill(CGRect(origin: .zero, size: size))
      // A PDF counts from the bottom left, a picture from the top left.
      context.cgContext.translateBy(x: 0, y: size.height)
      context.cgContext.scaleBy(x: scale, y: -scale)
      page.draw(with: .cropBox, to: context.cgContext)
    }

    let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("PlanPages", isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let file = folder.appendingPathComponent("\(UUID().uuidString).jpg")
    try data.write(to: file)
    return ["uri": file.absoluteString, "width": Int(size.width), "height": Int(size.height)]
  }
}

internal final class PdfNotOpenedException: Exception {
  override var reason: String {
    "The PDF could not be opened"
  }
}

internal final class PageNotDrawnException: Exception {
  override var reason: String {
    "The page could not be drawn"
  }
}
