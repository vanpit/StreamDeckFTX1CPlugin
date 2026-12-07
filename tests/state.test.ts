import { SharedRadioState } from "../src/state";
import { EncoderFunction, encoderDisplayName, encoderValue, stateValue } from "../src/protocol";

describe("SharedRadioState", () => {
  test("full state and changed state merge without optimistic updates", () => {
    const state = new SharedRadioState();
    state.setApplicationConnected(true);
    state.applyFullState({ radioConnected: true, txPowerWatts: 25, maxTxPowerWatts: 50, split: false });
    expect(state.getSnapshot()).toEqual({
      radioConnected: true,
      txPowerWatts: 25,
      maxTxPowerWatts: 50,
      split: false,
      encoder: undefined
    });
    state.applyChanged({ txPowerWatts: 40, split: true });
    expect(state.getSnapshot()).toMatchObject({ txPowerWatts: 40, split: true });
  });

  describe("encoder value presentation", () => {
      const percent: EncoderFunction = { id: "future", name: "Future", available: true,
        presentation: { format: "percent", rawMinimum: 10, rawMaximum: 30, direction: "ascending", unit: "%" } };
      test.each([[10, "0%"], [20, "50%"], [30, "100%"], [19, "45%"]])("converts %i in an arbitrary range", (raw, expected) => {
        expect(encoderValue(percent, raw)).toBe(expected);
      });
      test("honors a descending scale", () => {
        const reverse = { ...percent, presentation: { ...percent.presentation!, direction: "descending" } };
        expect(encoderValue(reverse, 10)).toBe("100%");
        expect(encoderValue(reverse, 30)).toBe("0%");
        expect(encoderValue(reverse, 19)).toBe("55%");
      });
      test.each([null, undefined, NaN, -1, 31, true])("does not invent a percentage for %s", (raw) => {
        expect(encoderValue(percent, raw)).toBeUndefined();
      });
      test.each([
        ["SP8KAF", "SP8KAF"],
        [" EA8/SP8KAF/P ", "EA8/SP8KAF/P"],
        ["", undefined],
        ["   ", undefined],
        [null, undefined]
      ])("formats discovered text value %j as %j", (raw, expected) => {
        expect(encoderValue({ id: "future", name: "Future", available: true }, raw)).toBe(expected);
      });
      test("rejects text values for percent presentations", () => {
        expect(encoderValue(percent, "unknown")).toBeUndefined();
      });
      test("rejects malformed or unknown presentation rather than displaying a misleading value", () => {
        expect(encoderValue({ ...percent, presentation: { ...percent.presentation!, rawMaximum: 10 } }, 10)).toBeUndefined();
        expect(encoderValue({ ...percent, presentation: { ...percent.presentation!, direction: "unknown" } }, 10)).toBeUndefined();
        expect(encoderValue({ ...percent, presentation: { ...percent.presentation!, format: "unknown" } }, 10)).toBeUndefined();
      });
      test("legacy RF metadata is unknown but other functions retain raw values", () => {
        expect(encoderValue({ id: "sub.rfGain", name: "RF", available: true }, 128)).toBeUndefined();
        expect(encoderValue({ id: "nb.level", name: "NB", available: true }, 7)).toBe("7");
        expect(encoderValue({ id: "dLevel", name: "D", unit: "dB", available: true }, 25)).toBe("25.0 dB");
        expect(encoderValue({ ...percent, id: "nb.level" }, 20)).toBe("50%");
      });
      test.each([[-11.5, "-11.5 dB"], [-11, "-11.0 dB"], [-10.5, "-10.5 dB"], [-10, "-10.0 dB"]])(
        "formats D-LEVEL value %s with one decimal place",
        (raw, expected) => {
          expect(encoderValue({ id: "dLevel", name: "D", unit: "dB", available: true }, raw)).toBe(expected);
        }
      );
  });

  test("preserves compatibility with states that do not include SPLIT", () => {
    const state = new SharedRadioState();
    state.applyFullState({ radioConnected: true, txPowerWatts: 25, maxTxPowerWatts: 50 });
    expect(state.getSnapshot()?.split).toBeUndefined();
    state.applyChanged({ split: true });
    expect(state.getSnapshot()?.split).toBe(true);
  });

  test("disconnect clears radio values and synchronization", () => {
    const state = new SharedRadioState();
    state.applyFullState({ radioConnected: true, txPowerWatts: 25, maxTxPowerWatts: 50 });
    state.clearOnDisconnect();
    expect(state.isSynchronized()).toBe(false);
    expect(state.getSnapshot()).toBeNull();
  });

  test("caches encoder capabilities", () => {
    const state = new SharedRadioState();
    const functions: EncoderFunction[] = [
      { id: "tx.power", name: "TX POWER", available: true },
      { id: "main.volume", name: "AF MAIN", available: true }
    ];
    state.setEncoderFunctions(functions);
    expect(state.getEncoderFunctions()).toEqual(functions);
  });

  test("retains arbitrary state fields, including zero and null, and replaces changed top-level objects", () => {
    const state = new SharedRadioState();
    state.applyFullState({ radioConnected: true, txPowerWatts: 25, maxTxPowerWatts: 50,
      noiseBlankerLevel: 0, noiseBlankerEnabled: false, receiver: { level: 7, enabled: true } });
    state.applyChanged({ noiseBlankerLevel: 4, receiver: { level: 0 } });
    expect(stateValue(state.getSnapshot(), "noiseBlankerEnabled")).toBe(false);
    expect(stateValue(state.getSnapshot(), "receiver.level")).toBe(0);
    expect(stateValue(state.getSnapshot(), "receiver.enabled")).toBeUndefined();
    state.applyChanged({ noiseBlankerLevel: null });
    expect(stateValue(state.getSnapshot(), "noiseBlankerLevel")).toBeNull();
  });

  test("does not reuse values from the previous radio connection", () => {
    const state = new SharedRadioState();
    state.applyFullState({ radioConnected: true, txPowerWatts: 25, maxTxPowerWatts: 50, digitalNoiseReductionLevel: 7 });
    state.applyChanged({ radioConnected: false });
    state.applyChanged({ digitalNoiseReductionLevel: 8 });
    state.applyChanged({ radioConnected: true });
    expect(stateValue(state.getSnapshot(), "digitalNoiseReductionLevel")).toBeUndefined();
    state.applyChanged({ digitalNoiseReductionLevel: 0 });
    expect(stateValue(state.getSnapshot(), "digitalNoiseReductionLevel")).toBe(0);
  });

  test.each([
    ["tx.power", "RF POWER"], ["main.volume", "VOL MAIN"], ["sub.volume", "VOL SUB"],
    ["main.rfGain", "RF MAIN"], ["sub.rfGain", "RF SUB"], ["main.squelch", "SQL MAIN"],
    ["sub.squelch", "SQL SUB"], ["nb.level", "NR"], ["dnr.level", "DNR"], ["dLevel", "D-LEVEL"]
  ])("uses the stable ID for the display label of %s without short-name metadata", (id, label) => {
    expect(encoderDisplayName({ id, name: "Server name", available: true })).toBe(label);
  });

  test("uses server short name and then name for future functions", () => {
    expect(encoderDisplayName({ id: "future", name: "Long", shortName: "Short", available: true })).toBe("Short");
    expect(encoderDisplayName({ id: "future", name: "Long", available: true })).toBe("Long");
  });

  test("uses the compact CONTOUR label on a Stream Deck key", () => {
    expect(encoderDisplayName({
      id: "filter.contour", name: "CONTOUR position", shortName: "CNTR", available: true
    })).toBe("CNTR");
  });

  test("uses plugin volume names even when the server provides short names", () => {
    expect(encoderDisplayName({ id: "main.volume", name: "MAIN volume", shortName: "AF MAIN", available: true })).toBe("VOL MAIN");
    expect(encoderDisplayName({ id: "sub.volume", name: "SUB volume", shortName: "AF SUB", available: true })).toBe("VOL SUB");
  });

  test("prefers server short names for other known functions", () => {
    expect(encoderDisplayName({ id: "pinnedFrequency.select", name: "Pinned Frequency Selection", shortName: "PINS", available: true })).toBe("PINS");
  });
});
