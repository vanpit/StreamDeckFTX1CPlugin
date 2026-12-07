import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

class Element {
  value = "";
  checked = false;
  hidden = false;
  textContent = "";
  innerHTML = "";
  options: Option[] = [];
  onchange?: () => void;
  onclick?: () => void;
  add(option: Option) { this.options.push(option); }
  replaceChildren(...options: Option[]) { this.options = options; }
}
class Option {
  constructor(public text: string, public value: string) {}
}

function inspector(kind: "radio" | "encoder", settings: object) {
  const ids = ["diagnostics", "function", "value", "displayName", "showValue", "splitMode", "powerSetting", "splitModeSetting",
    "displayNameSetting", "stale", "serverUrl", "saveServer", "refreshFunctions",
    "websocketStatus", "radioStatus", "protocolVersion", "lastCommand", "lastResponse", "lastError"];
  const elements = Object.fromEntries(ids.map((id) => [id, new Element()]));
  const htmlFile = kind === "radio" ? "radio-command.html" : "encoder-override.html";
  const html = readFileSync(join(process.cwd(), "pl.sq8msx.ftx1control.sdPlugin", "ui", htmlFile), "utf8");
  for (const match of html.matchAll(/<option value="(\d+)">(\d+) W<\/option>/g)) elements.value.add(new Option(`${match[2]} W`, match[1]));
  if (kind === "radio") {
    for (const match of html.matchAll(/<option value="([^"]*)">([^<]+)<\/option>/g)) {
      if (["", "tx.power.set", "vfo.swap", "trx.side.toggle", "split", "filter.notch.toggle", "filter.contour.toggle", "filter.dnf.toggle", "antenna.tune"].includes(match[1])) elements.function.add(new Option(match[2], match[1]));
      if (["toggle", "on", "off"].includes(match[1])) elements.splitMode.add(new Option(match[2], match[1]));
    }
  }
  const document = { body: { dataset: { action: kind } }, getElementById: (id: string) => elements[id], activeElement: null };
  const sent: Record<string, unknown>[] = [];
  class Socket {
    onopen?: () => void;
    onmessage?: (event: { data: string }) => void;
    constructor(_url: string) { socket = this; }
    send(json: string) { sent.push(JSON.parse(json)); }
  }
  let socket: Socket;
  const window: { connectElgatoStreamDeckSocket?: (...args: string[]) => void } = {};
  const script = readFileSync(join(process.cwd(), "pl.sq8msx.ftx1control.sdPlugin", "ui", "inspector.js"), "utf8");
  runInNewContext(script, { document, window, WebSocket: Socket, Option });
  window.connectElgatoStreamDeckSocket!("1234", "ui-id", "registerPropertyInspector", "{}", JSON.stringify({
    action: `pl.sq8msx.ftx1control.${kind}`, context: "instance-1", payload: { settings }
  }));
  socket!.onopen!();
  return { elements, sent, receive: (message: object) => socket!.onmessage!({ data: JSON.stringify(message) }) };
}

test.each([5, 10, 15, 20, 25, 30, 50, 100])("inspector saves selected %i W as a number for the action instance", (value) => {
  const ui = inspector("radio", { function: "tx.power.set", value: 25, displayName: "Custom" });
  ui.receive({ event: "didReceiveSettings", payload: { settings: { function: "tx.power.set", value: 25, displayName: "Custom" } } });
  ui.elements.value.value = String(value);
  ui.elements.value.onchange!();
  expect(ui.sent.at(-1)).toMatchObject({ event: "setSettings", context: "ui-id", payload: { function: "tx.power.set", value, displayName: "Custom" } });
  ui.receive({ event: "didReceiveSettings", payload: { settings: { function: "tx.power.set", value, displayName: "Custom" } } });
  ui.receive({ event: "sendToPropertyInspector", payload: { event: "config", radioConnected: true, serverUrl: "ws://127.0.0.1:18765/radio", diagnostics: { websocket: "connected", protocolVersion: "1.0" } } });
  expect(ui.elements.value.value).toBe(String(value));
  expect(ui.elements.displayName.value).toBe("Custom");
  expect(ui.elements.websocketStatus.textContent).toBe("connected");
});

test("power presets include 50 W instead of 40 W", () => {
  const ui = inspector("radio", {});
  expect(ui.elements.value.options.map((option) => option.value)).toEqual(["5", "10", "15", "20", "25", "30", "50", "100"]);
});

test("an existing 40 W setting remains selectable", () => {
  const ui = inspector("radio", { function: "tx.power.set", value: 40 });
  expect(ui.elements.value.value).toBe("40");
  expect(ui.elements.value.options.some((option) => option.value === "40")).toBe(true);
});

test("new radio action waits for a function selection", () => {
  const ui = inspector("radio", {});
  ui.receive({ event: "didReceiveSettings", payload: { settings: {} } });
  expect(ui.elements.function.value).toBe("");
  expect(ui.elements.function.options[0]).toEqual(new Option("Select a function", ""));
  expect(ui.sent.some(message => message.event === "setSettings")).toBe(false);
  expect(ui.elements.splitModeSetting.hidden).toBe(true);
  expect(ui.elements.powerSetting.hidden).toBe(true);
  expect(ui.elements.displayNameSetting.hidden).toBe(true);
  ui.elements.function.value = "tx.power.set";
  ui.elements.function.onchange!();
  expect(ui.elements.powerSetting.hidden).toBe(false);
  expect(ui.sent.at(-1)).toMatchObject({ event: "setSettings", payload: { function: "tx.power.set", value: 25 } });
});

test("legacy power setting without a function remains selected", () => {
  const ui = inspector("radio", { value: 40 });
  ui.receive({ event: "didReceiveSettings", payload: { settings: { value: 40 } } });
  expect(ui.elements.function.value).toBe("tx.power.set");
  expect(ui.elements.value.value).toBe("40");
  expect(ui.sent.some(message => message.event === "setSettings")).toBe(false);
});

test("encoder selection and name survive settings and asynchronous discovery in both orders", () => {
  const ui = inspector("encoder", { function: "sub.rfGain", displayName: "Receiver" });
  ui.receive({ event: "didReceiveSettings", payload: { settings: { function: "sub.rfGain", displayName: "Receiver" } } });
  ui.receive({ event: "sendToPropertyInspector", payload: { event: "config", encoderFunctions: [
    { id: "tx.power", name: "Power", available: true }, { id: "sub.rfGain", name: "Sub RF", available: true }
  ], diagnostics: {}, radioConnected: true } });
  expect(ui.elements.function.value).toBe("sub.rfGain");
  expect(ui.elements.displayName.value).toBe("Receiver");
  ui.elements.function.value = "tx.power";
  ui.elements.function.onchange!();
  expect(ui.sent.at(-1)).toMatchObject({ event: "setSettings", context: "ui-id", payload: { function: "tx.power", displayName: "Receiver" } });
});

test("encoder list displays the plugin's stable-ID label and preserves IDs", () => {
  const ui = inspector("encoder", { function: "nb.level" });
  ui.receive({ event: "sendToPropertyInspector", payload: { event: "config", encoderFunctions: [
    { id: "nb.level", name: "Noise blanker level", shortName: "NB", displayLabel: "NR", available: true },
    { id: "future", name: "Long name", shortName: "SHORT", displayLabel: "SHORT", available: false }
  ], diagnostics: {}, radioConnected: true } });
  expect(ui.elements.function.options.map(option => [option.text, option.value])).toEqual([
    ["Select a function", ""], ["NR", "nb.level"], ["SHORT (unavailable)", "future"]
  ]);
  expect(ui.elements.function.value).toBe("nb.level");
});

test("Radio Command exposes and persists Swap MAIN/SUB and SPLIT modes", () => {
  const ui = inspector("radio", { function: "split", splitMode: "toggle" });
  ui.receive({ event: "didReceiveSettings", payload: { settings: { function: "split", splitMode: "toggle" } } });
  expect(ui.elements.function.options.map(option => option.value)).toEqual([
    "", "tx.power.set", "vfo.swap", "trx.side.toggle", "split", "filter.notch.toggle", "filter.contour.toggle", "filter.dnf.toggle", "antenna.tune"
  ]);
  expect(ui.elements.function.options.find(option => option.value === "filter.contour.toggle")?.text).toBe("CNTR Toggle");
  expect(ui.elements.function.options.find(option => option.value === "filter.dnf.toggle")?.text).toBe("Auto DNF");
  expect(ui.elements.powerSetting.hidden).toBe(true);
  expect(ui.elements.splitModeSetting.hidden).toBe(false);

  ui.elements.splitMode.value = "on";
  ui.elements.splitMode.onchange!();
  expect(ui.sent.at(-1)).toMatchObject({ event: "setSettings", payload: { function: "split", splitMode: "on" } });

  ui.elements.function.value = "vfo.swap";
  ui.elements.function.onchange!();
  expect(ui.elements.splitModeSetting.hidden).toBe(true);
  expect(ui.elements.powerSetting.hidden).toBe(true);
  expect(ui.sent.at(-1)).toMatchObject({ event: "setSettings", payload: { function: "vfo.swap", splitMode: "on" } });

  ui.elements.function.value = "filter.dnf.toggle";
  ui.elements.function.onchange!();
  expect(ui.sent.at(-1)).toMatchObject({ event: "setSettings", payload: { function: "filter.dnf.toggle" } });
});

test("Radio Command exposes ANT TUNE without power or split settings", () => {
  const ui = inspector("radio", {});
  ui.receive({ event: "didReceiveSettings", payload: { settings: {} } });
  expect(ui.elements.function.options.find(option => option.value === "antenna.tune")?.text).toBe("ANT TUNE");

  ui.elements.function.value = "antenna.tune";
  ui.elements.function.onchange!();
  expect(ui.elements.powerSetting.hidden).toBe(true);
  expect(ui.elements.splitModeSetting.hidden).toBe(true);
  expect(ui.sent.at(-1)).toMatchObject({ event: "setSettings", payload: { function: "antenna.tune" } });
});

test("encoder inspector discovers and persists AGC mode", () => {
  const ui = inspector("encoder", {});
  ui.receive({ event: "sendToPropertyInspector", payload: { event: "config", encoderFunctions: [
    { id: "agc.mode", name: "AGC mode", displayLabel: "AGC", parameter: "agcMode", available: true }
  ], diagnostics: {}, radioConnected: true } });
  expect(ui.elements.function.options.map(option => [option.text, option.value])).toContainEqual(["AGC", "agc.mode"]);
  ui.elements.function.value = "agc.mode";
  ui.elements.function.onchange!();
  expect(ui.sent.at(-1)).toMatchObject({ event: "setSettings", payload: { function: "agc.mode" } });
});

test("Property Inspector CSS keeps hidden command settings hidden", () => {
  const css = readFileSync(join(process.cwd(), "pl.sq8msx.ftx1control.sdPlugin", "ui", "inspector.css"), "utf8");
  expect(css).toMatch(/\[hidden\]\s*\{\s*display:\s*none\s*!important;/);
});

test.each(["radio", "encoder"] as const)("inspector sends requests using its registered session, not the action context (%s)", (kind) => {
  const ui = inspector(kind, {});
  expect(ui.sent).toContainEqual({ event: "registerPropertyInspector", uuid: "ui-id" });
  expect(ui.sent).toContainEqual(expect.objectContaining({ event: "getSettings", context: "ui-id" }));
  expect(ui.sent).toContainEqual(expect.objectContaining({ event: "sendToPlugin", context: "ui-id", payload: { event: "get-config" } }));
  ui.elements.serverUrl.value = "ws://127.0.0.1:18765/radio";
  ui.elements.saveServer.onclick!();
  expect(ui.sent.at(-1)).toMatchObject({ event: "sendToPlugin", context: "ui-id", payload: { event: "set-server-url" } });
});
