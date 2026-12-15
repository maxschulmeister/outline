import type * as React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

/**
 * Renders an element into a new container in the document, for tests that run
 * in a browser and drive it with real input instead of act().
 *
 * @param element the element to render.
 * @returns the container and a function that unmounts it.
 */
export function render(element: React.ReactElement) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  flushSync(() => root.render(element));
  return {
    container,
    unmount: () => {
      root.unmount();
      container.remove();
    },
  };
}
