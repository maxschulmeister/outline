import * as React from "react";

// Replaces radix-ui/visually-hidden, see fihub/vite/overrides.ts.

export const VISUALLY_HIDDEN_STYLES: React.CSSProperties = Object.freeze({
  position: "absolute",
  border: 0,
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clip: "rect(0, 0, 0, 0)",
  whiteSpace: "nowrap",
  wordWrap: "normal",
});

/** Hides its content visually while keeping it available to screen readers. */
export const VisuallyHidden = React.forwardRef<
  HTMLSpanElement,
  React.ComponentPropsWithoutRef<"span">
>(({ style, ...props }, ref) => (
  <span ref={ref} {...props} style={{ ...VISUALLY_HIDDEN_STYLES, ...style }} />
));
VisuallyHidden.displayName = "VisuallyHidden";

export const Root = VisuallyHidden;
