import { transparentize } from "polished";
import type { DefaultTheme, Colors } from "styled-components";
import { breakpoints } from "@shared/styles/breakpoint";
import { dark, distinct, light as lightPalette } from "@fihub/theme/palette";

// Same theme keys as upstream, with colors from the anilume palette. Primary
// actions use the neutral ink color; the brand color marks links, focus and
// selection.

const { neutral, brand, negative, warning, positive, info } = lightPalette;

const defaultColors: Colors = {
  transparent: "transparent",
  almostBlack: neutral[12],
  lightBlack: dark.neutral[5],
  almostWhite: dark.neutral[12],
  veryDarkBlue: dark.neutral[1],
  slate: neutral[10],
  slateLight: neutral[6],
  slateDark: neutral[11],
  smoke: neutral[2],
  smokeLight: neutral[1],
  smokeDark: neutral[4],
  white: "#FFFFFF",
  white05: "rgba(255, 255, 255, 0.05)",
  white10: "rgba(255, 255, 255, 0.1)",
  white50: "rgba(255, 255, 255, 0.5)",
  white75: "rgba(255, 255, 255, 0.75)",
  black: "#000",
  black05: "rgba(0, 0, 0, 0.05)",
  black10: "rgba(0, 0, 0, 0.1)",
  black50: "rgba(0, 0, 0, 0.50)",
  black75: "rgba(0, 0, 0, 0.75)",
  accent: neutral[12],
  yellow: warning[9],
  warmGrey: neutral[3],
  danger: negative[9],
  warning: distinct.orange,
  success: positive[9],
  info: info[8],
  brand: {
    red: distinct.pink,
    pink: distinct.purple,
    purple: distinct.violet,
    blue: info[9],
    marine: distinct.cyan,
    dusk: brand[9],
    green: distinct.green,
    yellow: warning[9],
  },
};

// Popups have shadcn's 1px ring in the text color at 10% and its shadows.
const ring = (color: string) => `0 0 0 1px ${transparentize(0.9, color)}`;
const shadowMedium =
  "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)";
const shadowLarge =
  "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)";

/** The narrowest the content of a sidebar can be, excluding its padding. */
const sidebarMinWidth = 240;

const sidebarPadding = 16;

const spacing = {
  sidebarWidth: 260,
  sidebarRightWidth: 300,
  sidebarCollapsedWidth: 16,
  sidebarMinWidth,
  sidebarMaxWidth: 500,
  /** The narrowest a sidebar can be resized to, including its padding. */
  sidebarResizeMinWidth: sidebarMinWidth + sidebarPadding,
};

const buildBaseTheme = (input: Partial<Colors>) => {
  const colors = {
    ...defaultColors,
    ...input,
  };

  return {
    fontFamily:
      "'Instrument Sans Variable', 'Instrument Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, sans-serif",
    fontFamilyMono:
      "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, Courier, monospace",
    fontFamilyEmoji:
      "Apple Color Emoji, Segoe UI Emoji, Segoe UI Symbol, Segoe UI, Twemoji Mozilla, Noto Color Emoji, Android Emoji",
    fontWeightRegular: 400,
    fontWeightMedium: 500,
    fontWeightBold: 600,
    accentText: colors.white,
    selected: brand[9],
    textHighlight: warning[4],
    textHighlightForeground: neutral[12],
    commentMarkBackground: transparentize(0.6, distinct.cyan),
    commentedImageOutlineDark: distinct.cyan,
    commentedImageOutlineLight: transparentize(0.7, distinct.cyan),
    code: neutral[12],
    codeComment: "#008000",
    codePunctuation: "#393a34",
    codeNumber: "#0550ae",
    codeProperty: "#ff0000",
    codeTag: "#800000",
    codeClassName: "#00578a",
    codeString: "#a31515",
    codeSelector: "#800000",
    codeAttrName: "#ff0000",
    codeAttrValue: neutral[12],
    codeEntity: "#ff0000",
    codeKeyword: "#00009f",
    codeFunction: "#393A34",
    codeStatement: "#ff0000",
    codePlaceholder: "#3d8fd1",
    codeInserted: "#0550ae",
    codeImportant: "#e90e90",
    codeConstant: "#0550ae",
    codeParameter: neutral[12],
    codeOperator: "#393a34",
    noticeInfoBackground: neutral[9],
    noticeInfoText: neutral[11],
    noticeTipBackground: brand[9],
    noticeTipText: brand[11],
    noticeWarningBackground: warning[9],
    noticeWarningText: warning[11],
    noticeSuccessBackground: positive[9],
    noticeSuccessText: positive[11],
    tableSelectedBackground: transparentize(0.9, brand[9]),
    breakpoints,
    ...colors,
    ...spacing,
  };
};

/**
 * Builds the light theme.
 *
 * @param input colors that replace the defaults, such as a workspace accent.
 * @returns the theme.
 */
export const buildLightTheme = (input: Partial<Colors>): DefaultTheme => {
  const colors = buildBaseTheme(input);

  return {
    ...colors,
    isDark: false,
    background: "#FFFFFF",
    backgroundSecondary: neutral[2],
    backgroundTertiary: neutral[4],
    backgroundQuaternary: neutral[5],
    link: brand[11],
    cursor: neutral[12],
    text: neutral[12],
    textSecondary: neutral[11],
    textTertiary: neutral[10],
    textDiffInserted: neutral[12],
    textDiffInsertedBackground: transparentize(0.75, positive[9]),
    textDiffDeleted: neutral[11],
    textDiffDeletedBackground: transparentize(0.8, negative[9]),
    placeholder: neutral[9],
    sidebarBackground: neutral[2],
    sidebarHoverBackground: neutral[3],
    sidebarActiveBackground: neutral[4],
    sidebarControlHoverBackground: transparentize(0.92, neutral[12]),
    sidebarDraftBorder: neutral[7],
    sidebarText: neutral[11],
    backdrop: "rgba(0, 0, 0, 0.2)",
    shadow: "rgba(0, 25, 44, 0.16)",

    modalBackdrop: "rgba(0, 0, 0, 0.1)",
    modalBackground: "#FFFFFF",
    modalShadow: `${ring(neutral[12])}, ${shadowLarge}`,

    menuItemSelected: neutral[3],
    menuBackground: "#FFFFFF",
    menuShadow: `${ring(neutral[12])}, ${shadowMedium}`,
    divider: neutral[5],
    titleBarDivider: neutral[5],
    inputBorder: neutral[6],
    inputBorderFocused: neutral[8],
    inputBackground: "#FFFFFF",
    listItemHoverBackground: neutral[3],
    mentionBackground: neutral[3],
    mentionHoverBackground: neutral[4],
    tableSelected: brand[9],
    buttonNeutralBackground: "#FFFFFF",
    buttonNeutralHoverBackground: neutral[3],
    buttonNeutralText: neutral[12],
    buttonNeutralBorder: neutral[6],
    tooltipBackground: neutral[12],
    tooltipText: "#FFFFFF",
    toastBackground: "#FFFFFF",
    toastText: neutral[12],
    quote: neutral[6],
    codeBackground: neutral[2],
    codeBorder: neutral[4],
    embedBorder: neutral[6],
    horizontalRule: neutral[5],
    progressBarBackground: neutral[6],
    scrollbarBackground: neutral[2],
    scrollbarThumb: neutral[7],
  };
};

/**
 * Builds the dark theme.
 *
 * @param input colors that replace the defaults, such as a workspace accent.
 * @returns the theme.
 */
export const buildDarkTheme = (input: Partial<Colors>): DefaultTheme => {
  const colors = buildBaseTheme({
    accent: dark.neutral[12],
    ...input,
  });
  const n = dark.neutral;

  return {
    ...colors,
    accentText: input.accent ? colors.accentText : n[1],
    isDark: true,
    selected: dark.brand[9],
    background: n[1],
    backgroundSecondary: n[2],
    backgroundTertiary: n[4],
    backgroundQuaternary: n[5],
    link: dark.brand[11],
    text: n[12],
    cursor: n[12],
    textSecondary: n[11],
    textTertiary: n[10],
    textDiffInserted: n[12],
    textDiffInsertedBackground: transparentize(0.75, dark.positive[9]),
    textDiffDeleted: n[11],
    textDiffDeletedBackground: transparentize(0.8, dark.negative[9]),
    placeholder: n[8],
    sidebarBackground: n[2],
    sidebarHoverBackground: n[3],
    sidebarActiveBackground: n[4],
    sidebarControlHoverBackground: colors.white10,
    sidebarDraftBorder: n[7],
    sidebarText: n[11],
    backdrop: "rgba(0, 0, 0, 0.5)",
    shadow: "rgba(0, 0, 0, 0.6)",

    modalBackdrop: "rgba(0, 0, 0, 0.1)",
    modalBackground: n[2],
    modalShadow: `${ring(n[12])}, ${shadowLarge}`,

    menuItemSelected: n[4],
    menuBackground: n[2],
    menuShadow: `${ring(n[12])}, ${shadowMedium}`,
    divider: n[5],
    titleBarDivider: n[5],
    inputBorder: n[6],
    inputBorderFocused: n[8],
    inputBackground: n[2],
    listItemHoverBackground: n[3],
    mentionBackground: n[3],
    mentionHoverBackground: n[4],
    tableSelected: dark.brand[9],
    tableSelectedBackground: transparentize(0.8, dark.brand[9]),
    buttonNeutralBackground: n[1],
    buttonNeutralHoverBackground: n[3],
    buttonNeutralText: n[12],
    buttonNeutralBorder: n[6],
    tooltipBackground: n[12],
    tooltipText: n[1],
    toastBackground: n[2],
    toastText: n[12],
    quote: n[7],
    code: n[12],
    codeBackground: n[2],
    codeBorder: n[4],
    codeComment: "#6a9955",
    codePunctuation: "#b3b3b3",
    codeProperty: "#b5cea8",
    codeNumber: "#b5cea8",
    codeTag: "#b5cea8",
    codeOperator: "#d4d4d4",
    codeConstant: "#9cdcfe",
    codeParameter: "#9cdcfe",
    codeSelector: "#ce9178",
    codeEntity: "#d4d4d4",
    codeStatement: "#d16969",
    codeInserted: "#b5cea8",
    codeString: "#ce9178",
    codeKeyword: "#569Cd6",
    codeFunction: "#dcdcaa",
    codeClassName: "#4ec9b0",
    codeImportant: "#569Cd6",
    codeAttrName: "#9cdcfe",
    codeAttrValue: "#ce9178",
    embedBorder: n[6],
    horizontalRule: n[5],
    noticeInfoText: dark.neutral[11],
    noticeTipText: dark.brand[11],
    noticeWarningText: dark.warning[11],
    noticeSuccessText: dark.positive[11],
    commentMarkBackground: transparentize(0.7, distinct.cyan),
    textHighlight: dark.warning[6],
    textHighlightForeground: n[12],
    progressBarBackground: n[7],
    scrollbarBackground: n[1],
    scrollbarThumb: n[6],
  };
};

/**
 * Builds the dark theme with a black page, for OLED screens.
 *
 * @param input colors that replace the defaults, such as a workspace accent.
 * @returns the theme.
 */
export const buildPitchBlackTheme = (input: Partial<Colors>) => {
  const colors = buildDarkTheme(input);

  return {
    ...colors,
    background: colors.black,
    codeBackground: dark.neutral[1],
  };
};

export const light = buildLightTheme(defaultColors);

export default light as DefaultTheme;
