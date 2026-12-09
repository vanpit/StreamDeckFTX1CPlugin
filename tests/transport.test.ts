import { WebSocketServer } from "ws";
import { FtxTransport } from "../src/transport";
import { SharedRadioState } from "../src/state";

jest.mock("@elgato/streamdeck", () => ({
  __esModule: true,
  default: { logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }
}));

const ids = ["tx.power", "main.volume", "sub.volume", "main.rfGain", "sub.rfGain", "main.squelch", "sub.squelch", "nb.level", "dnr.level", "dLevel", "pinnedFrequency.select"];
const functions = ids.map((id) => id === "main.rfGain"
  ? { id, name: id, category: "test", available: true, parameter: "mainRfGainLevel",
    presentation: { rawMinimum: 0, rawMaximum: 255, format: "percent", unit: "%", direction: "ascending" } }
  : id === "pinnedFrequency.select"
    ? { id, name: "Pinned Frequency Selection", shortName: "PINS", category: "Encoder Override", available: true, parameter: "pinnedFrequencyValue" }
  : { id, name: id, category: "test", available: true, parameter: null });

describe("FTX1Control transport against protocol simulator", () => {
  let server: WebSocketServer;
  let transport: FtxTransport;
  let state: SharedRadioState;
  let messages: Record<string, unknown>[];
  let mode: "success" | "reject" | "terminal-failure" | "silent" | "invalid-split-result" | "invalid-swap-result" |
    "encoder-cleared" | "encoder-invalid";
  let splitState: boolean;

  beforeEach(async () => {
    messages = [];
    mode = "success";
    splitState = false;
    state = new SharedRadioState();
    transport = new FtxTransport(state);
    server = new WebSocketServer({ port: 0 });
    await new Promise<void>((resolve) => server.once("listening", resolve));
    server.on("connection", (socket) => {
      socket.on("message", (raw) => {
        const message = JSON.parse(raw.toString()) as Record<string, unknown>;
        messages.push(message);
        const reply = (payload: Record<string, unknown>) => socket.send(JSON.stringify({ protocolVersion: "1.0", ...payload }));
        if (message.type === "hello") {
          reply({ type: "hello.ack", sessionId: "test" });
          reply({ type: "state", data: { radioConnected: true, txPowerWatts: 25, maxTxPowerWatts: 100 } });
        } else if (message.type === "get.encoderFunctions") {
          reply({ type: "response", requestId: message.requestId, success: true, data: { functions } });
        } else if (message.type === "get.state") {
          reply({ type: "response", requestId: message.requestId, success: true,
            data: { radioConnected: true, txPowerWatts: 25, maxTxPowerWatts: 100, noiseBlankerLevel: 0 } });
        } else if (message.type === "command") {
          if (mode === "silent") {
            return;
          } else if (mode === "reject") {
            reply({ type: "response", requestId: message.requestId, success: false, error: { code: "radio_disconnected", message: "Radio is disconnected" } });
          } else if (message.command === "tx.power.set") {
            reply({ type: "response", requestId: message.requestId, success: true, data: { status: "accepted" } });
            reply({ type: "command.result", requestId: message.requestId, success: mode !== "terminal-failure",
              ...(mode === "terminal-failure" ? { error: { code: "power_not_applied", message: "Not confirmed" } } : { data: { txPowerWatts: message.value } }) });
          } else if (message.command === "split.set" || message.command === "split.toggle") {
            reply({ type: "response", requestId: message.requestId, success: true, data: { status: "accepted" } });
            splitState = message.command === "split.toggle" ? !splitState : message.value as boolean;
            reply({ type: "state.changed", data: { split: splitState } });
            reply({ type: "command.result", requestId: message.requestId, success: true, data: { split: mode === "invalid-split-result" ? !splitState : splitState } });
          } else if (message.command === "vfo.swap") {
            reply({ type: "response", requestId: message.requestId, success: true, data: { status: "accepted" } });
            reply({ type: "command.result", requestId: message.requestId, success: true, data: { mainSubSwapped: mode !== "invalid-swap-result" } });
          } else if (mode === "encoder-cleared") {
            reply({ type: "response", requestId: message.requestId, success: true, data: { status: "cleared" } });
          } else if (mode === "encoder-invalid") {
            reply({ type: "response", requestId: message.requestId, success: true, data: { status: "unknown" } });
          } else {
            reply({ type: "response", requestId: message.requestId, success: true, data: { status: "active", function: message.value } });
          }
        }
      });
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test server address");
    transport.connect(`ws://127.0.0.1:${address.port}/radio`);
    await waitFor(() => state.isSynchronized() && state.getEncoderFunctions().length === ids.length);
  });

  afterEach(async () => {
    transport.stop();
    for (const client of server.clients) client.terminate();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  test("handshake and actual nested discovery response update state", () => {
    expect(messages[0]).toMatchObject({ type: "hello", protocolVersion: "1.0" });
    expect(state.getSnapshot()?.txPowerWatts).toBe(25);
    expect(state.getEncoderFunctions()).toEqual(functions);
  });

  test("refreshes discovery when a parameter becomes known or unknown, not for each numeric change", async () => {
    const client = [...server.clients][0];
    const count = () => messages.filter((m) => m.type === "get.encoderFunctions").length;
    const initial = count();
    const change = (mainRfGainLevel: number | null) => client.send(JSON.stringify({
      type: "state.changed", protocolVersion: "1.0", data: { mainRfGainLevel }
    }));
    change(0);
    await waitFor(() => count() === initial + 1);
    change(255);
    await waitFor(() => state.getSnapshot()?.mainRfGainLevel === 255);
    expect(count()).toBe(initial + 1);
    change(null);
    await waitFor(() => count() === initial + 2);
  });

  test("refreshes text capability discovery only when the text value becomes known or unknown", async () => {
    const client = [...server.clients][0];
    const count = () => messages.filter((m) => m.type === "get.encoderFunctions").length;
    const initial = count();
    const change = (pinnedFrequencyValue: string | null) => client.send(JSON.stringify({
      type: "state.changed", protocolVersion: "1.0", data: { pinnedFrequencyValue }
    }));
    change("SP8KAF");
    await waitFor(() => count() === initial + 1);
    change("EA8/SP8KAF/P");
    await waitFor(() => state.getSnapshot()?.pinnedFrequencyValue === "EA8/SP8KAF/P");
    expect(count()).toBe(initial + 1);
    change(null);
    await waitFor(() => count() === initial + 2);
  });

  test("merges observed encoder values and resynchronizes after a connection loss", async () => {
    const client = [...server.clients][0];
    client.send(JSON.stringify({ type: "state.changed", protocolVersion: "1.0", data: {
      noiseBlankerLevel: 4, noiseBlankerEnabled: true, digitalNoiseReductionLevel: 7, dLevel: -2.5
    } }));
    await waitFor(() => state.getSnapshot()?.noiseBlankerLevel === 4);
    expect(state.getSnapshot()).toMatchObject({ noiseBlankerEnabled: true, digitalNoiseReductionLevel: 7, dLevel: -2.5 });
    await transport.request("get.state");
    expect(state.getSnapshot()?.noiseBlankerLevel).toBe(0);
    expect(state.getSnapshot()?.digitalNoiseReductionLevel).toBeUndefined();
    client.terminate();
    await waitFor(() => !state.isSynchronized());
    expect(state.getSnapshot()).toBeNull();
    await waitFor(() => state.isSynchronized(), 400);
    expect(state.getSnapshot()?.txPowerWatts).toBe(25);
    expect(state.getSnapshot()?.noiseBlankerLevel).toBeUndefined();
  });

  test.each([5, 10, 15, 20, 25, 30, 40, 50, 100])("sends integer %i W and waits for terminal result", async (value) => {
    const result = await transport.request("command", { command: "tx.power.set", value });
    expect(result).toMatchObject({ type: "command.result", success: true, data: { txPowerWatts: value } });
    expect(messages.at(-1)).toMatchObject({ type: "command", protocolVersion: "1.0", command: "tx.power.set", value });
    expect(typeof messages.at(-1)?.requestId).toBe("string");
    expect(state.getSnapshot()?.txPowerWatts).toBe(25);
  });

  test.each(ids)("sends encoder function %s unchanged", async (value) => {
    const result = await transport.request("command", { command: "encoder.override.set", value });
    expect(result).toMatchObject({ type: "response", success: true, data: { status: "active", function: value } });
    expect(messages.at(-1)).toMatchObject({ command: "encoder.override.set", value });
  });

  test("accepts a cleared encoder override response when the same function is pressed again", async () => {
    mode = "encoder-cleared";
    const result = await transport.request("command", { command: "encoder.override.set", value: "dnr.level" });
    expect(result).toMatchObject({ type: "response", success: true, data: { status: "cleared" } });
    expect(transport.getDiagnostics().lastError ?? "").not.toContain("invalid encoder override response");
  });

  test("rejects an encoder override response with an unknown status", async () => {
    mode = "encoder-invalid";
    await expect(transport.request("command", { command: "encoder.override.set", value: "dnr.level" })).rejects.toThrow("invalid encoder override response");
  });

  test("waits for confirmed SPLIT and MAIN/SUB command results", async () => {
    const toggled = await transport.request("command", { command: "split.toggle" });
    expect(toggled).toMatchObject({ type: "command.result", success: true, data: { split: true } });
    expect(messages.at(-1)).toMatchObject({ type: "command", command: "split.toggle" });

    const disabled = await transport.request("command", { command: "split.set", value: false });
    expect(disabled).toMatchObject({ type: "command.result", success: true, data: { split: false } });
    expect(messages.at(-1)).toMatchObject({ type: "command", command: "split.set", value: false });

    const swapped = await transport.request("command", { command: "vfo.swap" });
    expect(swapped).toMatchObject({ type: "command.result", success: true, data: { mainSubSwapped: true } });
    expect(messages.at(-1)).toMatchObject({ type: "command", command: "vfo.swap" });
  });

  test("does not resolve a SPLIT command with an unconfirmed state", async () => {
    mode = "invalid-split-result";
    await expect(transport.request("command", { command: "split.set", value: false })).rejects.toThrow("invalid or unconfirmed SPLIT result");
    expect(transport.getDiagnostics().lastError).toContain("invalid or unconfirmed SPLIT result");
  });

  test("does not resolve a MAIN/SUB swap without server confirmation", async () => {
    mode = "invalid-swap-result";
    await expect(transport.request("command", { command: "vfo.swap" })).rejects.toThrow("invalid or unconfirmed MAIN/SUB swap result");
    expect(transport.getDiagnostics().lastError).toContain("invalid or unconfirmed MAIN/SUB swap result");
  });

  test.each(["reject", "terminal-failure"] as const)("propagates %s errors with code", async (failure) => {
    mode = failure;
    await expect(transport.request("command", { command: "tx.power.set", value: 25 })).rejects.toThrow(
      failure === "reject" ? "radio_disconnected: Radio is disconnected" : "power_not_applied: Not confirmed"
    );
    expect(transport.getDiagnostics().lastError).toContain(failure === "reject" ? "radio_disconnected" : "power_not_applied");
  });

  test("times out without treating an unanswered command as successful", async () => {
    mode = "silent";
    await expect(transport.request("command", { command: "tx.power.set", value: 25 }, 30)).rejects.toThrow("timed out");
    expect(transport.getDiagnostics().lastError).toContain("timed out");
  });
});

async function waitFor(condition: () => boolean, attempts = 100): Promise<void> {
  for (let i = 0; i < attempts; i++) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Timed out waiting for simulator synchronization");
}
