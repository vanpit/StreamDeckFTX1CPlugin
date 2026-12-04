import streamDeck from "@elgato/streamdeck";
import { RadioCommandAction } from "./actions/radio-command";
import { EncoderOverrideAction } from "./actions/encoder-override";
import { radioState, setRuntimeHandlers, transport } from "./runtime";
import { DEFAULT_SERVER_URL, EncoderFunction, encoderDisplayName } from "./protocol";
import { errorText } from "./transport";

type GlobalSettings = { serverUrl?: string; encoderFunctions?: EncoderFunction[] };
let globals: GlobalSettings = {};

async function sendConfig(): Promise<void> {
  await streamDeck.ui.sendToPropertyInspector({
    event: "config",
    serverUrl: globals.serverUrl || DEFAULT_SERVER_URL,
    radioConnected: radioState.getSnapshot()?.radioConnected ?? null,
    encoderFunctions: radioState.getEncoderFunctions().map((item) => ({ ...item, displayLabel: encoderDisplayName(item) })),
    stale: !radioState.isSynchronized(),
    diagnostics: transport.getDiagnostics()
  });
}

function updateInspector(): void {
  void sendConfig().catch((error: unknown) => streamDeck.logger.warn(`Property Inspector update failed: ${errorText(error)}`));
}

setRuntimeHandlers({
  diagnostics: updateInspector,
  capabilities: async (functions) => {
    globals = { ...globals, encoderFunctions: functions };
    await streamDeck.settings.setGlobalSettings(globals);
    updateInspector();
  }
});
radioState.subscribe(updateInspector);

streamDeck.actions.registerAction(new RadioCommandAction());
streamDeck.actions.registerAction(new EncoderOverrideAction());

streamDeck.settings.onDidReceiveGlobalSettings<GlobalSettings>((event) => {
  globals = event.settings;
  transport.connect(globals.serverUrl || DEFAULT_SERVER_URL);
  updateInspector();
});

streamDeck.ui.onSendToPlugin((event) => {
  void (async () => {
    const payload = event.payload as Record<string, unknown>;
    if (payload.event === "get-config") await sendConfig();
    if (payload.event === "refresh-encoder-functions") await transport.discoverEncoderFunctions();
    if (payload.event === "set-server-url") {
      if (typeof payload.serverUrl !== "string") throw new Error("WebSocket address must be a string");
      let url: URL;
      try { url = new URL(payload.serverUrl); }
      catch { throw new Error("Invalid WebSocket address"); }
      if (!["ws:", "wss:"].includes(url.protocol) || url.username || url.password) throw new Error("WebSocket address must use ws/wss without credentials");
      globals = { ...globals, serverUrl: url.toString() };
      await streamDeck.settings.setGlobalSettings(globals);
      transport.connect(globals.serverUrl);
      await sendConfig();
    }
  })().catch((error: unknown) => transport.recordError(`Property Inspector request failed: ${errorText(error)}`));
});

async function initialize(): Promise<void> {
  await streamDeck.connect();
  globals = await streamDeck.settings.getGlobalSettings<GlobalSettings>();
  if (Array.isArray(globals.encoderFunctions)) radioState.setEncoderFunctions(globals.encoderFunctions, false);
  transport.connect(globals.serverUrl || DEFAULT_SERVER_URL);
}

void initialize().catch((error: unknown) => streamDeck.logger.error(`Plugin initialization failed: ${errorText(error)}`));
