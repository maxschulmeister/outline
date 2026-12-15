import manifestStylesheets from "./manifestStylesheets";

describe("manifestStylesheets", () => {
  it("lists the CSS of an entry and of the chunks it imports, once each", () => {
    const manifest = {
      "app/index.tsx": {
        file: "assets/index.js",
        src: "app/index.tsx",
        isEntry: true,
        imports: ["_vendor.js", "_shared.js"],
        css: ["assets/index.css"],
      },
      "_vendor.js": {
        file: "assets/vendor.js",
        src: "_vendor.js",
        imports: ["_shared.js"],
        css: ["assets/vendor.css"],
      },
      "_shared.js": {
        file: "assets/shared.js",
        src: "_shared.js",
        imports: ["app/index.tsx"],
        css: ["assets/index.css", "assets/shared.css"],
      },
      "plugins/agents/client/AgentPanel.tsx": {
        file: "assets/AgentPanel.js",
        src: "plugins/agents/client/AgentPanel.tsx",
        imports: [],
        css: ["assets/AgentPanel.css"],
      },
    };

    expect(manifestStylesheets(manifest, "app/index.tsx")).toEqual([
      "assets/index.css",
      "assets/vendor.css",
      "assets/shared.css",
    ]);
  });

  it("returns nothing for an entry that is not in the manifest", () => {
    expect(manifestStylesheets({}, "app/index.tsx")).toEqual([]);
  });
});
