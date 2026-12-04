import { action, KeyDownEvent, SingletonAction, KeyAction, WillAppearEvent, WillDisappearEvent, DidReceiveSettingsEvent } from "@elgato/streamdeck";
import streamDeck from "@elgato/streamdeck";
import { errorText } from "../transport";
import { encoderSvg } from "../graphics";
import { radioState, transport } from "../runtime";

export type EncoderSettings = {
  function?: string;
  displayName?: string;
  showValue?: boolean;
};

@action({ UUID: "pl.sq8msx.ftx1control.encoder-override" })
export class EncoderOverrideAction extends SingletonAction<EncoderSettings> {
  private instances = new Map<string, KeyAction<EncoderSettings>>();
  private unsubscribe: (() => void) | null = null;

  constructor() {
    super();
    this.bindStateUpdates();
  }

  onWillAppear(ev: WillAppearEvent<EncoderSettings>): void {
    if (ev.action.isKey()) {
      this.instances.set(ev.action.id, ev.action);
      void this.refreshOne(ev.action).catch((error: unknown) => streamDeck.logger.warn(`Encoder image update failed: ${errorText(error)}`));
    }
  }

  onWillDisappear(ev: WillDisappearEvent<EncoderSettings>): void {
    this.instances.delete(ev.action.id);
  }

  onDidReceiveSettings(ev: DidReceiveSettingsEvent<EncoderSettings>): void {
    streamDeck.logger.info(`Encoder settings changed (${ev.action.id}): ${JSON.stringify(ev.payload.settings)}`);
    if (ev.action.isKey()) void this.refreshOne(ev.action).catch((error: unknown) => streamDeck.logger.warn(`Encoder image update failed: ${errorText(error)}`));
  }

  async onKeyDown(ev: KeyDownEvent<EncoderSettings>): Promise<void> {
    const settings = ev.payload.settings;
    streamDeck.logger.info(`Encoder key down (${ev.action.id}): ${JSON.stringify(settings)}`);
    try {
      if (typeof settings.function !== "string" || !settings.function) throw new Error("Missing encoder function");
      await transport.request("command", { command: "encoder.override.set", value: settings.function }, 12000);
      await ev.action.showOk();
    } catch (error) {
      transport.recordError(`showAlert encoder action ${ev.action.id}: ${errorText(error)}`);
      await ev.action.showAlert();
    }
  }

  bindStateUpdates(): void {
    if (this.unsubscribe) return;
    this.unsubscribe = radioState.subscribe(() => { void this.refreshAll().catch((error: unknown) => streamDeck.logger.warn(`Encoder images update failed: ${errorText(error)}`)); });
  }

  private async refreshAll(): Promise<void> {
    await Promise.all([...this.instances.values()].map((action) => this.refreshOne(action)));
  }

  private async refreshOne(action: KeyAction<EncoderSettings>): Promise<void> {
    const settings = await action.getSettings();
    const snapshot = radioState.getSnapshot();
    const functions = radioState.getEncoderFunctions();
    const functionInfo = functions.find((item) => item.id === settings.function);
    const name = settings.displayName || functionInfo?.name || settings.function || "Encoder";
    const active = !!snapshot?.encoder?.overrideActive && snapshot.encoder.overrideFunction === settings.function;
    const unavailable = !!settings.function && !!functionInfo && !functionInfo.available;
    const svg = encoderSvg(name, {
      active,
      unavailable,
      connected: radioState.isApplicationConnected(),
      radioConnected: !!snapshot?.radioConnected,
      value: settings.showValue !== false && functionInfo?.parameter === "txPowerWatts" && snapshot?.txPowerWatts != null ? `${snapshot.txPowerWatts} W` : undefined,
      error: false
    });
    await action.setImage(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`);
  }
}
