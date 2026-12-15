import type * as React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

const mounted = new Set<() => void>();

// Unmount after each test, also when it fails, so that an open popup does not
// cover the next test's elements, and reset what tests change on the page.
afterEach(async () => {
  mounted.forEach((unmount) => unmount());
  history.replaceState(null, "", location.pathname);

  // Let effect cleanups of the unmounted popups run before the next test.
  await new Promise((resolve) => setTimeout(resolve));
});

/**
 * Renders an element into a new container in the document, for tests that run
 * in a browser and drive it with real input instead of act(). It is unmounted
 * after the test.
 *
 * @param element the element to render.
 * @returns the container and a function that unmounts it.
 */
export function render(element: React.ReactElement) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  flushSync(() => root.render(element));

  const unmount = () => {
    if (mounted.delete(unmount)) {
      root.unmount();
      container.remove();
    }
  };
  mounted.add(unmount);
  return { container, unmount };
}

/**
 * Whether a popup is open, by the Radix `data-state` of its content.
 *
 * @param testId the `data-testid` of the popup content.
 * @returns true if the popup is open.
 */
export function isOpen(testId = "popup") {
  return (
    document
      .querySelector(`[data-testid=${testId}]`)
      ?.getAttribute("data-state") === "open"
  );
}

/**
 * Whether a modal popup has locked the page's scrolling.
 *
 * @returns true if the root or body hides its overflow.
 */
export function isScrollLocked() {
  return [document.documentElement, document.body].some(
    (el) => el.style.overflow === "hidden"
  );
}

/**
 * Waits until the browser has painted, and the work UI SDK popups schedule
 * after a paint, such as the scroll lock, has run.
 *
 * @returns a promise that resolves after the paint.
 */
export function afterPaint() {
  return new Promise<void>((resolve) =>
    requestAnimationFrame(() => setTimeout(resolve))
  );
}
