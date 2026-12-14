import { readableColor } from "polished";
import styled from "styled-components";
import Flex from "~/components/Flex";

// fihub: upstream's initials, with solid text in whichever of white or the
// text color contrasts more with the avatar color. Upstream uses translucent
// text and a luminance cutoff, which leaves white text on the light distinct
// hues.

const Initials = styled(Flex)<{
  /** The color of the background, defaults to textTertiary. */
  color?: string;
  /** Content is only used to calculate font size, use children to render. */
  content?: string;
  /** The size of the avatar */
  size: number;
}>`
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;

  // Allows a parent to nudge the initials away from an edge that is masked off,
  // so they remain optically centered in the visible area.
  padding-right: var(--initials-inset, 0px);
  transition: padding-right 100ms;

  color: ${(props) =>
    readableColor(
      props.color ?? props.theme.textTertiary,
      props.theme.almostBlack,
      props.theme.white,
      false
    )};
  background-color: ${(props) => props.color ?? props.theme.textTertiary};
  width: ${(props) => props.size}px;
  height: ${(props) => props.size}px;
  flex-shrink: 0;

  // adjust font size down for each additional character
  font-size: ${(props) => props.size / 2 - (props.content?.length ?? 0)}px;
  font-weight: 500;
`;

export default Initials;
