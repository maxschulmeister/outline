import { palette } from "@shared/utils/color";
import { distinct } from "./palette";

describe("user color palette", () => {
  // Cyan is left out: it is the comment mark color, which user colors clash
  // with in the editor.
  const hues = [
    distinct.orange,
    distinct.lime,
    distinct.green,
    distinct.violet,
    distinct.purple,
    distinct.teal,
    distinct.pink,
  ];

  it("rotates through the distinct hues", () => {
    expect(palette).toEqual(hues);
  });
});
