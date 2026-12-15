import styled from "styled-components";
import type { MenuItem } from "@shared/editor/types";
import { s } from "@shared/styles";
import Tooltip from "~/components/Tooltip";
import { runMenuItem } from "../menus/mapMenuItems";
import { useEditor } from "./EditorContext";

interface ColorSection {
  /** The heading of the section. */
  title: string;
  /** The colors, each runs its editor command with its attrs. */
  items: MenuItem[];
}

interface Props {
  /** The sections of colors, such as text color and highlight. */
  sections: ColorSection[];
  /** Called after a color is applied. */
  onSelect: () => void;
}

/**
 * A grid of color swatches per section, applied to the selection.
 *
 * @param props - the component props.
 * @returns the color picker.
 */
export function ColorPicker({ sections, onSelect }: Props) {
  const { commands, view } = useEditor();
  const { state } = view;

  const handleClick = (item: MenuItem) => () => {
    runMenuItem(item, commands, view, state);
    onSelect();
  };

  return (
    <Wrapper>
      {sections.map((section) => (
        <div key={section.title}>
          <Title>{section.title}</Title>
          <Grid role="group" aria-label={section.title}>
            {section.items.map((item) => (
              <Tooltip
                key={item.label}
                content={item.label}
                delayDuration={300}
              >
                <Swatch
                  type="button"
                  aria-label={item.label}
                  aria-pressed={item.active?.(state) ?? false}
                  onClick={handleClick(item)}
                >
                  {item.icon}
                </Swatch>
              </Tooltip>
            ))}
          </Grid>
        </div>
      ))}
    </Wrapper>
  );
}

/**
 * The letter "A" in a text color, as the swatch of the color.
 *
 * @param props - the color of the letter.
 * @returns the swatch.
 */
export function TextColorSwatch({ color }: { color: string }) {
  return <Letter style={{ color }}>A</Letter>;
}

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 6px 12px 10px;
`;

const Title = styled.div`
  font-size: 13px;
  font-weight: 500;
  color: ${s("textSecondary")};
  padding: 4px 0 6px;
`;

const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(5, 32px);
  gap: 4px;
`;

const Swatch = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: none;
  cursor: var(--pointer);
  color: ${s("text")};

  &:hover,
  &:focus-visible {
    background: ${s("sidebarControlHoverBackground")};
    outline: none;
  }

  &[aria-pressed="true"] {
    box-shadow: inset 0 0 0 2px ${s("accent")};
  }
`;

const Letter = styled.span`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px ${s("divider")};
  font-size: 13px;
  font-weight: 600;
  line-height: 1;
`;
