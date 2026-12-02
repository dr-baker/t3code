import ExpoModulesCore
import UIKit

final class T3ThreadNavigationVisibilityView: ExpoView {
  private weak var hiddenBar: UINavigationBar?
  private var popGestures: [UIGestureRecognizer] = []
  private var visibilityAnimator: UIViewPropertyAnimator?

  func setControlsHidden(_ hidden: Bool) {
    if hidden, hiddenBar == nil { acquireBar() }
    guard let bar = hiddenBar else { return }
    if let animator = visibilityAnimator, animator.state == .active {
      animator.stopAnimation(false)
      animator.finishAnimation(at: .current)
    }
    let alpha: CGFloat = hidden ? 0 : 1
    let hiddenTransform = CGAffineTransform(translationX: 0, y: -18).scaledBy(x: 0.95, y: 0.95)
    let transform: CGAffineTransform = hidden ? hiddenTransform : .identity
    if UIAccessibility.isReduceMotionEnabled {
      bar.alpha = alpha
      bar.transform = .identity
      if !hidden { restoreBar() }
      return
    }
    let animator = UIViewPropertyAnimator(
      duration: hidden ? 0.36 : 0.32,
      dampingRatio: 0.92
    ) {
      bar.alpha = alpha
      bar.transform = transform
    }
    animator.addCompletion { [weak self] position in
      if !hidden && position == .end { self?.restoreBar() }
    }
    visibilityAnimator = animator
    animator.startAnimation()
  }

  private func acquireBar() {
    guard window != nil else { return }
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
    if let animator = visibilityAnimator, animator.state == .active {
      animator.stopAnimation(true)
    }
    visibilityAnimator = nil
    for gesture in popGestures { gesture.removeTarget(self, action: #selector(popStarted(_:))) }
    popGestures.removeAll()
    hiddenBar?.alpha = 1
    hiddenBar?.transform = .identity
    hiddenBar = nil
  }
}
