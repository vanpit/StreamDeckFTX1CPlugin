import { SharedRadioState } from "../src/state";
import { EncoderFunction } from "../src/protocol";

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
});
