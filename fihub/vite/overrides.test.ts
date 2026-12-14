import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { RollupOutput } from "rollup";
import { build } from "vite";
import { overrides } from "./overrides";

/**
 * Writes the given files into a temporary project and bundles `app/index.ts`
 * with the overrides plugin, the way the client build resolves modules.
 *
 * @param files file contents keyed by path relative to the project root.
 * @returns the bundled code.
 */
async function bundle(
  files: Record<string, string>,
  packages: Record<string, string> = {}
) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fihub-overrides-"));
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }

  const output = (await build({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [
      overrides({ root, dir: path.join(root, "fihub/overrides"), packages }),
    ],
    resolve: { alias: { "~": path.join(root, "app") } },
    build: {
      write: false,
      minify: false,
      lib: { entry: path.join(root, "app/index.ts"), formats: ["es"] },
    },
  })) as RollupOutput[];

  fs.rmSync(root, { recursive: true, force: true });
  return output[0].output[0].code;
}

describe("overrides", () => {
  it("replaces an aliased import with the override at the same path", async () => {
    const code = await bundle({
      "app/index.ts": `import { label } from "~/components/Label"; console.log(label);`,
      "app/components/Label.ts": `export const label = "upstream";`,
      "fihub/overrides/app/components/Label.ts": `export const label = "override";`,
    });

    expect(code).toContain("override");
    expect(code).not.toContain("upstream");
  });

  it("replaces a relative import with the override at the same path", async () => {
    const code = await bundle({
      "app/index.ts": `import { label } from "./components/Label"; console.log(label);`,
      "app/components/Label.ts": `export const label = "upstream";`,
      "fihub/overrides/app/components/Label.ts": `export const label = "override";`,
    });

    expect(code).toContain("override");
    expect(code).not.toContain("upstream");
  });

  it("gives an override the upstream module through @upstream", async () => {
    const code = await bundle({
      "app/index.ts": `import { label } from "~/components/Label"; console.log(label);`,
      "app/components/Label.ts": `export const label = "upstream";`,
      "fihub/overrides/app/components/Label.ts": [
        `import { label as upstream } from "@upstream/app/components/Label";`,
        `export const label = upstream + " with override";`,
      ].join("\n"),
    });

    expect(code).toContain("upstream with override");
  });

  it("resolves @fihub to the fihub directory", async () => {
    const code = await bundle({
      "app/index.ts": `import { label } from "~/components/Label"; console.log(label);`,
      "app/components/Label.ts": `export const label = "upstream";`,
      "fihub/overrides/app/components/Label.ts": `export { label } from "@fihub/labels";`,
      "fihub/labels.ts": `export const label = "from fihub";`,
    });

    expect(code).toContain("from fihub");
  });

  it("replaces a package with a fihub module, which still reaches the package", async () => {
    const code = await bundle(
      {
        "app/index.ts": `import { label } from "labels"; console.log(label);`,
        "node_modules/labels/package.json": `{ "name": "labels", "main": "index.js" }`,
        "node_modules/labels/index.js": `export const label = "package";`,
        "fihub/labels/index.ts": [
          `import { label as original } from "labels";`,
          `export const label = original + " replaced";`,
        ].join("\n"),
      },
      { labels: "fihub/labels/index.ts" }
    );

    expect(code).toContain("package replaced");
  });

  it("keeps modules that have no override", async () => {
    const code = await bundle({
      "app/index.ts": `import { label } from "~/components/Label"; console.log(label);`,
      "app/components/Label.ts": `export const label = "upstream";`,
    });

    expect(code).toContain("upstream");
  });
});
