import { action, KeyDownEvent, SingletonAction, WillAppearEvent, WillDisappearEvent, KeyAction, DidReceiveSettingsEvent } from "@elgato/streamdeck";
import streamDeck from "@elgato/streamdeck";
import { errorText } from "../transport";
import { powerSvg, splitSvg } from "../graphics";
import { radioState, transport } from "../runtime";

export type RadioCommandSettings = {
  function?: string;
  value?: number | string;
  displayName?: string;
  splitMode?: "toggle" | "on" | "off";
};

export const DEFAULT_POWER_VALUES = [5, 10, 15, 20, 25, 30, 50, 100];

export function powerValue(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isInteger(parsed) && parsed >= 5 && parsed <= 100 ? parsed : null;
}

@action({ UUID: "pl.sq8msx.ftx1control.radio-command" })
export class RadioCommandAction extends SingletonAction<RadioCommandSettings> {
  private instances = new Map<string, KeyAction<RadioCommandSettings>>();
  private unsubscribe: (() => void) | null = null;

  constructor() {
    super();
    this.bindStateUpdates();
  }

  onWillAppear(ev: WillAppearEvent<RadioCommandSettings>): void {
    if (ev.action.isKey()) {
      this.instances.set(ev.action.id, ev.action);
      void this.refreshOne(ev.action).catch((error: unknown) => streamDeck.logger.warn(`Radio image update failed: ${errorText(error)}`));
    }
  }

  onWillDisappear(ev: WillDisappearEvent<RadioCommandSettings>): void {
    this.instances.delete(ev.action.id);
  }

  onDidReceiveSettings(ev: DidReceiveSettingsEvent<RadioCommandSettings>): void {
    streamDeck.logger.info(`Radio settings changed (${ev.action.id}): ${JSON.stringify(ev.payload.settings)}`);
    if (ev.action.isKey()) void this.refreshOne(ev.action).catch((error: unknown) => streamDeck.logger.warn(`Radio image update failed: ${errorText(error)}`));
  }

  async onKeyDown(ev: KeyDownEvent<RadioCommandSettings>): Promise<void> {
    const settings = ev.payload.settings;
    streamDeck.logger.info(`Radio key down (${ev.action.id}): ${JSON.stringify(settings)}`);
    try {
      if (settings.function === "tx.power.set" || settings.function === undefined) {
        const value = powerValue(settings.value);
        if (value === null) throw new Error("Invalid or missing TX power value (expected integer 5-100 W)");
        await transport.request("command", { command: "tx.power.set", value }, 12000);
      } else if (settings.function === "vfo.swap") {
        await transport.request("command", { command: "vfo.swap" }, 12000);
      } else if (settings.function === "split") {
        const mode = settings.splitMode === undefined ? "toggle" : settings.splitMode;
        const fields = mode === "toggle" ? { command: "split.toggle" }
          : mode === "on" ? { command: "split.set", value: true }
            : mode === "off" ? { command: "split.set", value: false }
              : null;
        if (!fields) throw new Error(`Invalid SPLIT mode: ${String(mode)}`);
        await transport.request("command", fields, 12000);
      } else {
        throw new Error(`Unsupported radio command: ${String(settings.function)}`);
      }
      await ev.action.showOk();
    } catch (error) {
      transport.recordError(`showAlert radio action ${ev.action.id}: ${errorText(error)}`);
      await ev.action.showAlert();
    }
  }

  bindStateUpdates(): void {
    if (this.unsubscribe) return;
    this.unsubscribe = radioState.subscribe(() => { void this.refreshAll().catch((error: unknown) => streamDeck.logger.warn(`Radio images update failed: ${errorText(error)}`)); });
  }

  private async refreshAll(): Promise<void> {
    await Promise.all([...this.instances.values()].map((action) => this.refreshOne(action)));
  }

  private async refreshOne(action: KeyAction<RadioCommandSettings>): Promise<void> {
    if (!action.isKey()) return;
    const settings = await action.getSettings();
    const value = powerValue(settings.value);
    const snapshot = radioState.getSnapshot();
    const appConnected = radioState.isApplicationConnected();
    if (settings.function === "split") {
      if (typeof snapshot?.split === "boolean" && appConnected && snapshot.radioConnected) {
        await action.setImage(snapshot.split ? "imgs/split-on" : "imgs/split-off");
      } else {
        const svg = splitSvg(snapshot?.split ?? null, {
          connected: appConnected,
          radioConnected: !!snapshot?.radioConnected
        });
        await action.setImage(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`);
      }
      return;
    }
    if (settings.function === "vfo.swap") {
      await action.setState(0);
      await action.setImage("imgs/swap-main-sub");
      return;
    }
    await action.setState(0);
    const unavailable = value !== null && !!snapshot?.radioConnected && typeof snapshot.maxTxPowerWatts === "number" && value > snapshot.maxTxPowerWatts;
    const active = !!snapshot?.radioConnected && snapshot.txPowerWatts === value;
    const svg = powerSvg(value, {
      active,
      unavailable,
      connected: appConnected,
      radioConnected: !!snapshot?.radioConnected,
      error: false,
      name: settings.displayName
    });
    await action.setImage(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`);
  }
}
