import { useLayoutEffect } from "react";
import type { DefaultTheme } from "styled-components";

/**
 * Maps the active styled-components theme to the CSS variables the shadcn
 * components use, so both follow the same palette, appearance and workspace
 * accent.
 *
 * @param theme the active theme.
 * @returns the CSS variables by name.
 */
export function cssVariables(theme: DefaultTheme): Record<string, string> {
  return {
    "--font-family": theme.fontFamily,
    "--background": theme.background,
    "--foreground": theme.text,
    "--card": theme.background,
    "--card-foreground": theme.text,
    "--popover": theme.menuBackground,
    "--popover-foreground": theme.text,
    "--primary": theme.accent,
    "--primary-foreground": theme.accentText,
    "--secondary": theme.listItemHoverBackground,
    "--secondary-foreground": theme.text,
    "--muted": theme.listItemHoverBackground,
    "--muted-foreground": theme.textSecondary,
    "--accent": theme.menuItemSelected,
    "--accent-foreground": theme.text,
    "--destructive": theme.danger,
    "--border": theme.divider,
    "--input": theme.inputBorder,
    "--ring": theme.selected,
    "--sidebar": theme.sidebarBackground,
    "--sidebar-foreground": theme.sidebarText,
    "--sidebar-primary": theme.accent,
    "--sidebar-primary-foreground": theme.accentText,
    "--sidebar-accent": theme.sidebarActiveBackground,
    "--sidebar-accent-foreground": theme.text,
    "--sidebar-border": theme.divider,
    "--sidebar-ring": theme.selected,
  };
}

/**
 * Writes the theme's CSS variables and dark class to the root element.
 *
 * @param theme the active theme.
 */
export function useThemeVariables(theme: DefaultTheme) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    for (const [name, value] of Object.entries(cssVariables(theme))) {
      root.style.setProperty(name, value);
    }
    root.classList.toggle("dark", theme.isDark);
  }, [theme]);
}
