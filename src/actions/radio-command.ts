import { action, KeyDownEvent, SingletonAction, WillAppearEvent, WillDisappearEvent, KeyAction, DidReceiveSettingsEvent } from "@elgato/streamdeck";
import streamDeck from "@elgato/streamdeck";
import { errorText } from "../transport";
import { antennaTuneSvg, encoderSvg, filterToggleSvg, powerSvg, splitSvg, swapMainSubSvg } from "../graphics";
import { stateValue } from "../protocol";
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
      } else if (settings.function === "vfo.swap" || settings.function === "trx.side.toggle") {
        await transport.request("command", { command: settings.function }, 12000);
      } else if (settings.function === "antenna.tune") {
        await transport.request("command", { command: "antenna.tune" }, 12000);
      } else if (settings.function === "split") {
        const mode = settings.splitMode === undefined ? "toggle" : settings.splitMode;
        const fields = mode === "toggle" ? { command: "split.toggle" }
          : mode === "on" ? { command: "split.set", value: true }
            : mode === "off" ? { command: "split.set", value: false }
              : null;
        if (!fields) throw new Error(`Invalid SPLIT mode: ${String(mode)}`);
        await transport.request("command", fields, 12000);
      } else if (settings.function === "filter.notch.toggle" || settings.function === "filter.contour.toggle" || settings.function === "filter.dnf.toggle" || settings.function === "mic.eq.toggle") {
        await transport.request("command", { command: settings.function }, 12000);
      } else {
        throw new Error(`Unsupported radio command: ${String(settings.function)}`);
      }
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
    if (settings.function === "" || (settings.function === undefined && settings.value === undefined)) {
      const svg = encoderSvg("Command", {
        active: false, unavailable: false, connected: appConnected,
        radioConnected: !!snapshot?.radioConnected, value: "-", error: false, kind: "radio"
      });
      await action.setState(0);
      await action.setImage(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`);
      return;
    }
    if (settings.function === "antenna.tune") {
      await action.setState(0);
      const svg = antennaTuneSvg({
        connected: appConnected,
        radioConnected: !!snapshot?.radioConnected
      });
      await action.setImage(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`);
      return;
    }
    if (settings.function === "split") {
      const svg = splitSvg(snapshot?.split ?? null, {
        connected: appConnected,
        radioConnected: !!snapshot?.radioConnected
      });
      await action.setImage(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`);
      return;
    }
    if (settings.function === "vfo.swap") {
      await action.setState(0);
      const svg = swapMainSubSvg({ connected: appConnected, radioConnected: !!snapshot?.radioConnected });
      await action.setImage(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`);
      return;
    }
    if (settings.function === "trx.side.toggle") {
      const side = appConnected && snapshot?.radioConnected
        && (snapshot.transmitSide === "MAIN" || snapshot.transmitSide === "SUB") ? snapshot.transmitSide : undefined;
      const svg = encoderSvg("TRX", {
        active: false, unavailable: false, connected: appConnected,
        radioConnected: !!snapshot?.radioConnected, value: side, error: false, kind: "radio"
      });
      await action.setImage(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`);
      return;
    }
    if (settings.function === "filter.notch.toggle" || settings.function === "filter.contour.toggle" || settings.function === "filter.dnf.toggle" || settings.function === "mic.eq.toggle") {
      const notch = settings.function === "filter.notch.toggle";
      const dnf = settings.function === "filter.dnf.toggle";
      const micEq = settings.function === "mic.eq.toggle";
      const enabledValue = stateValue(snapshot, notch ? "notchEnabled" : dnf ? "dnfEnabled" : micEq ? "microphoneEqualizerEnabled" : "contourEnabled");
      const enabled = typeof enabledValue === "boolean" ? enabledValue : null;
      const svg = filterToggleSvg(notch ? "NOTCH" : dnf ? "DNF" : micEq ? "MIC EQ" : "CNTR", enabled, {
        connected: appConnected,
        radioConnected: !!snapshot?.radioConnected
      });
      await action.setImage(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`);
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
