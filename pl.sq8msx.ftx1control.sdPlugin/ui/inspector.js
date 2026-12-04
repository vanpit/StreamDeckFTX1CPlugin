(() => {
  const radio = document.body.dataset.action === "radio";
  const byId = (id) => document.getElementById(id);
  const diagnostic = byId("diagnostics");
  diagnostic.innerHTML = `<label>WebSocket address <input id="serverUrl"></label>
    <button id="saveServer" type="button">Save and reconnect</button>
    <dl><dt>WebSocket connection status</dt><dd id="websocketStatus">unknown</dd>
    <dt>Radio connection status</dt><dd id="radioStatus">unknown</dd>
    <dt>Protocol version</dt><dd id="protocolVersion">unknown</dd>
    <dt>Last command</dt><dd id="lastCommand">none</dd>
    <dt>Last response</dt><dd id="lastResponse">none</dd>
    <dt>Last error</dt><dd id="lastError">none</dd></dl>`;
  let socket, actionInfo, inspectorUuid, settings = {}, capabilities = [];
  const settingIds = radio ? ["function", "value", "displayName"] : ["function", "displayName", "showValue"];
  for (const id of settingIds) byId(id).disabled = true;

  function send(event, payload) {
    socket.send(JSON.stringify({ event, action: actionInfo.action, context: inspectorUuid, payload }));
  }
  function renderSettings() {
    byId("displayName").value = settings.displayName || "";
    if (radio) {
      byId("function").value = settings.function || "tx.power.set";
      const value = String(settings.value ?? 25);
      const select = byId("value");
      if (![...select.options].some(option => option.value === value)) select.add(new Option(`${value} W`, value));
      select.value = value;
    } else {
      byId("showValue").checked = settings.showValue !== false;
      renderFunctions();
    }
  }
  function renderFunctions() {
    const select = byId("function");
    select.replaceChildren(new Option("Select a function", ""));
    for (const item of capabilities) select.add(new Option(item.name + (item.available ? "" : " (unavailable)"), item.id));
    if (settings.function && !capabilities.some(item => item.id === settings.function)) {
      select.add(new Option(settings.function + " (not discovered)", settings.function));
    }
    select.value = settings.function || "";
  }
  function save() {
    settings = { ...settings, function: byId("function").value, displayName: byId("displayName").value };
    if (radio) settings.value = Number(byId("value").value);
    else settings.showValue = byId("showValue").checked;
    send("setSettings", settings);
  }
  window.connectElgatoStreamDeckSocket = (port, uuid, registerEvent, info, rawActionInfo) => {
    actionInfo = JSON.parse(rawActionInfo);
    inspectorUuid = uuid;
    settings = { ...(actionInfo.payload?.settings || {}) };
    renderSettings();
    socket = new WebSocket("ws://127.0.0.1:" + port);
    socket.onopen = () => {
      socket.send(JSON.stringify({ event: registerEvent, uuid }));
      send("getSettings");
      send("sendToPlugin", { event: "get-config" });
    };
    socket.onmessage = (e) => {
      const message = JSON.parse(e.data);
      if (message.event === "didReceiveSettings") {
        settings = { ...message.payload.settings };
        if (radio && (settings.function === undefined || settings.value === undefined)) {
          settings.function = settings.function ?? "tx.power.set";
          settings.value = settings.value ?? 25;
          send("setSettings", settings);
        }
        renderSettings();
        for (const id of settingIds) byId(id).disabled = false;
      }
      if (message.event === "sendToPropertyInspector" && message.payload?.event === "config") {
        const config = message.payload, diagnostics = config.diagnostics || {};
        if (document.activeElement !== byId("serverUrl")) byId("serverUrl").value = config.serverUrl;
        byId("websocketStatus").textContent = diagnostics.websocket || "unknown";
        byId("radioStatus").textContent = config.radioConnected === null ? "unknown" : config.radioConnected ? "connected" : "disconnected";
        for (const id of ["protocolVersion", "lastCommand", "lastResponse", "lastError"]) byId(id).textContent = diagnostics[id] || (id === "protocolVersion" ? "unknown" : "none");
        if (!radio) {
          capabilities = config.encoderFunctions || [];
          byId("stale").textContent = config.stale ? "Cached list may be outdated; waiting for FTX1Control." : "";
          renderFunctions();
        }
      }
    };
  };
  for (const id of settingIds) byId(id).onchange = save;
  if (!radio) byId("refreshFunctions").onclick = () => send("sendToPlugin", { event: "refresh-encoder-functions" });
  byId("saveServer").onclick = () => send("sendToPlugin", { event: "set-server-url", serverUrl: byId("serverUrl").value.trim() });
})();
