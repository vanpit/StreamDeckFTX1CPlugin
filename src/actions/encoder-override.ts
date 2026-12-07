import { action, KeyDownEvent, SingletonAction, KeyAction, WillAppearEvent, WillDisappearEvent, DidReceiveSettingsEvent } from "@elgato/streamdeck";
import streamDeck from "@elgato/streamdeck";
import { errorText } from "../transport";
import { encoderSvg } from "../graphics";
import { radioState, transport } from "../runtime";
import { encoderDisplayName, encoderShowsUnknown, encoderValue, stateValue } from "../protocol";

export type EncoderSettings = {
  function?: string;
  displayName?: string;
  showValue?: boolean;
};

type EncoderInstance = {
  action: KeyAction<EncoderSettings>;
  image?: string;
  running: boolean;
  dirty: boolean;
  timer?: ReturnType<typeof setTimeout>;
};

const offValueFunctions = new Set(["nb.level", "dnr.level", "proc.level"]);

@action({ UUID: "pl.sq8msx.ftx1control.encoder-override" })
export class EncoderOverrideAction extends SingletonAction<EncoderSettings> {
  private instances = new Map<string, EncoderInstance>();
  private unsubscribe: (() => void) | null = null;

  constructor() {
    super();
    this.bindStateUpdates();
  }

  onWillAppear(ev: WillAppearEvent<EncoderSettings>): void {
    if (ev.action.isKey()) {
      const instance: EncoderInstance = { action: ev.action, running: false, dirty: false };
      this.instances.set(ev.action.id, instance);
      this.schedule(instance, false);
    }
  }

  onWillDisappear(ev: WillDisappearEvent<EncoderSettings>): void {
    const instance = this.instances.get(ev.action.id);
    if (instance?.timer) clearTimeout(instance.timer);
    this.instances.delete(ev.action.id);
  }

  onDidReceiveSettings(ev: DidReceiveSettingsEvent<EncoderSettings>): void {
    streamDeck.logger.info(`Encoder settings changed (${ev.action.id}): ${JSON.stringify(ev.payload.settings)}`);
    const instance = this.instances.get(ev.action.id);
    if (ev.action.isKey() && instance) this.schedule(instance, false);
  }

  async onKeyDown(ev: KeyDownEvent<EncoderSettings>): Promise<void> {
    const settings = ev.payload.settings;
    streamDeck.logger.info(`Encoder key down (${ev.action.id}): ${JSON.stringify(settings)}`);
    try {
      if (typeof settings.function !== "string" || !settings.function) throw new Error("Missing encoder function");
      await transport.request("command", { command: "encoder.override.set", value: settings.function }, 12000);
    } catch (error) {
      transport.recordError(`showAlert encoder action ${ev.action.id}: ${errorText(error)}`);
      await ev.action.showAlert();
    }
  }

  bindStateUpdates(): void {
    if (this.unsubscribe) return;
    this.unsubscribe = radioState.subscribe(() => {
      for (const instance of this.instances.values()) this.schedule(instance, true);
    });
  }

  private schedule(instance: EncoderInstance, coalesce: boolean): void {
    instance.dirty = true;
    if (instance.running) return;
    if (instance.timer) {
      if (coalesce) return;
      clearTimeout(instance.timer);
      instance.timer = undefined;
    }
    instance.running = true;
    instance.dirty = false;
    void this.refreshOne(instance).catch((error: unknown) =>
      streamDeck.logger.warn(`Encoder image update failed: ${errorText(error)}`)
    ).finally(() => {
      instance.running = false;
      if (this.instances.get(instance.action.id) !== instance) return;
      instance.timer = setTimeout(() => {
        instance.timer = undefined;
        if (instance.dirty) this.schedule(instance, false);
      }, 40);
    });
  }

  private async refreshOne(instance: EncoderInstance): Promise<void> {
    const { action } = instance;
    const settings = await action.getSettings();
    if (this.instances.get(action.id) !== instance) return;
    const snapshot = radioState.getSnapshot();
    const functions = radioState.getEncoderFunctions();
    const functionInfo = functions.find((item) => item.id === settings.function);
    const name = settings.displayName || (settings.function
      ? encoderDisplayName(functionInfo || { id: settings.function, name: settings.function, available: false })
      : "Encoder");
    const active = !!snapshot?.encoder?.overrideActive && snapshot.encoder.overrideFunction === settings.function;
    const unavailable = !!settings.function && !!functionInfo && !functionInfo.available;
    const connected = radioState.isApplicationConnected();
    const radioConnected = !!snapshot?.radioConnected;
    const rawValue = connected && radioConnected ? stateValue(snapshot, functionInfo?.parameter) : undefined;
    const percent = encoderShowsUnknown(settings.function, functionInfo);
    const formattedValue = (percent && !radioState.hasFreshEncoderFunctions() ? undefined : encoderValue(functionInfo, rawValue))
      ?? "-";
    const filterPositionOff = (settings.function === "filter.notch" || settings.function === "filter.contour")
      && stateValue(snapshot, functionInfo?.enabledParameter) === false;
    const filterPositionOn = settings.function === "filter.contour"
      && stateValue(snapshot, functionInfo?.enabledParameter) === true;
    const secondaryRaw = filterPositionOn && connected && radioConnected
      ? stateValue(snapshot, functionInfo?.secondaryParameter) : undefined;
    const secondaryValue = typeof secondaryRaw === "number" && Number.isFinite(secondaryRaw)
      ? `${secondaryRaw > 0 ? "+" : ""}${Number.isInteger(secondaryRaw) ? secondaryRaw : secondaryRaw.toFixed(1)} dB`
      : "-";
    const levelOff = !!settings.function && offValueFunctions.has(settings.function)
      && (formattedValue === "0" || formattedValue === "0%");
    const value = filterPositionOff || levelOff ? "OFF" : formattedValue;
    const valueLines = filterPositionOn && !levelOff
      ? [formattedValue, secondaryValue] as const
      : undefined;
    const pinNotSelected = stateValue(snapshot, "pinnedFrequencySelected") === false;
    const pinListEmpty = stateValue(snapshot, "pinnedFrequencyCount") === 0;
    const showValue = settings.showValue !== false &&
      !(functionInfo?.parameter === "pinnedFrequencyValue" && (pinNotSelected || pinListEmpty));
    const disabled = connected && radioConnected && stateValue(snapshot, functionInfo?.enabledParameter) === false;
    const svg = encoderSvg(name, {
      active,
      unavailable,
      connected,
      radioConnected,
      value: showValue && !valueLines ? value : undefined,
      valueLines: showValue ? valueLines : undefined,
      showValue,
      disabled,
      error: false
    });
    if (svg === instance.image) return;
    await action.setImage(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`);
    instance.image = svg;
  }
}
