import * as React from "react";

// Replaces radix-ui/direction, see fihub/vite/overrides.ts.

type Direction = "ltr" | "rtl";

const DirectionContext = React.createContext<Direction | undefined>(undefined);

/** Provides the reading direction to the components below it. */
export function DirectionProvider({
  dir,
  children,
}: {
  dir: Direction;
  children?: React.ReactNode;
}) {
  return (
    <DirectionContext.Provider value={dir}>
      {children}
    </DirectionContext.Provider>
  );
}

export const Provider = DirectionProvider;

/**
 * Reads the reading direction.
 *
 * @param localDir a direction that takes precedence over the provided one.
 * @returns the direction, left to right by default.
 */
export function useDirection(localDir?: Direction): Direction {
  const globalDir = React.useContext(DirectionContext);
  return localDir || globalDir || "ltr";
}
