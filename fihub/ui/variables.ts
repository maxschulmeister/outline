import { useLayoutEffect } from "react";
import type { DefaultTheme } from "styled-components";

/**
 * Maps the active styled-components theme to the CSS variables the shadcn
 * components use, prefixed with `ui-` so they do not collide with variables
 * upstream styles set, so both follow the same palette, appearance and workspace
 * accent.
 *
 * @param theme the active theme.
 * @returns the CSS variables by name.
 */
export function cssVariables(theme: DefaultTheme): Record<string, string> {
  return {
    "--ui-font": theme.fontFamily,
    "--ui-background": theme.background,
    "--ui-foreground": theme.text,
    "--ui-card": theme.background,
    "--ui-card-foreground": theme.text,
    "--ui-popover": theme.menuBackground,
    "--ui-popover-foreground": theme.text,
    "--ui-primary": theme.accent,
    "--ui-primary-foreground": theme.accentText,
    "--ui-secondary": theme.listItemHoverBackground,
    "--ui-secondary-foreground": theme.text,
    "--ui-muted": theme.listItemHoverBackground,
    "--ui-muted-foreground": theme.textSecondary,
    "--ui-accent": theme.menuItemSelected,
    "--ui-accent-foreground": theme.text,
    "--ui-destructive": theme.danger,
    "--ui-border": theme.divider,
    "--ui-input": theme.inputBorder,
    "--ui-ring": theme.inputBorderFocused,
    "--ui-sidebar": theme.sidebarBackground,
    "--ui-sidebar-foreground": theme.sidebarText,
    "--ui-sidebar-primary": theme.accent,
    "--ui-sidebar-primary-foreground": theme.accentText,
    "--ui-sidebar-accent": theme.sidebarActiveBackground,
    "--ui-sidebar-accent-foreground": theme.text,
    "--ui-sidebar-border": theme.divider,
    "--ui-sidebar-ring": theme.inputBorderFocused,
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
