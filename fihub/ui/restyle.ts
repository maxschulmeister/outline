import { createGlobalStyle } from "styled-components";
import {
  LabelText,
  NativeInput,
  NativeTextarea,
  Outline,
} from "~/components/Input";
import Heading from "~/components/Heading";
import { IconWrapper as SidebarIconWrapper } from "~/components/Sidebar/components/SidebarLink";

const mix = (color: string, percent: number) =>
  `color-mix(in oklab, var(${color}) ${percent}%, transparent)`;

/**
 * Restyles upstream components that are too large to replace in
 * fihub/overrides, through their exported styled parts, so that they look
 * like the shadcn components. Selectors carry an element name, which beats an
 * upstream base rule wherever it loads, while upstream rules that restyle a
 * part in context, with two classes, still win.
 */
export const Restyle = createGlobalStyle`
  :focus-visible {
    outline-color: var(--ui-ring);
  }

  /* Interface text is 14px on desktop, as in shadcn. Documents keep 16px:
     their layout is sized in em, and the editor container reads the body
     size into its paragraph size. */
  @media (min-width: ${(props) => props.theme.breakpoints.tablet}px) {
    html:root {
      --font-size-body: 14px;
    }
  }

  [role="main"]:has(div.ProseMirror),
  div:has(> div.ProseMirror) {
    --font-size-body: 16px;
    font-size: 16px;
  }

  /* Input: the shadcn input. */
  div${Outline} {
    border-color: var(--ui-input);
    border-radius: var(--ui-radius);
    background: ${(props) => (props.theme.isDark ? mix("--ui-input", 30) : "transparent")};
    transition:
      border-color 150ms,
      box-shadow 150ms;
  }

  div${Outline}:focus-within {
    border-color: var(--ui-ring);
    box-shadow: 0 0 0 3px ${mix("--ui-ring", 50)};
  }

  div${Outline} > span:has(+ ${NativeInput}) svg {
    fill: var(--ui-muted-foreground);
  }

  input${NativeInput}, textarea${NativeTextarea} {
    padding-inline-end: 10px;

    &:first-child {
      padding-inline-start: 10px;
    }

    &::placeholder {
      color: var(--ui-muted-foreground);
    }
  }

  @media (min-width: ${(props) => props.theme.breakpoints.tablet}px) {
    input${NativeInput}, textarea${NativeTextarea} {
      font-size: 14px;
    }
  }

  /* Page titles: semibold with tight tracking. */
  h1${Heading} {
    font-size: 30px;
    letter-spacing: -0.025em;
  }

  /* Sidebar links: shadcn's sidebar menu buttons. */
  a:has(> span > ${SidebarIconWrapper}) {
    font-weight: 400;
    border-radius: calc(var(--ui-radius) * 0.8);

    &[aria-current="page"] {
      font-weight: 500;
    }
  }

  div${LabelText} {
    font-size: 14px;
    font-weight: 500;
    padding-bottom: 8px;
  }
`;
