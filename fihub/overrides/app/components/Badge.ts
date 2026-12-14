import { transparentize } from "polished";
import styled from "styled-components";

// fihub: the shadcn badge. Plain badges are the outline variant, primary
// badges the secondary variant, and yellow badges a tint of the warning color.

const Badge = styled.span<{ yellow?: boolean; primary?: boolean }>`
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 8px;
  margin: 0 2px;
  border: 1px solid
    ${({ yellow, primary, theme }) =>
      yellow || primary ? "transparent" : theme.divider};
  border-radius: 9999px;
  background: ${({ yellow, primary, theme }) =>
    yellow
      ? transparentize(0.85, theme.yellow)
      : primary
        ? "var(--ui-secondary)"
        : "transparent"};
  color: var(--ui-foreground);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  user-select: none;
  white-space: nowrap;
`;

export default Badge;
