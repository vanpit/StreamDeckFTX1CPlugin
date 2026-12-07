import { EncoderOverrideAction, EncoderSettings } from "../src/actions/encoder-override";
import { radioState, transport } from "../src/runtime";
import type { DidReceiveSettingsEvent, KeyDownEvent, WillAppearEvent, WillDisappearEvent } from "@elgato/streamdeck";

jest.mock("@elgato/streamdeck", () => ({
  __esModule: true,
  default: { logger: { info: jest.fn(), warn: jest.fn() } },
  SingletonAction: class {},
  action: () => (target: unknown) => target
}));
jest.mock("../src/runtime", () => {
  const { SharedRadioState } = jest.requireActual("../src/state");
  return { radioState: new SharedRadioState(), transport: { request: jest.fn(), recordError: jest.fn() } };
});

const percent = { rawMinimum: 0, rawMaximum: 255, format: "percent", unit: "%", direction: "ascending" };
const capabilities = [
  { id: "tx.power", name: "TX power", parameter: "txPowerWatts", unit: "W", available: true },
  { id: "main.volume", name: "MAIN volume", shortName: "AF MAIN", parameter: "mainVolumeLevel", unit: null, available: true },
  { id: "sub.volume", name: "SUB volume", shortName: "AF SUB", parameter: "subVolumeLevel", unit: null, available: true },
  { id: "main.rfGain", name: "MAIN RF", parameter: "mainRfGainLevel", unit: null, available: true, presentation: percent },
  { id: "sub.rfGain", name: "SUB RF", parameter: "subRfGainLevel", unit: null, available: true, presentation: percent },
  { id: "main.squelch", name: "MAIN SQL", parameter: "mainSquelchLevel", unit: null, available: true, presentation: percent },
  { id: "sub.squelch", name: "SUB SQL", parameter: "subSquelchLevel", unit: null, available: true, presentation: percent },
  { id: "nb.level", name: "Noise blanker", shortName: "NB", parameter: "noiseBlankerLevel", enabledParameter: "noiseBlankerEnabled", unit: null, available: true },
  { id: "dnr.level", name: "Digital noise reduction", parameter: "digitalNoiseReductionLevel", enabledParameter: "digitalNoiseReductionEnabled", unit: null, available: true },
  { id: "proc.level", name: "Speech processor", shortName: "PROC", parameter: "processorLevel", enabledParameter: "processorEnabled", unit: null, available: true, presentation: { ...percent, rawMaximum: 100 } },
  { id: "amc.level", name: "AMC LEVEL", shortName: "AMC LEVEL", parameter: "amcLevel", unit: null, available: true },
  { id: "filter.notch", name: "Manual NOTCH position", shortName: "NOTCH", parameter: "notchPositionHz", enabledParameter: "notchEnabled", unit: "Hz", available: true },
  { id: "filter.contour", name: "CONTOUR position", shortName: "CNTR", parameter: "contourPositionHz", enabledParameter: "contourEnabled", secondaryParameter: "contourLevelDb", unit: "Hz", available: true },
  { id: "agc.mode", name: "AGC mode", parameter: "agcMode", unit: null, available: true },
  { id: "clar.mode", name: "CLAR MODE", shortName: "CLAR MODE", parameter: "clarMode", unit: null, available: true },
  { id: "clar.offset", name: "CLAR OFFSET", shortName: "CLAR OFFSET", parameter: "clarOffsetHz", unit: "Hz", available: true },
  { id: "dLevel", name: "D-Level", parameter: "dLevel", unit: "dB", available: true },
  { id: "future", name: "Future", shortName: "NEW", parameter: "nested.value", unit: null, available: true },
  { id: "pinnedFrequency.select", name: "Pinned Frequency Selection", shortName: "PINS", parameter: "pinnedFrequencyValue", unit: null, available: true }
];
const snapshot = {
  radioConnected: true, txPowerWatts: 25, maxTxPowerWatts: 50, mainVolumeLevel: 120, subVolumeLevel: 90,
  mainRfGainLevel: 128, subRfGainLevel: 129, mainSquelchLevel: 130, subSquelchLevel: 131,
  noiseBlankerLevel: 0, noiseBlankerEnabled: false, digitalNoiseReductionLevel: 7,
  digitalNoiseReductionEnabled: true, processorLevel: 0, processorEnabled: false, amcLevel: 50, dLevel: -2.5, nested: { value: false },
  notchPositionHz: 0, notchEnabled: false, contourPositionHz: 0, contourEnabled: false, contourLevelDb: -15,
  pinnedFrequencyValue: "SP8KAF", pinnedFrequencySelected: true, pinnedFrequencyCount: 1,
  encoder: { overrideActive: false, overrideFunction: null }
};

function makeKey(settings: EncoderSettings) {
  return {
    id: "key", isKey: () => true, settings,
    getSettings: jest.fn(async () => settings),
    setImage: jest.fn(async (_image: string) => {}),
    showOk: jest.fn(async () => {}), showAlert: jest.fn(async () => {})
  };
}
function image(key: ReturnType<typeof makeKey>): string {
  const call = key.setImage.mock.calls.at(-1);
  if (!call) throw new Error("Missing image");
  return Buffer.from(call[0].split(",")[1], "base64").toString();
}
const settle = () => new Promise(resolve => setTimeout(resolve, 70));

beforeEach(() => {
  radioState.clearOnDisconnect();
  radioState.setApplicationConnected(true);
  radioState.setEncoderFunctions(capabilities);
  radioState.applyFullState(snapshot);
});

test.each([
  ["tx.power", "RF POWER", "25 W"], ["main.volume", "VOL MAIN", "120"], ["sub.volume", "VOL SUB", "90"],
  ["main.rfGain", "RF MAIN", "50%"], ["sub.rfGain", "RF SUB", "51%"],
  ["main.squelch", "SQL MAIN", "51%"], ["sub.squelch", "SQL SUB", "51%"],
  ["nb.level", "NB", "OFF"], ["dnr.level", "DNR", "7"], ["proc.level", "PROC", "OFF"], ["dLevel", "D-LEVEL", "-2.5 dB"],
  ["amc.level", "AMC LEVEL", "50"],
  ["future", "NEW", "false"], ["pinnedFrequency.select", "PINS", "SP8KAF"]
])("renders discovered value for %s without requiring an active override", async (id, name, value) => {
  const key = makeKey({ function: id });
  const action = new EncoderOverrideAction();
  action.onWillAppear({ action: key } as unknown as WillAppearEvent<EncoderSettings>);
  await settle();
  const label = [...image(key).matchAll(/<text x="72" y="([\d.]+)"[^>]*>([^<]+)<\/text>/g)]
    .filter(match => Number(match[1]) < 78).map(match => match[2]).join(" ");
  expect(label).toBe(name);
  expect(image(key)).toContain(`>${value}</text>`);
  if (["sub.squelch", "tx.power", "main.volume", "future"].includes(id)) {
    const valueSize = image(key).match(/<text x="72" y="108"[^>]*font-size="([\d.]+)"/);
    expect(Number(valueSize?.[1])).toBe(30);
  }
  action.onWillDisappear({ action: key } as unknown as WillDisappearEvent<EncoderSettings>);
});

test("AMC displays AI changes while inactive and rejects zero and unknown values", async () => {
  const key = makeKey({ function: "amc.level" });
  const action = new EncoderOverrideAction();
  action.onWillAppear({ action: key } as unknown as WillAppearEvent<EncoderSettings>);
  for (const [level, value] of [[1, "1"], [100, "100"], [0, "-"], [null, "-"]] as const) {
    radioState.applyChanged({ amcLevel: level });
    await settle();
    expect(image(key)).toContain(`>${value}</text>`);
    expect(image(key)).not.toContain(">OFF</text>");
    if (level !== null && level !== 0) expect(image(key)).toContain('stop-color="#293F70"');
  }
  action.onWillDisappear({ action: key } as unknown as WillDisappearEvent<EncoderSettings>);
});

test("AGC displays confirmed modes before, during and after override, with unknown and disconnect handling", async () => {
  const key = makeKey({ function: "agc.mode" });
  const action = new EncoderOverrideAction();
  action.onWillAppear({ action: key } as unknown as WillAppearEvent<EncoderSettings>);
  await settle();
  expect(image(key)).toContain(">AGC</text>");
  expect(image(key)).toContain(">-</text>");
  for (const mode of ["OFF", "FAST", "MID", "SLOW", "AUTO"]) {
    radioState.applyChanged({ agcMode: mode });
    await settle();
    expect(image(key)).toContain(`>${mode}</text>`);
    expect(image(key)).toContain('stop-color="#293F70"');
    expect(image(key)).toContain('fill="#FFFFFF"');
  }
  radioState.applyChanged({ encoder: { overrideActive: true, overrideFunction: "agc.mode" } });
  await settle();
  expect(image(key)).toContain(">AUTO</text>");
  expect(image(key)).toContain('stop-color="#855208"');
  radioState.applyChanged({ encoder: { overrideActive: false, overrideFunction: null } });
  await settle();
  expect(image(key)).toContain(">AUTO</text>");
  expect(image(key)).toContain('stop-color="#293F70"');
  for (const mode of [null, "INVALID"]) {
    radioState.applyChanged({ agcMode: mode });
    await settle();
    expect(image(key)).toContain(">-</text>");
  }
  radioState.applyChanged({ agcMode: "FAST", radioConnected: false });
  await settle();
  expect(image(key)).toContain(">-</text>");
  expect(image(key)).not.toContain(">FAST</text>");
  action.onWillDisappear({ action: key } as unknown as WillDisappearEvent<EncoderSettings>);
});

test.each([
  ["clar.mode", "clarMode", [[null, "-"], ["OFF", "OFF"], ["RX", "RX"], ["TX", "TX"], ["RX/TX", "RX/TX"], ["BAD", "-"]]],
  ["clar.offset", "clarOffsetHz", [[null, "-"], [-9990, "-9990 Hz"], [-10, "-10 Hz"], [0, "0 Hz"], [150, "+150 Hz"], [9990, "+9990 Hz"]]]
])("%s displays AI updates even while inactive", async (id, field, values) => {
  const key = makeKey({ function: id as string });
  const action = new EncoderOverrideAction();
  action.onWillAppear({ action: key } as unknown as WillAppearEvent<EncoderSettings>);
  for (const [raw, text] of values as [unknown, string][]) {
    radioState.applyChanged({ [field as string]: raw });
    await settle();
    expect(image(key)).toContain(`>${text}</text>`);
    if (text !== "-") expect(image(key)).toContain('stop-color="#293F70"');
  }
  radioState.applyChanged({ radioConnected: false });
  await settle();
  expect(image(key)).toContain(">-</text>");
  action.onWillDisappear({ action: key } as unknown as WillDisappearEvent<EncoderSettings>);
});

test.each([
  ["nb.level", "noiseBlankerLevel"],
  ["dnr.level", "digitalNoiseReductionLevel"],
  ["proc.level", "processorLevel"]
])("%s displays OFF only for a formatted zero", async (id, parameter) => {
  const key = makeKey({ function: id });
  const action = new EncoderOverrideAction();
  action.onWillAppear({ action: key } as unknown as WillAppearEvent<EncoderSettings>);
  for (const [raw, expected] of [[0, "OFF"], [1, id === "proc.level" ? "1%" : "1"], [null, "-"]] as const) {
    radioState.applyChanged({ [parameter]: raw });
    await settle();
    expect(image(key)).toContain(`>${expected}</text>`);
  }
  key.settings.showValue = false;
  radioState.applyChanged({ [parameter]: 0 });
  action.onDidReceiveSettings({ action: key, payload: { settings: key.settings } } as unknown as DidReceiveSettingsEvent<EncoderSettings>);
  await settle();
  expect(image(key)).not.toContain(">OFF</text>");
  action.onWillDisappear({ action: key } as unknown as WillDisappearEvent<EncoderSettings>);
});

test.each([
  ["filter.notch", "notchPositionHz", "notchEnabled", "NOTCH"],
  ["filter.contour", "contourPositionHz", "contourEnabled", "CNTR"]
])("%s follows radio position and enabled state without a local button value", async (id, positionField, enabledField, label) => {
  const key = makeKey({ function: id });
  const action = new EncoderOverrideAction();
  action.onWillAppear({ action: key } as unknown as WillAppearEvent<EncoderSettings>);
  await settle();
  expect(image(key)).toContain(`>${label}</text>`);
  expect(image(key)).toContain(">OFF</text>");
  expect(image(key)).not.toContain(">0 Hz</text>");

  radioState.applyChanged({ [positionField]: 1950, [enabledField]: true,
    encoder: { overrideActive: true, overrideFunction: id } });
  await settle();
  expect(image(key)).toContain(">1950 Hz</text>");
  expect(image(key)).toContain('stroke="#e2a543"');

  if (id === "filter.contour") {
    expect(image(key)).toContain(">-15 dB</text>");
    expect(image(key)).not.toContain("1950 Hz · -15 dB");
    for (const [frequency, level] of [[1250, -15], [3200, 10]] as const) {
      radioState.applyChanged({ contourPositionHz: frequency, contourLevelDb: level });
      await settle();
      const svg = image(key);
      const valueLines = [...svg.matchAll(/<text x="72" y="(?:82|118)"[^>]*font-size="([\d.]+)"[^>]*fill="#FFFFFF">([^<]+)<\/text>/g)];
      expect(valueLines.map((match) => match[2])).toEqual([
        `${frequency} Hz`, `${level > 0 ? "+" : ""}${level} dB`
      ]);

      expect(valueLines.every((match) => Number(match[1]) > 24)).toBe(true);
      if (level > 0) expect(Number(valueLines[1][1])).toBe(30);
    }
  }

  radioState.applyChanged({ [positionField]: 0, [enabledField]: false,
    encoder: { overrideActive: false, overrideFunction: null } });
  await settle();
  expect(image(key)).toContain(">OFF</text>");
  expect(image(key)).not.toContain(">0 Hz</text>");
  action.onWillDisappear({ action: key } as unknown as WillDisappearEvent<EncoderSettings>);
});

test("PINS shows the server-provided callsign or MHz value independently of override activity", async () => {
  const key = makeKey({ function: "pinnedFrequency.select" });
  const action = new EncoderOverrideAction();
  action.onWillAppear({ action: key } as unknown as WillAppearEvent<EncoderSettings>);
  await settle();
  expect(image(key)).toContain(">SP8KAF</text>");
  expect(image(key)).toContain(">PINS</text>");
  expect(image(key)).not.toContain('stroke="#e2a543"');

  radioState.applyChanged({ pinnedFrequencyValue: "EA8/SP8KAF/P" });
  await settle();
  expect(image(key)).toContain(">EA8/SP8KAF/P</text>");
  radioState.applyChanged({ encoder: { overrideActive: true, overrideFunction: "pinnedFrequency.select" } });
  await settle();
  expect(image(key)).toContain(">EA8/SP8KAF/P</text>");
  expect(image(key)).toContain('stroke="#e2a543"');
  radioState.applyChanged({ encoder: { overrideActive: false, overrideFunction: null } });
  await settle();
  expect(image(key)).toContain(">EA8/SP8KAF/P</text>");

  for (const value of ["3.7395", "14.23", "7.1", "145.5", "14.074025"]) {
    radioState.applyChanged({ pinnedFrequencyValue: value, pinnedFrequencySelected: true, pinnedFrequencyCount: 1 });
    await settle();
    expect(image(key)).toContain(">PINS</text>");
    expect(image(key)).toContain(`>${value}</text>`);
    expect(image(key)).not.toContain(`${value} MHz`);
  }
  radioState.applyChanged({ pinnedFrequencyValue: null, pinnedFrequencySelected: false, pinnedFrequencyCount: 1 });
  await settle();
  expect(image(key)).not.toMatch(/>-<\/text>|SP8KAF|3\.7395|14\.23|7\.1|145\.5|14\.074025/);
  expect(image(key)).toContain(">PINS</text>");
  radioState.applyChanged({ pinnedFrequencyValue: "SP8KAF", pinnedFrequencySelected: true, pinnedFrequencyCount: 1 });
  await settle();
  radioState.applyChanged({ pinnedFrequencyValue: null, pinnedFrequencySelected: false, pinnedFrequencyCount: 0 });
  await settle();
  expect(image(key)).not.toContain(">-</text>");
  expect(image(key)).toContain(">PINS</text>");
  action.onWillDisappear({ action: key } as unknown as WillDisappearEvent<EncoderSettings>);
});

test("percent values update from state, retain raw values and clear on disconnect until resynchronized", async () => {
  const key = makeKey({ function: "main.rfGain", displayName: "Custom" });
  const action = new EncoderOverrideAction();
  radioState.applyChanged({ mainRfGainLevel: null });
  action.onWillAppear({ action: key } as unknown as WillAppearEvent<EncoderSettings>);
  await settle();
  expect(image(key)).toContain(">-</text>");
  radioState.applyChanged({ mainRfGainLevel: 0 });
  await settle();
  expect(image(key)).toContain(">0%</text>");
  expect(image(key)).toContain(">Custom</text>");
  radioState.applyChanged({ mainRfGainLevel: 255, encoder: { overrideActive: true, overrideFunction: "main.rfGain" } });
  await settle();
  expect(image(key)).toContain(">100%</text>");
  expect(image(key)).toContain('stroke="#e2a543"');
  expect(radioState.getSnapshot()?.mainRfGainLevel).toBe(255);
  radioState.applyChanged({ radioConnected: false });
  await settle();
  expect(image(key)).toContain(">-</text>");
  expect(image(key)).not.toContain(">100%</text>");
  radioState.applyChanged({ radioConnected: true });
  await settle();
  expect(image(key)).toContain(">-</text>");
  radioState.setEncoderFunctions(capabilities);
  radioState.applyChanged({ mainRfGainLevel: 128 });
  await settle();
  expect(image(key)).toContain(">50%</text>");
  const imageCount = key.setImage.mock.calls.length;
  radioState.applyChanged({ mainRfGainLevel: 127 });
  await settle();
  expect(image(key)).toContain(">50%</text>");
  expect(key.setImage).toHaveBeenCalledTimes(imageCount);
  radioState.setApplicationConnected(false);
  radioState.clearOnDisconnect();
  await settle();
  expect(image(key)).toContain(">-</text>");
  key.settings.showValue = false;
  action.onDidReceiveSettings({ action: key, payload: { settings: key.settings } } as unknown as DidReceiveSettingsEvent<EncoderSettings>);
  await settle();
  expect(image(key)).not.toContain(">-</text>");
  action.onWillDisappear({ action: key } as unknown as WillDisappearEvent<EncoderSettings>);
});

test.each(["main.rfGain", "sub.rfGain", "main.squelch", "sub.squelch"])("%s shows unknown without a discovered reading", async (id) => {
  const info = capabilities.find(item => item.id === id);
  if (!info) throw new Error("Missing test capability");
  radioState.applyChanged({ [info.parameter]: null });
  const key = makeKey({ function: id });
  const action = new EncoderOverrideAction();
  action.onWillAppear({ action: key } as unknown as WillAppearEvent<EncoderSettings>);
  await settle();
  expect(image(key)).toContain(">-</text>");
  action.onWillDisappear({ action: key } as unknown as WillDisappearEvent<EncoderSettings>);
});

test("cached or legacy capabilities do not present unverified model defaults as radio readings", async () => {
  const key = makeKey({ function: "main.rfGain" });
  radioState.setEncoderFunctions(capabilities, false);
  const action = new EncoderOverrideAction();
  action.onWillAppear({ action: key } as unknown as WillAppearEvent<EncoderSettings>);
  await settle();
  expect(image(key)).toContain(">-</text>");
  const legacy = capabilities.map(item => ({ ...item, presentation: null }));
  radioState.setEncoderFunctions(legacy);
  await settle();
  expect(image(key)).toContain(">-</text>");
  radioState.setEncoderFunctions(capabilities);
  await settle();
  expect(image(key)).toContain(">50%</text>");
  action.onWillDisappear({ action: key } as unknown as WillDisappearEvent<EncoderSettings>);
});

test("server changes, active assignment and DSP off state update independently and coalesce", async () => {
  const key = makeKey({ function: "dnr.level", displayName: "Mine" });
  const action = new EncoderOverrideAction();
  action.onWillAppear({ action: key } as unknown as WillAppearEvent<EncoderSettings>);
  await settle();
  expect(image(key)).toContain('stop-color="#293F70"');
  jest.mocked(transport.request).mockResolvedValue({ type: "response", success: true });
  await action.onKeyDown({ action: key, payload: { settings: key.settings } } as unknown as KeyDownEvent<EncoderSettings>);
  expect(image(key)).toContain(">7</text>");
  expect(image(key)).toContain('stop-color="#293F70"');
  radioState.applyChanged({ digitalNoiseReductionLevel: 6 });
  radioState.applyChanged({ digitalNoiseReductionLevel: 0, digitalNoiseReductionEnabled: false,
    encoder: { overrideActive: true, overrideFunction: "dnr.level" } });
  await settle();
  expect(key.setImage).toHaveBeenCalledTimes(2);
  expect(image(key)).toContain(">Mine</text>");
  expect(image(key)).toContain(">OFF</text>");
  expect(image(key)).toContain('fill="#C7F0DA">Mine</text>');
  expect(image(key)).toContain('fill="#FFFFFF">OFF</text>');
  expect(image(key)).toContain('stroke="#e2a543"');
  expect(image(key)).toContain('stop-color="#855208"');
  radioState.applyChanged({ digitalNoiseReductionLevel: 3, digitalNoiseReductionEnabled: true });
  await settle();
  expect(image(key)).toContain(">3</text>");
  expect(image(key)).toContain('stop-color="#855208"');
  radioState.applyChanged({ digitalNoiseReductionLevel: 0, digitalNoiseReductionEnabled: false });
  await settle();
  radioState.applyChanged({ encoder: { overrideActive: false, overrideFunction: null } });
  await settle();
  expect(image(key)).toContain('stroke="#5A77B5"');
  expect(image(key)).toContain('stop-color="#293F70"');
  expect(image(key)).toContain('fill="#AABFF5">Mine</text>');
  expect(image(key)).toContain('fill="#FFFFFF">OFF</text>');
  const count = key.setImage.mock.calls.length;
  radioState.applyChanged({ mainVolumeLevel: 99 });
  await settle();
  expect(key.setImage).toHaveBeenCalledTimes(count);
  key.settings.displayName = "";
  action.onDidReceiveSettings({ action: key, payload: { settings: key.settings } } as unknown as DidReceiveSettingsEvent<EncoderSettings>);
  await settle();
  expect(image(key)).toContain(">DNR</text>");
  key.settings.showValue = false;
  action.onDidReceiveSettings({ action: key, payload: { settings: key.settings } } as unknown as DidReceiveSettingsEvent<EncoderSettings>);
  await settle();
  expect(image(key)).not.toContain(">OFF</text>");
  action.onWillDisappear({ action: key } as unknown as WillDisappearEvent<EncoderSettings>);
});

test("shows a hyphen for unavailable values and waits for fresh values after reconnect", async () => {
  const key = makeKey({ function: "dLevel" });
  const action = new EncoderOverrideAction();
  action.onWillAppear({ action: key } as unknown as WillAppearEvent<EncoderSettings>);
  await settle();
  for (const value of [null, NaN, undefined]) {
    radioState.applyChanged({ dLevel: value });
    await settle();
    expect(image(key)).toContain(">-</text>");
    expect(image(key)).not.toContain("dB</text>");
    expect(image(key)).not.toMatch(/>NaN|>null|>undefined/);
  }
  radioState.applyChanged({ dLevel: 0 });
  await settle();
  expect(image(key)).toContain(">0.0 dB</text>");
  radioState.applyChanged({ radioConnected: false });
  await settle();
  expect(image(key)).toContain(">-</text>");
  expect(image(key)).not.toMatch(/APP OFF|RADIO OFF|UNAVAILABLE/);
  expect(image(key)).not.toContain("dB</text>");
  radioState.applyChanged({ radioConnected: true });
  await settle();
  expect(image(key)).not.toContain("dB</text>");
  radioState.applyChanged({ dLevel: 25 });
  await settle();
  expect(image(key)).toContain(">25.0 dB</text>");
  radioState.setApplicationConnected(false);
  radioState.clearOnDisconnect();
  await settle();
  expect(image(key)).toContain(">-</text>");
  expect(image(key)).not.toMatch(/APP OFF|RADIO OFF|UNAVAILABLE/);
  expect(image(key)).not.toContain("dB</text>");
  radioState.setApplicationConnected(true);
  radioState.applyFullState(snapshot);
  await settle();
  expect(image(key)).toContain(">-2.5 dB</text>");
  action.onWillDisappear({ action: key } as unknown as WillDisappearEvent<EncoderSettings>);
});
