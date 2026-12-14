import { renderToString } from "react-dom/server";
import styled, {
  createGlobalStyle,
  ServerStyleSheet,
  StyleSheetManager,
} from "styled-components";
import { hairlines } from "./hairlines";

const css = (element: React.ReactElement) => {
  const sheet = new ServerStyleSheet();
  renderToString(
    sheet.collectStyles(
      <StyleSheetManager stylisPlugins={[hairlines]}>
        {element}
      </StyleSheetManager>
    )
  );
  return sheet.getStyleTags();
};

describe("hairlines", () => {
  it("draws 1px borders as hairlines and leaves other widths alone", () => {
    const Box = styled.div`
      border: 1px solid red;
      border-bottom: 1px solid ${"#eee"};
      border-inline-start-width: 1px;
      border-top: 2px solid blue;
      border-radius: 1px;
      padding: 1px;
    `;

    const output = css(<Box />);

    expect(output).toContain("border:0.5px solid red;");
    expect(output).toContain("border-bottom:0.5px solid #eee;");
    expect(output).toContain("border-inline-start-width:0.5px;");
    expect(output).toContain("border-top:2px solid blue;");
    expect(output).toContain("border-radius:1px;");
    expect(output).toContain("padding:1px;");
  });

  it("draws 1px shadow rings as hairlines, also in global styles", () => {
    const Global = createGlobalStyle`
      .menu {
        box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.1), 0 4px 6px -1px black;
      }
    `;

    const output = css(<Global />);

    expect(output).toContain(
      "box-shadow:0 0 0 0.5px rgba(0, 0, 0, 0.1),0 4px 6px -1px black;"
    );
  });
});
