import fs from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import type { Plugin } from "vite";

/** Import prefix that resolves to the upstream module, skipping overrides. */
export const UPSTREAM_PREFIX = "@upstream/";

/** Import prefix that resolves to fork-only modules in the fihub directory. */
export const FIHUB_PREFIX = "@fihub/";

/** Packages that fork modules replace, by import specifier. */
export const PACKAGES: Record<string, string> = {
  "outline-icons": "fihub/icons/index.tsx",
  "radix-ui/collapsible": "fihub/radix/collapsible.tsx",
  "radix-ui/context-menu": "fihub/radix/context-menu.tsx",
  "radix-ui/dialog": "fihub/radix/dialog.tsx",
  "radix-ui/direction": "fihub/radix/direction.tsx",
  "radix-ui/dropdown-menu": "fihub/radix/dropdown-menu.tsx",
  "radix-ui/hover-card": "fihub/radix/hover-card.tsx",
  "radix-ui/popover": "fihub/radix/popover.tsx",
  "radix-ui/slot": "fihub/radix/slot.tsx",
  "radix-ui/switch": "fihub/radix/switch.tsx",
  "radix-ui/tabs": "fihub/radix/tabs.tsx",
  "radix-ui/toolbar": "fihub/radix/toolbar.tsx",
  "radix-ui/visually-hidden": "fihub/radix/visually-hidden.tsx",
  vaul: "fihub/radix/vaul.tsx",
};

export interface OverridesOptions {
  /** The project root that upstream paths are relative to. */
  root: string;
  /** The directory that mirrors the project root with replacement files. */
  dir: string;
  /**
   * Replacement modules for packages, by import specifier, relative to the
   * root. Imports from the replacement's own directory reach the package.
   */
  packages?: Record<string, string>;
}

/**
 * Vite plugins for the fork: Tailwind for the components in fihub/ui, and a
 * resolver that replaces a project file with the file at the same relative
 * path in the overrides directory, so the fork can change upstream modules
 * without editing them. An override reaches the module it replaces through
 * `@upstream/<path>`, and fork-only modules through `@fihub/<path>`. Imports
 * of a package listed in `packages` resolve to its replacement module. Overrides apply to the client build only; the server
 * keeps running upstream code.
 *
 * @param options the project root and the overrides directory.
 * @returns the Vite plugins.
 */
export function overrides(options: OverridesOptions): Plugin[] {
  // Vite resolves modules to real paths, so compare against real paths too.
  const root = fs.realpathSync(options.root);
  const dir = path.join(root, path.relative(options.root, options.dir));
  const packages = options.packages ?? PACKAGES;

  const resolver: Plugin = {
    name: "fihub-overrides",
    enforce: "pre",
    async resolveId(source, importer, options) {
      const resolveOptions = { ...options, skipSelf: true };

      if (source.startsWith(UPSTREAM_PREFIX)) {
        return this.resolve(
          path.join(root, source.slice(UPSTREAM_PREFIX.length)),
          importer,
          resolveOptions
        );
      }

      const replacement = packages[source];
      if (
        replacement &&
        !importer?.startsWith(
          path.dirname(path.join(root, replacement)) + path.sep
        )
      ) {
        return this.resolve(
          path.join(root, replacement),
          importer,
          resolveOptions
        );
      }

      if (source.startsWith(FIHUB_PREFIX)) {
        return this.resolve(
          path.join(root, "fihub", source.slice(FIHUB_PREFIX.length)),
          importer,
          resolveOptions
        );
      }

      const resolved = await this.resolve(source, importer, resolveOptions);
      if (!resolved || resolved.external) {
        return resolved;
      }

      const [file, query] = resolved.id.split("?");
      const relative = path.relative(root, file);
      if (relative.startsWith("..") || path.isAbsolute(relative)) {
        return resolved;
      }

      const override = path.join(dir, relative);
      if (!fs.existsSync(override)) {
        return resolved;
      }
      return query ? `${override}?${query}` : override;
    },
  };

  return [resolver, ...tailwindcss()];
}
