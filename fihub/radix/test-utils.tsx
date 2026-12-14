import { act } from "react";
import type * as React from "react";
import { createRoot } from "react-dom/client";

// React only checks act() environments when this flag is set.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/**
 * Renders an element into a new container in the document.
 *
 * @param element the element to render.
 * @returns the container and a function that unmounts it.
 */
export async function render(element: React.ReactElement) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  return {
    container,
    unmount: () => act(() => root.unmount()),
  };
}
