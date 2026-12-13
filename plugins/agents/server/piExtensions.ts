import childProcess from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NotFoundError, ValidationError } from "@server/errors";
import { MutexLock } from "@server/utils/MutexLock";
import { Minute } from "@shared/utils/time";
import { isLoopbackUri } from "@shared/utils/urls";
import {
  BUILTIN_PI_EXTENSIONS,
  type InstalledPiExtension,
  type PiExtensionKind,
} from "../shared/types";
import type {
  PackageWorkerRequest,
  PackageWorkerResponse,
} from "./packageWorker";

const workspaceLocks = new Map<string, Promise<void>>();

const maxExtensions = 32;
const maxExtensionFileBytes = 2 * 1024 * 1024;
const extensionFilePattern =
  /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}\.(?:ts|js|mjs|cjs)$/;
const npmSpecPattern =
  /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*(?:@[a-zA-Z0-9._^~>=<|-]+)?$/;
const gitShorthandPattern =
  /^git:[a-zA-Z0-9.-]+\/[a-zA-Z0-9._/-]+(?:@[a-zA-Z0-9._/-]+)?$/;
const gitScpPattern =
  /^git@[a-zA-Z0-9.-]+:[a-zA-Z0-9._/-]+(?:@[a-zA-Z0-9._/-]+)?$/;

interface StoredPiExtension extends InstalledPiExtension {
  path: string;
}

/**
 * Returns the workspace's installed custom Pi extensions for settings display.
 *
 * @param teamId the Outline workspace ID.
 * @returns metadata for installed file, npm, and git extensions without server paths.
 */
export function listInstalledPiExtensions(
  teamId: string
): InstalledPiExtension[] {
  return readManifest(teamId).map(({ id, kind, name, source }) => ({
    id,
    kind,
    name,
    source,
  }));
}

/**
 * Returns the full Pi extension list for a workspace turn: built-ins plus workspace extensions.
 *
 * @param teamId the Outline workspace ID.
 * @returns built-in extension identifiers followed by installed extension paths.
 */
export function getWorkspacePiExtensions(teamId: string): string[] {
  const result: string[] = [...BUILTIN_PI_EXTENSIONS];
  const seen = new Set<string>(result);
  for (const entry of readManifest(teamId)) {
    if (!seen.has(entry.path)) {
      seen.add(entry.path);
      result.push(entry.path);
    }
  }
  return result;
}

/**
 * Validates and saves an uploaded Pi extension file in the workspace's isolated directory.
 *
 * @param teamId the Outline workspace ID.
 * @param originalName the uploaded filename.
 * @param content the file contents.
 * @returns metadata for the saved file extension.
 * @throws ValidationError if the filename, extension, size, or limit is invalid.
 */
export async function installPiExtensionFile(
  teamId: string,
  originalName: string,
  content: Buffer
): Promise<InstalledPiExtension> {
  const filename = validateExtensionFilename(originalName);
  if (!content.length || content.length > maxExtensionFileBytes) {
    throw ValidationError("Extension file must be non-empty and under 2 MB.");
  }

  return withWorkspaceExtensionLock(teamId, () => {
    const workspaceDir = getWorkspaceExtensionsDir(teamId);
    const extensionsDir = path.join(workspaceDir, "extensions");
    fs.mkdirSync(extensionsDir, { recursive: true, mode: 0o700 });

    const destPath = path.resolve(extensionsDir, filename);
    if (!isPathInside(destPath, extensionsDir)) {
      throw ValidationError("Invalid extension filename.");
    }

    const current = readManifest(teamId);
    const id = `file:${filename}`;
    const isReplacement = current.some((entry) => entry.id === id);
    if (!isReplacement && current.length >= maxExtensions) {
      throw ValidationError(
        `You can install up to ${maxExtensions} extensions.`
      );
    }

    fs.writeFileSync(destPath, content, { mode: 0o600 });
    const record: StoredPiExtension = {
      id,
      kind: "file",
      name: filename,
      source: filename,
      path: destPath,
    };
    const next = [...current.filter((entry) => entry.id !== id), record];
    writeManifest(teamId, next);
    return {
      id: record.id,
      kind: record.kind,
      name: record.name,
      source: record.source,
    };
  });
}

/**
 * Installs a remote npm or git Pi extension package into the workspace's isolated directory.
 *
 * @param teamId the Outline workspace ID.
 * @param rawSource an npm package specifier or git repository URL.
 * @returns metadata for the installed package extension.
 * @throws ValidationError if the source is invalid, points to a local path, or installation fails.
 */
export async function installPiExtensionPackage(
  teamId: string,
  rawSource: string
): Promise<InstalledPiExtension> {
  const parsed = parseRemotePackageSource(rawSource);

  return withWorkspaceExtensionLock(teamId, async () => {
    const current = readManifest(teamId);
    const id = `${parsed.kind}:${parsed.source}`;
    const isReplacement = current.some((entry) => entry.id === id);
    if (!isReplacement && current.length >= maxExtensions) {
      throw ValidationError(
        `You can install up to ${maxExtensions} extensions.`
      );
    }

    const workspaceDir = getWorkspaceExtensionsDir(teamId);
    const response = await runPackageWorker({
      action: "install",
      agentDir: workspaceDir,
      source: parsed.source,
    });
    const installedPath = response.installedPath
      ? path.resolve(response.installedPath)
      : undefined;
    if (
      !installedPath ||
      !isPathInside(installedPath, workspaceDir) ||
      !fs.existsSync(installedPath)
    ) {
      throw ValidationError(
        "Could not locate the installed extension package."
      );
    }

    const displayName = readPackageName(installedPath) ?? parsed.name;
    const record: StoredPiExtension = {
      id,
      kind: parsed.kind,
      name: displayName,
      source: parsed.source,
      path: installedPath,
    };
    const next = [...current.filter((entry) => entry.id !== id), record];
    writeManifest(teamId, next);
    return {
      id: record.id,
      kind: record.kind,
      name: record.name,
      source: record.source,
    };
  });
}

/**
 * Removes an installed file, npm, or git Pi extension from the workspace's isolated directory.
 *
 * @param teamId the Outline workspace ID.
 * @param id the installed extension identifier.
 * @throws NotFoundError if no installed extension matches the identifier.
 */
export async function removePiExtension(
  teamId: string,
  id: string
): Promise<void> {
  await withWorkspaceExtensionLock(teamId, async () => {
    const current = readManifest(teamId);
    const target = current.find((entry) => entry.id === id);
    if (!target) {
      throw NotFoundError("Extension not found.");
    }

    const workspaceDir = getWorkspaceExtensionsDir(teamId);
    if (target.kind === "file") {
      const extensionsDir = path.join(workspaceDir, "extensions");
      if (isPathInside(target.path, extensionsDir)) {
        fs.rmSync(target.path, { force: true });
      }
    } else {
      try {
        await runPackageWorker({
          action: "remove",
          agentDir: workspaceDir,
          source: target.source,
        });
      } catch {
        if (isPathInside(target.path, workspaceDir)) {
          fs.rmSync(target.path, { recursive: true, force: true });
        }
      }
    }

    writeManifest(
      teamId,
      current.filter((entry) => entry.id !== id)
    );
  });
}

/**
 * Returns the installed path to the Antigravity ACP provider extension for the workspace if present.
 *
 * @param teamId the Outline workspace ID.
 * @returns the extension path if installed or configured via env override, otherwise undefined.
 */
export function antigravityExtensionPath(teamId: string): string | undefined {
  const override = process.env.PI_ANTIGRAVITY_EXTENSION_PATH?.trim();
  if (override) {
    const resolved = path.resolve(override);
    return fs.existsSync(resolved) ? resolved : undefined;
  }
  return readManifest(teamId).find((entry) => isAntigravityPackage(entry.path))
    ?.path;
}

/**
 * Resolves and ensures an isolated per-workspace Pi extensions directory for Outline.
 *
 * @param teamId the Outline workspace ID.
 * @returns the absolute directory path with owner-only permissions.
 */
export function getWorkspaceExtensionsDir(teamId: string): string {
  const dir = workspaceExtensionsPath(teamId);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

/**
 * Resolves and ensures an isolated per-user Pi agent directory for Outline.
 *
 * @param userId the signed-in Outline user ID.
 * @returns the absolute directory path with owner-only permissions.
 */
export function getLocalAgentDir(userId: string): string {
  const dir = localAgentPath(userId);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

/**
 * Deletes a user's isolated local Pi agent directory if it exists.
 *
 * @param userId the deleted Outline user ID.
 */
export function removeLocalAgentDir(userId: string): void {
  fs.rmSync(localAgentPath(userId), { recursive: true, force: true });
}

/**
 * Builds an allowlisted worker environment for local Pi extensions and package operations.
 *
 * @param agentDir the isolated Pi directory for this worker.
 * @param extra additional worker-specific environment variables.
 * @returns the child process environment without Outline server secrets.
 */
export function buildLocalWorkerEnv(
  agentDir: string,
  extra?: Record<string, string>
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    HOME: process.env.HOME ?? os.homedir(),
    PI_CODING_AGENT_DIR: agentDir,
  };
  for (const key of [
    "PATH",
    "TMPDIR",
    "USER",
    "LANG",
    "AGY_ACP_BIN",
    "CLAUDE_CONFIG_DIR",
    "CLAUDE_CODE_ACCOUNT_UUID",
    "CLAUDE_CODE_DEVICE_ID",
  ]) {
    const value = process.env[key];
    if (value) {
      env[key] = value;
    }
  }
  if (extra) {
    Object.assign(env, extra);
  }
  return env;
}

function agentRoot(): string {
  return (
    process.env.PI_OUTLINE_AGENT_ROOT?.trim() ||
    path.join(os.homedir(), ".pi", "outline-agents")
  );
}

function localAgentPath(userId: string): string {
  if (!/^[0-9a-zA-Z_-]+$/.test(userId)) {
    throw new Error("Invalid agent profile identifier.");
  }
  return path.join(agentRoot(), userId);
}

function workspaceExtensionsPath(teamId: string): string {
  if (!/^[0-9a-zA-Z_-]+$/.test(teamId)) {
    throw new Error("Invalid workspace extension identifier.");
  }
  return path.join(agentRoot(), "workspaces", teamId);
}

function manifestPath(teamId: string): string {
  return path.join(workspaceExtensionsPath(teamId), "extensions.json");
}

function readManifest(teamId: string): StoredPiExtension[] {
  const workspaceDir = workspaceExtensionsPath(teamId);
  try {
    const parsed: unknown = JSON.parse(
      fs.readFileSync(manifestPath(teamId), "utf8")
    );
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((entry): entry is StoredPiExtension => {
      if (!isStoredExtension(entry)) {
        return false;
      }
      return (
        isPathInside(entry.path, workspaceDir) && fs.existsSync(entry.path)
      );
    });
  } catch {
    return [];
  }
}

async function withWorkspaceExtensionLock<T>(
  teamId: string,
  fn: () => Promise<T> | T
): Promise<T> {
  const previous = workspaceLocks.get(teamId) ?? Promise.resolve();
  let releaseLocal: () => void = () => undefined;
  const next = new Promise<void>((resolve) => {
    releaseLocal = resolve;
  });
  const tail = previous.then(() => next);
  workspaceLocks.set(teamId, tail);

  await previous;
  try {
    return await MutexLock.using(
      `agents:extensions:${teamId}`,
      Minute.ms,
      async () => fn()
    );
  } finally {
    releaseLocal();
    if (workspaceLocks.get(teamId) === tail) {
      workspaceLocks.delete(teamId);
    }
  }
}

function writeManifest(teamId: string, entries: StoredPiExtension[]): void {
  const workspaceDir = getWorkspaceExtensionsDir(teamId);
  const destPath = manifestPath(teamId);
  const tempPath = path.join(
    workspaceDir,
    `extensions.${process.pid}.${randomUUID()}.tmp`
  );
  try {
    fs.writeFileSync(tempPath, JSON.stringify(entries, null, 2) + "\n", {
      encoding: "utf8",
      mode: 0o600,
    });
    fs.renameSync(tempPath, destPath);
  } catch (err) {
    fs.rmSync(tempPath, { force: true });
    throw err;
  }
}

function isStoredExtension(value: unknown): value is StoredPiExtension {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  return (
    "id" in value &&
    typeof value.id === "string" &&
    "kind" in value &&
    (value.kind === "file" || value.kind === "npm" || value.kind === "git") &&
    "name" in value &&
    typeof value.name === "string" &&
    "source" in value &&
    typeof value.source === "string" &&
    "path" in value &&
    typeof value.path === "string"
  );
}

function isPathInside(targetPath: string, parentDir: string): boolean {
  const resolvedParent = path.resolve(parentDir);
  const resolvedTarget = path.resolve(targetPath);
  const relative = path.relative(resolvedParent, resolvedTarget);
  return (
    relative.length > 0 &&
    !relative.startsWith("..") &&
    !path.isAbsolute(relative)
  );
}

function validateExtensionFilename(originalName: string): string {
  const trimmed = originalName.trim();
  if (
    !trimmed ||
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("..") ||
    trimmed.includes("\0") ||
    !extensionFilePattern.test(trimmed)
  ) {
    throw ValidationError(
      "Upload a .ts, .js, .mjs, or .cjs extension file with a simple filename."
    );
  }
  return trimmed;
}

function parseRemotePackageSource(rawSource: string): {
  kind: Exclude<PiExtensionKind, "file">;
  source: string;
  name: string;
} {
  const trimmed = rawSource.trim();
  if (
    !trimmed ||
    trimmed.length > 512 ||
    /[\s\0\r\n]/.test(trimmed) ||
    trimmed.startsWith("-") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("~") ||
    trimmed.startsWith("./") ||
    trimmed.startsWith("../") ||
    trimmed.startsWith("file:")
  ) {
    throw ValidationError("Enter an npm package name or a git repository URL.");
  }

  if (trimmed.startsWith("npm:")) {
    const spec = trimmed.slice("npm:".length);
    if (!npmSpecPattern.test(spec)) {
      throw ValidationError("Invalid npm package specifier.");
    }
    return {
      kind: "npm",
      source: `npm:${spec}`,
      name: extractNpmName(spec),
    };
  }

  if (trimmed.startsWith("git:")) {
    if (!gitShorthandPattern.test(trimmed) || trimmed.includes("..")) {
      throw ValidationError("Invalid git repository specifier.");
    }
    return {
      kind: "git",
      source: trimmed,
      name: extractGitName(trimmed),
    };
  }

  if (gitScpPattern.test(trimmed) && !trimmed.includes("..")) {
    return {
      kind: "git",
      source: trimmed,
      name: extractGitName(trimmed),
    };
  }

  if (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("ssh://")
  ) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      throw ValidationError("Invalid git repository URL.");
    }
    if (
      url.password ||
      ((url.protocol === "http:" || url.protocol === "https:") && url.username)
    ) {
      throw ValidationError("Repository URLs must not include credentials.");
    }
    if (
      !url.hostname ||
      isLoopbackUri(url.href) ||
      url.pathname === "/" ||
      url.pathname.includes("..")
    ) {
      throw ValidationError("Invalid git repository URL.");
    }
    return {
      kind: "git",
      source: trimmed,
      name: extractGitName(url.pathname),
    };
  }

  if (!trimmed.includes(":") && npmSpecPattern.test(trimmed)) {
    return {
      kind: "npm",
      source: `npm:${trimmed}`,
      name: extractNpmName(trimmed),
    };
  }

  throw ValidationError(
    "Enter an npm package name (for example, npm:pi-antigravity-acp-provider) or a git repository URL."
  );
}

function extractNpmName(spec: string): string {
  if (spec.startsWith("@")) {
    const versionIdx = spec.indexOf("@", 1);
    return versionIdx > 0 ? spec.slice(0, versionIdx) : spec;
  }
  const versionIdx = spec.indexOf("@");
  return versionIdx > 0 ? spec.slice(0, versionIdx) : spec;
}

function extractGitName(source: string): string {
  const withoutRef = source.replace(/@[^/@:]+$/, "");
  const clean = withoutRef.replace(/\.git$/, "").replace(/\/+$/, "");
  const segments = clean.split(/[/:]/).filter(Boolean);
  return segments[segments.length - 1] || source;
}

function readPackageName(packageDir: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(
      fs.readFileSync(path.join(packageDir, "package.json"), "utf8")
    );
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "name" in parsed &&
      typeof parsed.name === "string" &&
      parsed.name.trim()
    ) {
      return parsed.name.trim();
    }
  } catch {
    // Package may not contain package.json.
  }
  return undefined;
}

function isAntigravityPackage(entryPath: string): boolean {
  if (path.basename(entryPath) === "pi-antigravity-acp-provider") {
    return true;
  }
  return readPackageName(entryPath) === "pi-antigravity-acp-provider";
}

function terminateProcessGroup(child: childProcess.ChildProcess): void {
  if (process.platform !== "win32" && child.pid) {
    try {
      process.kill(-child.pid, "SIGKILL");
      return;
    } catch {
      // Fall back to killing the direct child if the process group already exited.
    }
  }
  child.kill("SIGKILL");
}

function runPackageWorker(
  request: PackageWorkerRequest
): Promise<{ installedPath?: string }> {
  const child = childProcess.fork(
    path.join(__dirname, "packageWorker.js"),
    [],
    {
      cwd: request.agentDir,
      env: buildLocalWorkerEnv(request.agentDir),

      // SWC emits require() but Pi only publishes the import export condition.
      execArgv: ["--conditions=import"],
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      detached: process.platform !== "win32",
    }
  );

  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      terminateProcessGroup(child);
      finish(() =>
        reject(ValidationError("Could not install the Pi extension package."))
      );
    }, 180_000);
    timer.unref?.();

    const finish = (fn: () => void) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      child.removeAllListeners("message");
      fn();
    };
    child.on("message", (message: PackageWorkerResponse) => {
      if (message.ok) {
        finish(() => resolve({ installedPath: message.installedPath }));
        return;
      }
      finish(() =>
        reject(
          ValidationError(
            message.error || "Could not install the Pi extension package."
          )
        )
      );
    });
    child.once("error", () => {
      finish(() =>
        reject(ValidationError("Could not run Pi extension installer."))
      );
    });
    child.once("exit", (code) => {
      if (code !== 0) {
        finish(() =>
          reject(ValidationError("Could not install the Pi extension package."))
        );
      }
    });
    child.send(request);
  });
}
