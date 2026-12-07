import { RadioCommandAction } from "../src/actions/radio-command";
import { EncoderOverrideAction } from "../src/actions/encoder-override";
import { radioState, transport } from "../src/runtime";
import type { KeyDownEvent, WillAppearEvent, WillDisappearEvent } from "@elgato/streamdeck";
import type { RadioCommandSettings } from "../src/actions/radio-command";
import type { EncoderSettings } from "../src/actions/encoder-override";

jest.mock("@elgato/streamdeck", () => ({
  __esModule: true,
  default: { logger: { info: jest.fn(), warn: jest.fn() } },
  SingletonAction: class {},
  action: () => (target: unknown) => target
}));
jest.mock("../src/runtime", () => ({
  radioState: {
    subscribe: jest.fn(() => () => {}),
    getSnapshot: jest.fn(() => ({ radioConnected: true, txPowerWatts: 25, maxTxPowerWatts: 100, split: false })),
    isApplicationConnected: jest.fn(() => true),
    hasFreshEncoderFunctions: jest.fn(() => true),
    getEncoderFunctions: jest.fn(() => [{ id: "tx.power", name: "Transmit power", available: true, parameter: "txPowerWatts" }])
  },
  transport: { request: jest.fn(), recordError: jest.fn() }
}));

describe("action settings and commands", () => {
  const request = jest.mocked(transport.request);
  beforeEach(() => {
    request.mockReset();
    request.mockResolvedValue({ type: "command.result", success: true });
    jest.mocked(radioState.getSnapshot).mockReturnValue({ radioConnected: true, txPowerWatts: 25, maxTxPowerWatts: 100, split: false });
  });

  test.each([5, 10, 15, 20, 25, 30, 40, 50, 100])("renders and sends persisted %i W", async (value) => {
    const settings = { function: "tx.power.set", value, displayName: "My power" };
    const key = makeKey(settings);
    const action = new RadioCommandAction();
    action.onWillAppear({ action: key } as unknown as WillAppearEvent<RadioCommandSettings>);
    await new Promise((resolve) => setImmediate(resolve));
    const svg = Buffer.from(key.setImage.mock.calls[0][0].split(",")[1], "base64").toString();
    expect(svg).toContain(`>${value}</text>`);
    expect(svg).toContain("My power");
    await action.onKeyDown({ action: key, payload: { settings } } as unknown as KeyDownEvent<RadioCommandSettings>);
    expect(request).toHaveBeenCalledWith("command", { command: "tx.power.set", value }, 12000);
    expect(key.showOk).not.toHaveBeenCalled();
    expect(key.showAlert).not.toHaveBeenCalled();
  });

  test("normalizes legacy numeric strings but rejects invalid power without sending", async () => {
    const action = new RadioCommandAction();
    const key = makeKey({});
    await action.onKeyDown({ action: key, payload: { settings: { function: "tx.power.set", value: "25" } } } as unknown as KeyDownEvent<RadioCommandSettings>);
    expect(request).toHaveBeenCalledWith("command", { command: "tx.power.set", value: 25 }, 12000);
    request.mockClear();
    await action.onKeyDown({ action: key, payload: { settings: { function: "tx.power.set", value: "25.5" } } } as unknown as KeyDownEvent<RadioCommandSettings>);
    expect(request).not.toHaveBeenCalled();
    expect(key.showAlert).toHaveBeenCalled();
  });

  test.each([{}, { function: "", value: 25 }])("unconfigured radio action does not send a command: %j", async (settings) => {
    const key = makeKey(settings);
    const action = new RadioCommandAction();
    action.onWillAppear({ action: key } as unknown as WillAppearEvent<RadioCommandSettings>);
    await new Promise((resolve) => setImmediate(resolve));
    const svg = Buffer.from(key.setImage.mock.calls[0][0].split(",")[1], "base64").toString();
    expect([...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((match) => match[1])).toEqual(["Command", "-"]);
    await action.onKeyDown({ action: key, payload: { settings } } as unknown as KeyDownEvent<RadioCommandSettings>);
    expect(request).not.toHaveBeenCalled();
    expect(key.showAlert).toHaveBeenCalled();
  });

  test("legacy power setting without a function still sends its value", async () => {
    const key = makeKey({ value: 40 });
    await new RadioCommandAction().onKeyDown({ action: key, payload: { settings: { value: 40 } } } as unknown as KeyDownEvent<RadioCommandSettings>);
    expect(request).toHaveBeenCalledWith("command", { command: "tx.power.set", value: 40 }, 12000);
  });

  test("server failure causes alert, not success", async () => {
    request.mockRejectedValue(new Error("radio_disconnected: Radio disconnected"));
    const key = makeKey({});
    await new RadioCommandAction().onKeyDown({ action: key, payload: { settings: { function: "tx.power.set", value: 25 } } } as unknown as KeyDownEvent<RadioCommandSettings>);
    expect(key.showAlert).toHaveBeenCalled();
    expect(key.showOk).not.toHaveBeenCalled();
  });

  test.each(["tx.power", "main.volume", "sub.volume", "main.rfGain", "sub.rfGain", "main.squelch", "sub.squelch", "nb.level", "dnr.level", "agc.mode", "dLevel", "pinnedFrequency.select"])("sends selected encoder function %s", async (id) => {
    const key = makeKey({});
    await new EncoderOverrideAction().onKeyDown({ action: key, payload: { settings: { function: id } } } as unknown as KeyDownEvent<EncoderSettings>);
    expect(request).toHaveBeenCalledWith("command", { command: "encoder.override.set", value: id }, 12000);
    expect(key.showOk).not.toHaveBeenCalled();
    expect(key.showAlert).not.toHaveBeenCalled();
  });

  test("encoder rejects missing selection", async () => {
    const key = makeKey({});
    await new EncoderOverrideAction().onKeyDown({ action: key, payload: { settings: {} } } as unknown as KeyDownEvent<EncoderSettings>);
    expect(request).not.toHaveBeenCalled();
    expect(key.showAlert).toHaveBeenCalled();
  });

  test("encoder command failure still shows an alert", async () => {
    request.mockRejectedValue(new Error("radio_disconnected"));
    const key = makeKey({});
    await new EncoderOverrideAction().onKeyDown({ action: key, payload: { settings: { function: "dnr.level" } } } as unknown as KeyDownEvent<EncoderSettings>);
    expect(key.showAlert).toHaveBeenCalled();
    expect(key.showOk).not.toHaveBeenCalled();
  });

  test("Radio Command sends one MAIN/SUB swap request without a local state change", async () => {
    const key = makeKey({});
    await new RadioCommandAction().onKeyDown({
      action: key, payload: { settings: { function: "vfo.swap" } }
    } as unknown as KeyDownEvent<RadioCommandSettings>);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith("command", { command: "vfo.swap" }, 12000);
    expect(key.showOk).not.toHaveBeenCalled();
    expect(key.showAlert).not.toHaveBeenCalled();
  });

  test("Radio Command renders ANT TUNE in orange and sends one command", async () => {
    const settings = { function: "antenna.tune" };
    const key = makeKey(settings);
    const action = new RadioCommandAction();
    action.onWillAppear({ action: key } as unknown as WillAppearEvent<RadioCommandSettings>);
    await new Promise((resolve) => setImmediate(resolve));
    const svg = keyImage(key);
    expect(svg).toContain('stop-color="#98450f"');
    expect(svg).toContain('stop-color="#5d2a10"');
    expect([...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((match) => match[1])).toEqual(["ANT", "TUNE"]);
    expect(svg.match(/<text[^>]*fill="#ffe8ce"/g)).toHaveLength(2);

    await action.onKeyDown({ action: key, payload: { settings } } as unknown as KeyDownEvent<RadioCommandSettings>);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith("command", { command: "antenna.tune" }, 12000);
    expect(key.showAlert).not.toHaveBeenCalled();
    action.onWillDisappear({ action: key } as unknown as WillDisappearEvent<RadioCommandSettings>);
  });

  test.each([
    [{ function: "split" }, { command: "split.toggle" }],
    [{ function: "split", splitMode: "toggle" }, { command: "split.toggle" }],
    [{ function: "split", splitMode: "on" }, { command: "split.set", value: true }],
    [{ function: "split", splitMode: "off" }, { command: "split.set", value: false }]
  ])("Radio Command dispatches SPLIT setting %j through the server", async (settings, fields) => {
    const key = makeKey(settings);
    await new RadioCommandAction().onKeyDown({ action: key, payload: { settings } } as unknown as KeyDownEvent<RadioCommandSettings>);
    expect(request).toHaveBeenCalledWith("command", fields, 12000);
    expect(key.showOk).not.toHaveBeenCalled();
  });

  test.each([
    ["filter.notch.toggle", { command: "filter.notch.toggle" }],
    ["filter.contour.toggle", { command: "filter.contour.toggle" }],
    ["filter.dnf.toggle", { command: "filter.dnf.toggle" }],
    ["mic.eq.toggle", { command: "mic.eq.toggle" }],
    ["trx.side.toggle", { command: "trx.side.toggle" }]
  ])("Radio Command sends the %s request to the server", async (functionId, fields) => {
    const key = makeKey({});
    await new RadioCommandAction().onKeyDown({
      action: key, payload: { settings: { function: functionId } }
    } as unknown as KeyDownEvent<RadioCommandSettings>);
    expect(request).toHaveBeenCalledWith("command", fields, 12000);
    expect(key.showAlert).not.toHaveBeenCalled();
  });

  test.each([[true, "ON"], [false, "OFF"], [null, "-"]] as const)("renders MIC EQ state %s", async (enabled, text) => {
    const key = makeKey({ function: "mic.eq.toggle" });
    jest.mocked(radioState.getSnapshot).mockReturnValue({
      radioConnected: true, txPowerWatts: 25, maxTxPowerWatts: 100, microphoneEqualizerEnabled: enabled
    });
    const action = new RadioCommandAction();
    action.onWillAppear({ action: key } as unknown as WillAppearEvent<RadioCommandSettings>);
    await new Promise((resolve) => setImmediate(resolve));
    const svg = keyImage(key);
    expect(svg).toContain(">MIC EQ</text>");
    expect(svg).toContain(`>${text}</text>`);
    action.onWillDisappear({ action: key } as unknown as WillDisappearEvent<RadioCommandSettings>);
  });

  test.each(["MAIN", "SUB", null] as const)("renders TRX side %s from radio state", async (side) => {
    const key = makeKey({ function: "trx.side.toggle" });
    const action = new RadioCommandAction();
    jest.mocked(radioState.getSnapshot).mockReturnValue({
      radioConnected: true, txPowerWatts: 25, maxTxPowerWatts: 100, transmitSide: side
    });
    action.onWillAppear({ action: key } as unknown as WillAppearEvent<RadioCommandSettings>);
    await new Promise((resolve) => setImmediate(resolve));
    const svg = Buffer.from(key.setImage.mock.calls.at(-1)![0].split(",")[1], "base64").toString();
    expect([...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((match) => match[1]))
      .toEqual(["TRX", side ?? "-"]);
    action.onWillDisappear({ action: key } as unknown as WillDisappearEvent<RadioCommandSettings>);
  });

  test("refreshes TRX after a radio state notification and on disconnect", async () => {
    const key = makeKey({ function: "trx.side.toggle" });
    const action = new RadioCommandAction();
    const notify = jest.mocked(radioState.subscribe).mock.calls.at(-1)![0];
    action.onWillAppear({ action: key } as unknown as WillAppearEvent<RadioCommandSettings>);
    const snapshot = { radioConnected: true, txPowerWatts: 25, maxTxPowerWatts: 100, transmitSide: "SUB" as const };
    jest.mocked(radioState.getSnapshot).mockReturnValue(snapshot);
    notify(snapshot);
    await new Promise((resolve) => setImmediate(resolve));
    let svg = Buffer.from(key.setImage.mock.calls.at(-1)![0].split(",")[1], "base64").toString();
    expect(svg).toContain(">SUB</text>");
    jest.mocked(radioState.getSnapshot).mockReturnValue({ ...snapshot, radioConnected: false });
    notify({ ...snapshot, radioConnected: false });
    await new Promise((resolve) => setImmediate(resolve));
    svg = Buffer.from(key.setImage.mock.calls.at(-1)![0].split(",")[1], "base64").toString();
    expect(svg).toContain(">-</text>");
    expect(svg).not.toContain(">SUB</text>");
    action.onWillDisappear({ action: key } as unknown as WillDisappearEvent<RadioCommandSettings>);
  });

  test("Radio Command alerts on invalid SPLIT mode without sending a command", async () => {
    const key = makeKey({});
    await new RadioCommandAction().onKeyDown({
      action: key,
      payload: { settings: { function: "split", splitMode: "invalid" } }
    } as unknown as KeyDownEvent<RadioCommandSettings>);
    expect(request).not.toHaveBeenCalled();
    expect(key.showAlert).toHaveBeenCalled();
  });

  test("renders SPLIT images from confirmed server state", async () => {
    const key = makeKey({ function: "split" });
    const action = new RadioCommandAction();
    action.onWillAppear({ action: key } as unknown as WillAppearEvent<RadioCommandSettings>);
    await new Promise((resolve) => setImmediate(resolve));
    let svg = keyImage(key);
    expect(svg).toContain(">OFF</text>");
    expect(svg).toContain('stop-color="#216c9c"');
    await action.onKeyDown({ action: key, payload: { settings: { function: "split" } } } as unknown as KeyDownEvent<RadioCommandSettings>);
    expect(keyImage(key)).toBe(svg);

    jest.mocked(radioState.getSnapshot).mockReturnValue({ radioConnected: true, txPowerWatts: 25, maxTxPowerWatts: 100, split: true });
    const notify = jest.mocked(radioState.subscribe).mock.calls.at(-1)![0];
    notify(null);
    await new Promise((resolve) => setImmediate(resolve));
    svg = keyImage(key);
    expect(svg).toContain(">ON</text>");
    expect(svg).toContain('stop-color="#405B99"');
    jest.mocked(radioState.getSnapshot).mockReturnValue({ radioConnected: false, txPowerWatts: null, maxTxPowerWatts: null, split: true });
    notify(null);
    await new Promise((resolve) => setImmediate(resolve));
    expect(keyImage(key)).toContain('stop-color="#30353c"');
    action.onWillDisappear({ action: key } as unknown as WillDisappearEvent<RadioCommandSettings>);
  });

  test.each([
    ["filter.notch.toggle", "notchEnabled", "NOTCH"],
    ["filter.contour.toggle", "contourEnabled", "CNTR"],
    ["filter.dnf.toggle", "dnfEnabled", "DNF"]
  ])("renders %s from confirmed radio state", async (functionId, enabledField, label) => {
    const key = makeKey({ function: functionId });
    const action = new RadioCommandAction();
    jest.mocked(radioState.getSnapshot).mockReturnValue({
      radioConnected: true, txPowerWatts: 25, maxTxPowerWatts: 100, split: false,
      [enabledField]: false
    });
    action.onWillAppear({ action: key } as unknown as WillAppearEvent<RadioCommandSettings>);
    await new Promise((resolve) => setImmediate(resolve));
    let svg = Buffer.from(key.setImage.mock.calls.at(-1)![0].split(",")[1], "base64").toString();
    let lines = [...svg.matchAll(/<text x="72" y="([\d.]+)"[^>]*>([^<]*)<\/text>/g)];
    expect(lines.map((match) => match[2])).toEqual([label, "Toggle", "OFF"]);
    expect(lines.map((match) => Number(match[1]))).toEqual([34, 61, 111]);
    expect(svg).toContain('stop-color="#216c9c"');
    await action.onKeyDown({ action: key, payload: { settings: { function: functionId } } } as unknown as KeyDownEvent<RadioCommandSettings>);
    expect(keyImage(key)).toBe(svg);

    jest.mocked(radioState.getSnapshot).mockReturnValue({
      radioConnected: true, txPowerWatts: 25, maxTxPowerWatts: 100, split: false,
      [enabledField]: true
    });
    const notify = jest.mocked(radioState.subscribe).mock.calls.at(-1)![0];
    notify(null);
    await new Promise((resolve) => setImmediate(resolve));
    svg = Buffer.from(key.setImage.mock.calls.at(-1)![0].split(",")[1], "base64").toString();
    lines = [...svg.matchAll(/<text x="72" y="([\d.]+)"[^>]*>([^<]*)<\/text>/g)];
    expect(lines.map((match) => match[2])).toEqual([label, "Toggle", "ON"]);
    expect(svg).toContain('stop-color="#405B99"');
    jest.mocked(radioState.getSnapshot).mockReturnValue({
      radioConnected: true, txPowerWatts: 25, maxTxPowerWatts: 100,
      [enabledField]: null
    });
    notify(null);
    await new Promise((resolve) => setImmediate(resolve));
    svg = keyImage(key);
    expect(svg).toContain(">-</text>");
    expect(svg).toContain('stop-color="#30353c"');
    action.onWillDisappear({ action: key } as unknown as WillDisappearEvent<RadioCommandSettings>);
  });

  test("renders the swap icon when MAIN/SUB swap is selected", async () => {
    const key = makeKey({ function: "vfo.swap" });
    await new RadioCommandAction().onWillAppear({ action: key } as unknown as WillAppearEvent<RadioCommandSettings>);
    await new Promise((resolve) => setImmediate(resolve));
    expect(keyImage(key)).toContain("M66 52H79");
    expect(keyImage(key)).toContain('stop-color="#216c9c"');
  });
});

function keyImage(key: ReturnType<typeof makeKey>): string {
  return Buffer.from(key.setImage.mock.calls.at(-1)![0].split(",")[1], "base64").toString();
}

function makeKey(settings: object) {
  return {
    id: "action-1",
    isKey: () => true,
    getSettings: jest.fn(async () => settings),
    setImage: jest.fn(async (_image: string) => {}),
    setState: jest.fn(async (_state: number) => {}),
    showOk: jest.fn(async () => {}),
    showAlert: jest.fn(async () => {})
  };
}
