// @vitest-isolate true
import childProcess, { ChildProcess } from "node:child_process";
import type { AgentInput } from "../shared/types";
import { ProviderLimitError } from "./errors";
import { runAgent } from "./runner";

afterEach(() => vi.restoreAllMocks());

const input: AgentInput = {
  provider: "anthropic",
  model: "claude-sonnet-4-6",
  apiKey: "secret",
  document: "Hello",
  history: [],
  prompt: "Summarize",
  editable: false,
};

function stubWorker() {
  const child = new ChildProcess();
  const send = vi.fn(() => true);
  child.send = send;
  Object.defineProperty(child, "connected", { value: true });
  const kill = vi.spyOn(child, "kill").mockReturnValue(true);
  const fork = vi.spyOn(childProcess, "fork").mockReturnValue(child);
  return { child, send, kill, fork };
}

it("runs a cancellable, time-limited worker without inheriting secrets or Node flags", async () => {
  const { child, send, fork } = stubWorker();
  const controller = new AbortController();
  const onEvent = vi.fn();
  const pending = runAgent(input, controller.signal, onEvent);
  const [, , options] = fork.mock.calls[0];
  expect(options).toMatchObject({
    signal: controller.signal,
    killSignal: "SIGKILL",
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  expect(options?.timeout).toBeGreaterThan(0);
  expect(options?.execArgv).toEqual(["--conditions=import"]);
  expect(Object.keys(options?.env ?? {})).toEqual([
    "HOME",
    "PI_CODING_AGENT_DIR",
  ]);
  expect(send).toHaveBeenCalledWith({ type: "start", input });
  child.emit("message", { type: "event", event: { type: "agent_start" } });
  expect(onEvent).toHaveBeenCalledWith({ type: "agent_start" });
  controller.abort();
  child.emit("error", new Error("secret"));
  await expect(pending).rejects.toThrow("Agent failed");
  child.emit("message", { type: "event", event: { type: "agent_end" } });
  expect(onEvent).toHaveBeenCalledOnce();
});

it("relays Outline tool calls to the host and their failures as error results", async () => {
  const { child, send } = stubWorker();
  const result = { text: '{"id":"1"}', isError: false };
  const onTool = vi
    .fn()
    .mockResolvedValueOnce(result)
    .mockRejectedValueOnce(new Error("Not allowed."));
  const pending = runAgent(
    input,
    new AbortController().signal,
    vi.fn(),
    undefined,
    onTool
  );
  const args = { title: "Intro" };
  child.emit("message", {
    type: "tool",
    callId: "1",
    name: "create_document",
    args,
  });
  child.emit("message", {
    type: "tool",
    callId: "2",
    name: "delete_document",
    args: {},
  });
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(3));
  expect(onTool).toHaveBeenCalledWith("create_document", args);
  expect(send).toHaveBeenCalledWith({
    type: "tool_result",
    callId: "1",
    result,
  });
  expect(send).toHaveBeenCalledWith({
    type: "tool_result",
    callId: "2",
    result: { text: "Not allowed.", isError: true },
  });
  child.emit("error", new Error("done"));
  await expect(pending).rejects.toThrow("Agent failed");
});

it("terminates the worker if the stream consumer fails", async () => {
  const { child, kill } = stubWorker();
  const pending = runAgent(input, new AbortController().signal, () => {
    throw new Error("Stream closed");
  });
  child.emit("message", { type: "event", event: { type: "agent_start" } });
  await expect(pending).rejects.toThrow("Agent failed");
  expect(kill).toHaveBeenCalledWith("SIGKILL");
});

it("passes an allowlisted local environment without server secrets when extensions are enabled", async () => {
  const previousSecret = process.env.SECRET_KEY;
  process.env.SECRET_KEY = "do-not-leak-secret";
  try {
    const { child, fork } = stubWorker();
    const localInput: AgentInput = {
      ...input,
      agentDir: "/tmp/outline-agent-test",
      extensions: ["builtin:mcp", "builtin:codemode", "builtin:tool-search"],
    };
    const pending = runAgent(localInput, new AbortController().signal, vi.fn());
    const [, , options] = fork.mock.calls[0];
    expect(options?.cwd).toBe("/tmp/outline-agent-test");
    expect(options?.env?.PI_CODING_AGENT_DIR).toBe("/tmp/outline-agent-test");
    expect(options?.env?.SECRET_KEY).toBeUndefined();
    child.emit("error", new Error("done"));
    await expect(pending).rejects.toThrow("Agent failed");
  } finally {
    if (previousSecret === undefined) {
      delete process.env.SECRET_KEY;
    } else {
      process.env.SECRET_KEY = previousSecret;
    }
  }
});

it("reports a provider usage limit of the worker", async () => {
  const { child } = stubWorker();
  const pending = runAgent(input, new AbortController().signal, vi.fn());
  child.emit("message", { type: "limit", retryInMinutes: 42 });
  await expect(pending).rejects.toBeInstanceOf(ProviderLimitError);
  await expect(pending).rejects.toThrow("Try again in about 42 minutes");
});
