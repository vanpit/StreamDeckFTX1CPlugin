# FTX1Control Stream Deck Plugin

Elgato Stream Deck plugin for controlling a Yaesu FTX-1 radio through the local FTX1Control WebSocket protocol.

## Requirements

- Windows 10 or macOS 13+
- Stream Deck software 7.1+
- Node.js 24+
- FTX1Control running locally

## Install dependencies

```powershell
npm install
npm install -g @elgato/cli
```

## Build

```powershell
npm run build
npm test
npm run validate
npm run pack
```

The local package is created in `dist/` with the `.streamDeckPlugin` extension.

## Developer mode

```powershell
streamdeck dev
npm run dev
```

Link the plugin with:

```powershell
streamdeck link .\pl.sq8msx.ftx1control.sdPlugin
```

## Install locally

Double-click the generated `.streamDeckPlugin` package, or run:

```powershell
streamdeck install .\dist\pl.sq8msx.ftx1control.streamDeckPlugin
```

In Stream Deck, open the FTX1Control category and add **Radio Command** or **Encoder Override**.

## Configure

The default server is `ws://127.0.0.1:18765/radio`. Each action's Property Inspector can change the shared server address. If FTX1Control uses a different port, enter the complete WebSocket URL without credentials.

For Radio Command, select the command. A new action has no command selected; choosing **Set TX Power** starts with 25 W:

 - **Set TX Power**: choose one of the preset power values and optionally set a custom display name.
 - **Swap MAIN/SUB**: send one swap request on each press.
 - **Toggle TRX Side**: switch the transmit side between MAIN and SUB; the key shows the radio-confirmed side, or `-` when unknown. The radio must not be transmitting.
 - **SPLIT**: select **Toggle**, **ON**, or **OFF**. The key icon reflects the last radio-confirmed SPLIT state.
 - **Auto DNF**: toggle digital notch filtering; the key shows the radio-confirmed ON/OFF state or `-` when unknown.
 - **MIC EQ**: toggle the global parametric microphone equalizer; the key shows its confirmed ON/OFF state or `-` when unknown.

For Encoder Override:

1. Select an encoder function discovered from FTX1Control.
2. Optionally set a display name.
3. Enable or disable current-value display. The discovered parameter metadata links each function to its value and optional unit in the radio state. Numeric and text values are displayed as provided by FTX1Control. NB, DNR and PROC display OFF when their formatted value is 0 or 0%. All encoder values use the same font size, reduced when needed to fit. Pinned Frequency Selection shows the selected pin's callsign or, when absent, its MHz display value; when no pin is selected or the list is empty, only PINS is shown.

The encoder list is discovered from FTX1Control; use **Refresh available functions** to refresh availability. A cached list can be shown while disconnected.
When available, **AGC** (`agc.mode`) displays the radio-confirmed AGC mode (OFF, FAST, MID, SLOW or AUTO), including while the override is inactive. The current-value display setting applies as for other encoder functions.
**AMC LEVEL** (`amc.level`) shows the confirmed global AMC output level (1–100), including while the override is inactive. Zero is not an OFF state.
**CLAR MODE** (`clar.mode`) and **CLAR OFFSET** (`clar.offset`) show the confirmed values for the selected MAIN/SUB side, including while inactive. Offset is signed in Hz, with zero shown as `0 Hz`.

Values come from FTX1Control, not from plugin-predicted encoder changes. RF gain and squelch are displayed as rounded percentages using the discovered presentation range and direction. When a displayed value is unavailable or invalid, the key shows “-” in its value position; connection and availability details remain visible in the Property Inspector rather than as small text on the key. Hiding current-value display still hides the value placeholder. The application represents NB/DNR OFF as level 0 and does not retain a previous level. RF gain and squelch readings start unknown and are updated by CAT readings or reports; an encoder change may be published before the CAT write completes and invalidated if it fails.

Radio Command keys use a blue gradient, with a distinct blue for radio-confirmed enabled toggles. Encoder Override keys use navy, changing to amber for the confirmed active override and back to navy when it ends. Function labels use accent colors; values and units are white. Errors, disconnection and unavailable data take precedence with muted or error colors.

Pressing the key sends a command once the initial radio snapshot has been received. Successful commands do not show a confirmation overlay; errors still show an alert. The key state is updated from FTX1Control state notifications and snapshot responses, not optimistically. The optional display name is drawn on the key; Stream Deck's own title remains independent.

## Diagnostics

The Property Inspector shows the WebSocket and radio connection statuses, protocol version, last command, last response and last error. Commands include request IDs; the response and error include the corresponding ID and server error code where available. Heartbeats are not logged.

SDK logs are stored in the plugin's `logs` directory, for example on Windows:
`%APPDATA%\Elgato\StreamDeck\Plugins\pl.sq8msx.ftx1control.sdPlugin\logs\pl.sq8msx.ftx1control.0.log`.
Stream Deck process logs are in `%APPDATA%\Elgato\StreamDeck\logs\`.

To verify manually, connect FTX1Control and the radio, select an action and confirm both statuses and protocol version in the inspector. Select a power value and a custom name; navigate away and back to verify both persist. Confirm the desired value is within the radio's current limit before pressing the key. Check that the radio confirms the value and the inspector records a matching `command.result`. Repeat with an available encoder function and check that its override becomes active and later expires. Check the last error and logs if an alert appears.

## Tests

The Jest suite covers per-instance inspector settings, action rendering and dispatch, all preset powers and encoder IDs, shared state, and protocol responses using a simulated WebSocket server.

No physical radio or Stream Deck is required for automated tests.
