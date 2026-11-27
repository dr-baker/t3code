import ExpoModulesCore
import UIKit

final class T3ThreadNavigationVisibilityView: ExpoView {
  private weak var hiddenBar: UINavigationBar?
  private var popGestures: [UIGestureRecognizer] = []

  func setControlsHidden(_ hidden: Bool) {
    guard hidden else { restoreBar(); return }
    guard hiddenBar == nil, window != nil else { return }
    var responder = next
    while let current = responder {
      if let controller = current as? UIViewController,
         let navigation = controller.navigationController {
        guard navigation.topViewController === controller,
              navigation.transitionCoordinator == nil else { return }
        let bar = navigation.navigationBar
        guard bar.alpha == 1 else { return }
        if let gesture = navigation.interactivePopGestureRecognizer { popGestures.append(gesture) }
        if #available(iOS 26, *), let gesture = navigation.interactiveContentPopGestureRecognizer {
          popGestures.append(gesture)
        }
        for gesture in popGestures { gesture.addTarget(self, action: #selector(popStarted(_:))) }
        hiddenBar = bar
        // Hiding the bar through the navigation controller changes the scroll view's safe area.
        bar.alpha = 0
        return
      }
      responder = current.next
    }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil { restoreBar() }
  }

  @objc private func popStarted(_ gesture: UIGestureRecognizer) {
    if gesture.state == .began { restoreBar() }
  }

  private func restoreBar() {
    for gesture in popGestures { gesture.removeTarget(self, action: #selector(popStarted(_:))) }
    popGestures.removeAll()
    if let bar = hiddenBar, bar.alpha == 0 { bar.alpha = 1 }
    hiddenBar = nil
  }
}
