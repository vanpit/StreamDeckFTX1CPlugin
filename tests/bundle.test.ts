import { ChildProcess, spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket, { WebSocketServer } from "ws";

type WireMessage = { event?: string; type?: string; command?: string; value?: unknown; requestId?: string; id?: string; context?: string; payload?: { image?: string } };

test("built plugin registers actions and dispatches persisted settings through the SDK", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ftx-plugin-test-"));
  const pluginDir = join(process.cwd(), "pl.sq8msx.ftx1control.sdPlugin");
  copyFileSync(join(pluginDir, "manifest.json"), join(dir, "manifest.json"));
  copyFileSync(join(pluginDir, "bin", "plugin.js"), join(dir, "plugin.cjs"));
  const radio = new WebSocketServer({ port: 0 });
  const deck = new WebSocketServer({ port: 0 });
  let child: ChildProcess | undefined;
  const deckMessages: WireMessage[] = [];
  const radioMessages: WireMessage[] = [];
  try {
    await Promise.all([listening(radio), listening(deck)]);
    const radioPort = portOf(radio);
    const deckPort = portOf(deck);
    let deckSocket: WebSocket | undefined;
    radio.on("connection", (socket) => socket.on("message", (raw) => {
      const m: WireMessage = JSON.parse(raw.toString());
      radioMessages.push(m);
      const send = (payload: object) => socket.send(JSON.stringify({ protocolVersion: "1.0", ...payload }));
      if (m.type === "hello") {
        send({ type: "hello.ack", sessionId: "simulated" });
        send({ type: "state", data: {
          radioConnected: true, txPowerWatts: 10, maxTxPowerWatts: 100, split: false,
          pinnedFrequencyValue: "SP8KAF", pinnedFrequencySelected: true, pinnedFrequencyCount: 1
        } });
      } else if (m.type === "get.encoderFunctions") {
        send({ type: "response", requestId: m.requestId, success: true, data: { functions: [
          { id: "main.volume", name: "Main volume", available: true },
          { id: "pinnedFrequency.select", name: "Pinned Frequency Selection", shortName: "PINS", available: true, parameter: "pinnedFrequencyValue" }
        ] } });
      } else if (m.command === "tx.power.set") {
        send({ type: "response", requestId: m.requestId, success: true, data: { status: "accepted" } });
        send({ type: "state.changed", data: { txPowerWatts: m.value } });
        send({ type: "command.result", requestId: m.requestId, success: true, data: { txPowerWatts: m.value } });
      } else if (m.command === "vfo.swap") {
        send({ type: "response", requestId: m.requestId, success: true, data: { status: "accepted" } });
        send({ type: "command.result", requestId: m.requestId, success: true, data: { mainSubSwapped: true } });
      } else if (m.command === "encoder.override.set") {
        send({ type: "response", requestId: m.requestId, success: true, data: { status: "active", function: m.value } });
        send({ type: "state.changed", data: { encoder: { overrideActive: true, overrideFunction: m.value } } });
      } else if (m.command === "split.toggle" || m.command === "split.set") {
        const split = m.command === "split.toggle" ? true : m.value;
        send({ type: "response", requestId: m.requestId, success: true, data: { status: "accepted" } });
        send({ type: "state.changed", data: { split } });
        send({ type: "command.result", requestId: m.requestId, success: true, data: { split } });
      }
    }));
    deck.on("connection", (socket) => {
      deckSocket = socket;
      socket.on("message", (raw) => {
        const m: WireMessage = JSON.parse(raw.toString());
        deckMessages.push(m);
        if (m.event === "getGlobalSettings") socket.send(JSON.stringify({ event: "didReceiveGlobalSettings", id: m.id, payload: { settings: { serverUrl: `ws://127.0.0.1:${radioPort}/radio` } } }));
      });
    });
    const info = {
      application: { font: "Arial", language: "en", platform: "windows", platformVersion: "10", version: "7.6.1" },
      devices: [{ id: "device", name: "Test", size: { columns: 3, rows: 2 }, type: 1 }],
      plugin: { uuid: "pl.sq8msx.ftx1control", version: "1.0.0.0" }
    };
    child = spawn(process.execPath, [join(dir, "plugin.cjs"), "-port", String(deckPort), "-pluginUUID", "plugin", "-registerEvent", "registerPlugin", "-info", JSON.stringify(info)], { cwd: dir, stdio: "ignore" });
    await waitFor(() => radioMessages.some((m) => m.type === "get.encoderFunctions") && !!deckSocket);
    const settings = { function: "tx.power.set", value: 40, displayName: "Custom" };
    const base = { action: "pl.sq8msx.ftx1control.radio-command", context: "key-1", device: "device" };
    deckSocket!.send(JSON.stringify({ ...base, event: "willAppear", payload: { controller: "Keypad", coordinates: { column: 0, row: 0 }, settings } }));
    await waitFor(() => deckMessages.some((m) => m.event === "setImage"));
    const image = deckMessages.find((m) => m.event === "setImage")?.payload?.image;
    if (!image) throw new Error("Missing rendered image");
    const svg = Buffer.from(image.split(",")[1], "base64").toString();
    expect(svg).toContain(">40</text>");
    expect(svg).toContain("Custom");
    deckSocket!.send(JSON.stringify({ ...base, event: "keyDown", payload: { coordinates: { column: 0, row: 0 }, settings } }));
    await waitFor(() => radioMessages.some((m) => m.command === "tx.power.set"));
    expect(radioMessages.find((m) => m.type === "command")).toMatchObject({ command: "tx.power.set", value: 40 });
    expect(deckMessages.some((m) => m.event === "showAlert")).toBe(false);

    deckSocket!.send(JSON.stringify({ ...base, event: "keyDown", payload: { coordinates: { column: 0, row: 0 }, settings: { function: "vfo.swap" } } }));
    await waitFor(() => radioMessages.some((m) => m.command === "vfo.swap"));
    deckSocket!.send(JSON.stringify({ ...base, event: "keyDown", payload: { coordinates: { column: 0, row: 0 }, settings: { function: "split", splitMode: "off" } } }));
    await waitFor(() => radioMessages.some((m) => m.command === "split.set"));
    expect(radioMessages.find((m) => m.command === "vfo.swap")).not.toHaveProperty("value");
    expect(radioMessages.find((m) => m.command === "split.set")).toMatchObject({ value: false });
    expect(deckMessages.filter((m) => m.event === "showOk")).toHaveLength(0);

    const encoderContext = "key-encoder-1";
    const encoderBase = { action: "pl.sq8msx.ftx1control.encoder-override", context: encoderContext, device: "device" };
    const pinsSettings = { function: "pinnedFrequency.select" };
    deckSocket!.send(JSON.stringify({ ...encoderBase, event: "willAppear", payload: { controller: "Keypad", coordinates: { column: 1, row: 0 }, settings: pinsSettings } }));
    await waitFor(() => deckMessages.some((m) => m.event === "setImage" && m.context === encoderContext));
    const imageForEncoder = () => deckMessages.filter((m) => m.event === "setImage" && m.context === encoderContext).at(-1)?.payload?.image;
    const pinsImage = () => {
      const image = imageForEncoder();
      if (!image) throw new Error("Missing PINS image");
      return Buffer.from(image.split(",")[1], "base64").toString();
    };
    expect(pinsImage()).toContain(">SP8KAF</text>");
    expect(pinsImage()).toContain(">PINS</text>");
    const previousImageCount = deckMessages.filter((m) => m.event === "setImage" && m.context === encoderContext).length;
    const radioSocket = [...radio.clients][0];
    radioSocket.send(JSON.stringify({ type: "state.changed", protocolVersion: "1.0", data: { pinnedFrequencyValue: "EA8/SP8KAF/P" } }));
    await waitFor(() => deckMessages.filter((m) => m.event === "setImage" && m.context === encoderContext).length > previousImageCount);
    expect(pinsImage()).toContain(">EA8/SP8KAF/P</text>");
    deckSocket!.send(JSON.stringify({ ...encoderBase, event: "keyDown", payload: { coordinates: { column: 1, row: 0 }, settings: pinsSettings } }));
    await waitFor(() => radioMessages.some((m) => m.command === "encoder.override.set"));
    expect(radioMessages.find((m) => m.command === "encoder.override.set")).toMatchObject({ value: "pinnedFrequency.select" });
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = new Promise<void>((resolve) => child!.once("exit", () => resolve()));
      child.kill();
      await exited;
    }
    for (const socket of [...radio.clients, ...deck.clients]) socket.terminate();
    await Promise.all([close(radio), close(deck)]);
    rmSync(dir, { recursive: true, force: true });
  }
}, 15000);

function listening(server: WebSocketServer): Promise<void> {
  return new Promise((resolve) => server.once("listening", resolve));
}
function close(server: WebSocketServer): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}
function portOf(server: WebSocketServer): number {
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test server address");
  return address.port;
}
async function waitFor(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Timed out waiting for bundled plugin");
}
