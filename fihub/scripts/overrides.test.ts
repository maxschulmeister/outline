import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  checkOverrides,
  createLock,
  findOverrides,
  renderTypes,
} from "./overrides";

/**
 * Writes the given files into a temporary project.
 *
 * @param files file contents keyed by path relative to the project root.
 * @returns the project root and its overrides directory.
 */
function project(files: Record<string, string>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fihub-overrides-"));
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
  return { root, dir: path.join(root, "fihub/overrides") };
}

/** Hashes a file by its content, standing in for `git hash-object`. */
const hash = (file: string) => `hash:${fs.readFileSync(file, "utf8")}`;

describe("findOverrides", () => {
  it("lists override files by their upstream path, without tests or dotfiles", () => {
    const { dir } = project({
      "fihub/overrides/app/components/Tooltip.tsx": "",
      "fihub/overrides/app/components/Tooltip.test.tsx": "",
      "fihub/overrides/app/.DS_Store": "",
      "fihub/overrides/shared/styles/theme.ts": "",
    });

    expect(findOverrides(dir)).toEqual([
      "app/components/Tooltip.tsx",
      "shared/styles/theme.ts",
    ]);
  });

  it("returns nothing when the directory does not exist", () => {
    expect(findOverrides(path.join(os.tmpdir(), "fihub-missing"))).toEqual([]);
  });
});

describe("checkOverrides", () => {
  it("passes when every override matches the upstream file it was synced against", () => {
    const { root, dir } = project({
      "app/components/Tooltip.tsx": "v1",
      "fihub/overrides/app/components/Tooltip.tsx": "",
    });
    const lock = createLock(root, findOverrides(dir), hash);

    expect(checkOverrides({ root, dir, lock, hash })).toEqual([]);
  });

  it("reports an override whose upstream file changed", () => {
    const { root, dir } = project({
      "app/components/Tooltip.tsx": "v1",
      "fihub/overrides/app/components/Tooltip.tsx": "",
    });
    const lock = createLock(root, findOverrides(dir), hash);
    fs.writeFileSync(path.join(root, "app/components/Tooltip.tsx"), "v2");

    expect(checkOverrides({ root, dir, lock, hash })).toEqual([
      {
        kind: "drifted",
        path: "app/components/Tooltip.tsx",
        from: "hash:v1",
        to: "hash:v2",
      },
    ]);
  });

  it("reports an override whose upstream file is gone", () => {
    const { root, dir } = project({
      "fihub/overrides/app/components/Tooltip.tsx": "",
    });

    expect(checkOverrides({ root, dir, lock: {}, hash })).toEqual([
      { kind: "orphaned", path: "app/components/Tooltip.tsx" },
    ]);
  });

  it("reports an override that was never synced", () => {
    const { root, dir } = project({
      "app/components/Tooltip.tsx": "v1",
      "fihub/overrides/app/components/Tooltip.tsx": "",
    });

    expect(checkOverrides({ root, dir, lock: {}, hash })).toEqual([
      { kind: "unsynced", path: "app/components/Tooltip.tsx" },
    ]);
  });

  it("reports a lock entry whose override was removed", () => {
    const { root, dir } = project({ "app/components/Tooltip.tsx": "v1" });
    const lock = { "app/components/Tooltip.tsx": "hash:v1" };

    expect(checkOverrides({ root, dir, lock, hash })).toEqual([
      { kind: "unsynced", path: "app/components/Tooltip.tsx" },
    ]);
  });
});

describe("renderTypes", () => {
  it("checks each override against the upstream module it replaces", () => {
    expect(
      renderTypes([
        "app/components/Tooltip.tsx",
        "app/components/Menu/index.tsx",
      ])
    ).toContain(
      [
        `  Matches<`,
        `    typeof import("./overrides/app/components/Tooltip"),`,
        `    typeof import("@upstream/app/components/Tooltip")`,
        `  >,`,
        `  Matches<`,
        `    typeof import("./overrides/app/components/Menu/index"),`,
        `    typeof import("@upstream/app/components/Menu/index")`,
        `  >,`,
      ].join("\n")
    );
  });
});
