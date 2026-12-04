import { RadioCommandAction } from "../src/actions/radio-command";
import { EncoderOverrideAction } from "../src/actions/encoder-override";
import { transport } from "../src/runtime";
import type { KeyDownEvent, WillAppearEvent } from "@elgato/streamdeck";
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
    getSnapshot: jest.fn(() => ({ radioConnected: true, txPowerWatts: 25, maxTxPowerWatts: 100 })),
    isApplicationConnected: jest.fn(() => true),
    getEncoderFunctions: jest.fn(() => [{ id: "tx.power", name: "Transmit power", available: true, parameter: "txPowerWatts" }])
  },
  transport: { request: jest.fn(), recordError: jest.fn() }
}));

describe("action settings and commands", () => {
  const request = jest.mocked(transport.request);
  beforeEach(() => { request.mockReset(); request.mockResolvedValue({ type: "command.result", success: true }); });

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
    expect(key.showOk).toHaveBeenCalled();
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

  test.each(["tx.power", "main.volume", "sub.volume", "main.rfGain", "sub.rfGain", "main.squelch", "sub.squelch", "nb.level", "dnr.level", "dLevel"])("sends selected encoder function %s", async (id) => {
    const key = makeKey({});
    await new EncoderOverrideAction().onKeyDown({ action: key, payload: { settings: { function: id } } } as unknown as KeyDownEvent<EncoderSettings>);
    expect(request).toHaveBeenCalledWith("command", { command: "encoder.override.set", value: id }, 12000);
  });

  test("encoder rejects missing selection", async () => {
    const key = makeKey({});
    await new EncoderOverrideAction().onKeyDown({ action: key, payload: { settings: {} } } as unknown as KeyDownEvent<EncoderSettings>);
    expect(request).not.toHaveBeenCalled();
    expect(key.showAlert).toHaveBeenCalled();
  });
});

function makeKey(settings: object) {
  return {
    id: "action-1",
    isKey: () => true,
    getSettings: jest.fn(async () => settings),
    setImage: jest.fn(async (_image: string) => {}),
    showOk: jest.fn(async () => {}),
    showAlert: jest.fn(async () => {})
  };
}
