import * as React from "react";

// fihub: UI SDK tooltips group without a provider, so the provider only marks
// that tooltips are inside one.

export const TooltipContext = React.createContext<boolean>(false);

export function useTooltipContext() {
  return React.useContext(TooltipContext);
}

type Props = {
  children: React.ReactNode;
  /** The duration from when the mouse enters the trigger until the tooltip gets opened */
  delayDuration?: number;
  /** How much time a user has to enter another trigger without incurring a delay again */
  skipDelayDuration?: number;
  /** Prevents the tooltip from opening */
  disableHoverableContent?: boolean;
};

/**
 * Wrap a collection of tooltips in a provider to allow them to share the same provider instance.
 */
export function TooltipProvider({ children }: Props) {
  return (
    <TooltipContext.Provider value={true}>{children}</TooltipContext.Provider>
  );
}
