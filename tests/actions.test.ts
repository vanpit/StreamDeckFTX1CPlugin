import { RadioCommandAction } from "../src/actions/radio-command";
import { EncoderOverrideAction } from "../src/actions/encoder-override";
import { radioState, transport } from "../src/runtime";
import type { DidReceiveSettingsEvent, KeyDownEvent, WillAppearEvent } from "@elgato/streamdeck";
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

  test("server failure causes alert, not success", async () => {
    request.mockRejectedValue(new Error("radio_disconnected: Radio disconnected"));
    const key = makeKey({});
    await new RadioCommandAction().onKeyDown({ action: key, payload: { settings: { function: "tx.power.set", value: 25 } } } as unknown as KeyDownEvent<RadioCommandSettings>);
    expect(key.showAlert).toHaveBeenCalled();
    expect(key.showOk).not.toHaveBeenCalled();
  });

  test.each(["tx.power", "main.volume", "sub.volume", "main.rfGain", "sub.rfGain", "main.squelch", "sub.squelch", "nb.level", "dnr.level", "dLevel", "pinnedFrequency.select"])("sends selected encoder function %s", async (id) => {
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
    expect(key.setImage).toHaveBeenCalledWith("imgs/split-off");

    jest.mocked(radioState.getSnapshot).mockReturnValue({ radioConnected: true, txPowerWatts: 25, maxTxPowerWatts: 100, split: true });
    action.onDidReceiveSettings({ action: key, payload: { settings: { function: "split" } } } as unknown as DidReceiveSettingsEvent<RadioCommandSettings>);
    await new Promise((resolve) => setImmediate(resolve));
    expect(key.setImage).toHaveBeenLastCalledWith("imgs/split-on");
  });

  test("renders the swap icon when MAIN/SUB swap is selected", async () => {
    const key = makeKey({ function: "vfo.swap" });
    await new RadioCommandAction().onWillAppear({ action: key } as unknown as WillAppearEvent<RadioCommandSettings>);
    await new Promise((resolve) => setImmediate(resolve));
    expect(key.setImage).toHaveBeenCalledWith("imgs/swap-main-sub");
  });
});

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
