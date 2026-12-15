import styled, { css } from "styled-components";
import { s } from "@shared/styles";

type Props = {
  active?: boolean;
  disabled?: boolean;
  hovering?: boolean;
};

const highlighted = css`
  color: ${s("text")};
  background: ${s("sidebarControlHoverBackground")};
`;

export default styled.button.attrs((props) => ({
  type: props.type || "button",
}))<Props>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  flex: 0 0 auto;
  min-width: 32px;
  height: 32px;
  padding: 0 4px;
  cursor: var(--pointer);
  border: none;
  border-radius: 6px;
  background: none;
  outline: none;
  pointer-events: all;
  position: relative;
  transition:
    background 100ms ease-in-out,
    color 100ms ease-in-out;
  color: ${s("textSecondary")};

  &:hover,
  &[data-state="open"] {
    ${highlighted}
  }

  &:focus-visible {
    outline: 2px solid ${s("accent")};
    outline-offset: -2px;
  }

  ${(props) => (props.hovering || props.active) && highlighted};

  &:disabled {
    opacity: 0.3;
    cursor: default;
    background: none;
  }
`;
