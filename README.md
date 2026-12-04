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

For Radio Command, select the command:

 - **Set TX Power**: choose one of the preset power values and optionally set a custom display name.
 - **Swap MAIN/SUB**: send one swap request on each press.
 - **SPLIT**: select **Toggle**, **ON**, or **OFF**. The key icon reflects the last radio-confirmed SPLIT state.

For Encoder Override:

1. Select an encoder function discovered from FTX1Control.
2. Optionally set a display name.
3. Enable or disable current-value display. Protocol 1.0 exposes a current value only for transmit power; other encoder parameter values are not available.

The encoder list is discovered from FTX1Control; use **Refresh available functions** to refresh availability. A cached list can be shown while disconnected.

Pressing the key sends a command once the initial radio snapshot has been received. Power commands show success only after the server confirms the requested value. The key state is updated from FTX1Control state notifications and snapshot responses, not optimistically. The optional display name is drawn on the key; Stream Deck's own title remains independent.

## Diagnostics

The Property Inspector shows the WebSocket and radio connection statuses, protocol version, last command, last response and last error. Commands include request IDs; the response and error include the corresponding ID and server error code where available. Heartbeats are not logged.

SDK logs are stored in the plugin's `logs` directory, for example on Windows:
`%APPDATA%\Elgato\StreamDeck\Plugins\pl.sq8msx.ftx1control.sdPlugin\logs\pl.sq8msx.ftx1control.0.log`.
Stream Deck process logs are in `%APPDATA%\Elgato\StreamDeck\logs\`.

To verify manually, connect FTX1Control and the radio, select an action and confirm both statuses and protocol version in the inspector. Select a power value and a custom name; navigate away and back to verify both persist. Confirm the desired value is within the radio's current limit before pressing the key. Check that the radio confirms the value and the inspector records a matching `command.result`. Repeat with an available encoder function and check that its override becomes active and later expires. Check the last error and logs if an alert appears.

## Tests

The Jest suite covers per-instance inspector settings, action rendering and dispatch, all preset powers and encoder IDs, shared state, and protocol responses using a simulated WebSocket server.

No physical radio or Stream Deck is required for automated tests.
