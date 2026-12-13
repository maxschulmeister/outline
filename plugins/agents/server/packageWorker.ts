import {
  DefaultPackageManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";

export interface PackageWorkerRequest {
  action: "install" | "remove";
  agentDir: string;
  source: string;
}

export type PackageWorkerResponse =
  | { ok: true; installedPath?: string }
  | { ok: false; error: string };

/**
 * Installs or removes one remote npm or git Pi package inside an isolated profile.
 *
 * @param request the package action, isolated agent directory, and remote source.
 * @returns the installed package directory path for install operations.
 * @throws if the source is not a remote npm or git specifier or installation fails.
 */
export async function runPackageAction(
  request: PackageWorkerRequest
): Promise<{ installedPath?: string }> {
  if (!isRemoteSource(request.source)) {
    throw new Error("Only npm packages and git repositories can be installed.");
  }
  const manager = new DefaultPackageManager({
    cwd: request.agentDir,
    agentDir: request.agentDir,
    settingsManager: SettingsManager.inMemory(),
    commandOutput: "capture",
  });
  if (request.action === "install") {
    await manager.install(request.source);
    const installedPath = manager.getInstalledPath(request.source, "user");
    if (!installedPath) {
      throw new Error("Installed extension package could not be located.");
    }
    return { installedPath };
  }
  await manager.remove(request.source);
  return {};
}

function isRemoteSource(source: string): boolean {
  return (
    source.startsWith("npm:") ||
    source.startsWith("git:") ||
    source.startsWith("https://") ||
    source.startsWith("http://") ||
    source.startsWith("ssh://") ||
    /^git@[a-zA-Z0-9.-]+:/.test(source)
  );
}

if (require.main === module) {
  process.once("message", (request: PackageWorkerRequest) => {
    void runPackageAction(request)
      .then((result) => {
        const response: PackageWorkerResponse = { ok: true, ...result };
        process.send?.(response);
        process.exit(0);
      })
      .catch((err) => {
        const response: PackageWorkerResponse = {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : "Could not manage Pi extension package.",
        };
        process.send?.(response);
        process.exit(1);
      });
  });
}
