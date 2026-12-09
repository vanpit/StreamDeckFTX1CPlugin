import WebSocket from "ws";
import streamDeck from "@elgato/streamdeck";
import { DEFAULT_SERVER_URL, EncoderFunction, PROTOCOL_VERSION, ProtocolEnvelope, stateValue } from "./protocol";
import { SharedRadioState } from "./state";

type Diagnostics = {
  websocket: string;
  protocolVersion: string;
  lastCommand: string;
  lastResponse: string;
  lastError: string;
};

export type TransportHandlers = {
  onEncoderFunctions?: (functions: EncoderFunction[]) => void | Promise<void>;
  onDiagnostics?: () => void;
};

type Pending = { resolve: (message: ProtocolEnvelope) => void; reject: (error: Error) => void; timer: NodeJS.Timeout; type: string; fields: Record<string, unknown> };

export function errorText(error: unknown): string {
  return error instanceof Error ? error.stack || error.message : String(error);
}

function safeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.username = "";
    parsed.password = "";
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return "(invalid URL)";
  }
}

export class FtxTransport {
  private socket: WebSocket | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private handshakeTimer: NodeJS.Timeout | null = null;
  private requestSequence = 0;
  private pending = new Map<string, Pending>();
  private explicitlyStopped = false;
  private reconnectDelay = 2000;
  private url = DEFAULT_SERVER_URL;
  private acknowledged = false;
  private discoverySequence = 0;
  private diagnostics: Diagnostics = { websocket: "disconnected", protocolVersion: "unknown", lastCommand: "", lastResponse: "", lastError: "" };

  constructor(private state: SharedRadioState, private handlers: TransportHandlers = {}) {}

  getDiagnostics(): Diagnostics { return { ...this.diagnostics }; }

  connect(url = DEFAULT_SERVER_URL): void {
    if (this.socket && this.url === url && !this.explicitlyStopped) return;
    this.explicitlyStopped = false;
    this.url = url;
    this.clearTimers();
    const old = this.socket;
    this.socket = null;
    if (old) old.terminate();
    this.disconnectPending("Connection replaced");
    this.acknowledged = false;
    this.state.setApplicationConnected(false);
    this.state.clearOnDisconnect();
    this.update({ websocket: "connecting", protocolVersion: "unknown" });
    streamDeck.logger.info(`Connecting to FTX1Control: ${safeUrl(url)}`);
    let socket: WebSocket;
    try {
      const endpoint = new URL(url);
      if (!["ws:", "wss:"].includes(endpoint.protocol) || endpoint.username || endpoint.password) throw new Error("Address must use ws/wss without credentials");
      socket = new WebSocket(url, { handshakeTimeout: 8000 });
    } catch (error) {
      this.recordError(`Invalid WebSocket address ${safeUrl(url)}: ${error instanceof Error ? error.name : "Error"}`);
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    socket.on("open", () => {
      if (this.socket !== socket) return;
      streamDeck.logger.info(`WebSocket connected: ${safeUrl(url)}`);
      this.update({ websocket: "connected" });
      this.state.setApplicationConnected(true);
      this.send({ type: "hello", protocolVersion: PROTOCOL_VERSION, client: { name: "Elgato Stream Deck FTX1Control plugin", version: "1.0.0" } });
      this.handshakeTimer = setTimeout(() => {
        this.recordError("FTX1Control handshake or initial state timed out");
        socket.terminate();
      }, 8000);
      this.startHeartbeat();
    });
    socket.on("message", (raw) => { if (this.socket === socket) this.onMessage(raw.toString()); });
    socket.on("close", (code, reason) => {
      if (this.socket !== socket) return;
      this.socket = null;
      streamDeck.logger.warn(`WebSocket disconnected: code=${code} reason=${reason.toString()}`);
      this.clearTimers();
      this.acknowledged = false;
      this.state.setApplicationConnected(false);
      this.state.clearOnDisconnect();
      this.disconnectPending("FTX1Control disconnected");
      this.update({ websocket: "disconnected", protocolVersion: "unknown" });
      this.scheduleReconnect();
    });
    socket.on("error", (error) => {
      if (this.socket === socket) this.recordError(`WebSocket error: ${errorText(error).split(url).join(safeUrl(url))}`);
    });
  }

  stop(): void {
    this.explicitlyStopped = true;
    this.clearTimers();
    const socket = this.socket;
    this.socket = null;
    if (socket) socket.terminate();
    this.disconnectPending("Transport stopped");
    this.acknowledged = false;
    this.state.setApplicationConnected(false);
    this.state.clearOnDisconnect();
    this.update({ websocket: "disconnected", protocolVersion: "unknown" });
  }

  request(type: string, fields: Record<string, unknown> = {}, timeoutMs = 8000): Promise<ProtocolEnvelope> {
    const requestId = `ftx-${Date.now()}-${++this.requestSequence}`;
    return new Promise((resolve, reject) => {
      if (type === "command" && (!this.acknowledged || !this.state.isSynchronized())) {
        reject(new Error("FTX1Control is not synchronized with the radio state"));
        return;
      }
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        const error = new Error(`Request ${requestId} (${type}) timed out`);
        if (type !== "ping") this.recordError(error.message);
        reject(error);
      }, timeoutMs);
      this.pending.set(requestId, { resolve, reject, timer, type, fields });
      try {
        this.send({ type, protocolVersion: PROTOCOL_VERSION, requestId, ...fields });
      } catch (error) {
        this.pending.delete(requestId);
        clearTimeout(timer);
        reject(error);
      }
    });
  }

  async discoverEncoderFunctions(): Promise<void> {
    const sequence = ++this.discoverySequence;
    try {
      const response = await this.request("get.encoderFunctions");
      if (sequence !== this.discoverySequence) return;
      const data = response.data;
      if (!data || typeof data !== "object" || !("functions" in data) || !Array.isArray(data.functions)) {
        throw new Error("Invalid get.encoderFunctions response: data.functions must be an array");
      }
      const functions: EncoderFunction[] = data.functions.map((item: unknown) => {
        if (!item || typeof item !== "object" || !("id" in item) || typeof item.id !== "string" ||
            !("name" in item) || typeof item.name !== "string" || !("available" in item) || typeof item.available !== "boolean") {
          throw new Error("Invalid encoder capability entry");
        }
        for (const field of ["parameter", "shortName", "unit", "enabledParameter", "secondaryParameter"] as const) {
          const value = (item as Record<string, unknown>)[field];
          if (value !== undefined && value !== null && typeof value !== "string") {
            throw new Error(`Invalid encoder capability ${field}`);
          }
        }
        const presentation = (item as Record<string, unknown>).presentation;
        if (presentation !== undefined && presentation !== null) {
          if (typeof presentation !== "object" || Array.isArray(presentation) ||
              !("format" in presentation) || typeof presentation.format !== "string") {
            throw new Error("Invalid encoder capability presentation");
          }
          if (presentation.format === "percent") {
            const p = presentation as Record<string, unknown>;
            if (typeof p.rawMinimum !== "number" || !Number.isFinite(p.rawMinimum) ||
                typeof p.rawMaximum !== "number" || !Number.isFinite(p.rawMaximum) ||
                p.rawMaximum <= p.rawMinimum || (p.direction !== "ascending" && p.direction !== "descending") ||
                p.unit !== "%") throw new Error("Invalid percent presentation metadata");
          }
        }
        return item as EncoderFunction;
      });
      streamDeck.logger.info(`Capability Discovery: ${JSON.stringify(functions)}`);
      this.state.setEncoderFunctions(functions);
      await this.handlers.onEncoderFunctions?.(functions);
    } catch (error) {
      if (sequence === this.discoverySequence) this.state.setEncoderFunctions(this.state.getEncoderFunctions(), false);
      this.recordError(`Capability Discovery failed: ${errorText(error)}`);
    }
  }

  private onMessage(text: string): void {
    let message: ProtocolEnvelope;
    try {
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !("type" in parsed) || typeof parsed.type !== "string") throw new Error("Expected a JSON message object with type");
      message = parsed as ProtocolEnvelope;
    } catch (error) {
      this.recordError(`Malformed server JSON: ${errorText(error)}`);
      return;
    }
    if (message.type !== "pong") {
      streamDeck.logger.info(`WebSocket received: ${text}`);
      if (message.type === "response" || message.type === "command.result") this.update({ lastResponse: text });
    }
    if (message.protocolVersion !== PROTOCOL_VERSION) {
      this.recordError(`Unsupported protocol version: ${String(message.protocolVersion)}`);
      this.socket?.close();
      return;
    }
    if (message.success === false) {
      const error = message.error;
      const detail = error && typeof error === "object" && "code" in error && "message" in error
        ? `${String(error.code)}: ${String(error.message)}` : "Invalid server error response";
      this.recordError(`Server request ${String(message.requestId)}: ${detail}`);
    }
    switch (message.type) {
      case "hello.ack":
        this.acknowledged = true;
        this.reconnectDelay = 2000;
        this.update({ protocolVersion: message.protocolVersion });
        void this.discoverEncoderFunctions();
        break;
      case "state":
        const previousFullConnection = this.state.getSnapshot()?.radioConnected;
        this.state.applyFullState(message.data);
        if (previousFullConnection !== undefined && previousFullConnection !== this.state.getSnapshot()?.radioConnected) {
          void this.discoverEncoderFunctions();
        }
        if (this.acknowledged && this.state.isSynchronized() && this.handshakeTimer) {
          clearTimeout(this.handshakeTimer);
          this.handshakeTimer = null;
        }
        break;
      case "state.changed":
        const previousState = this.state.getSnapshot();
        this.state.applyChanged(message.data);
        const nextState = this.state.getSnapshot();
        const hasValue = (value: unknown) => typeof value === "boolean" ||
          (typeof value === "number" && Number.isFinite(value)) ||
          (typeof value === "string" && value.trim().length > 0);
        if (previousState?.radioConnected !== nextState?.radioConnected ||
            (previousState && nextState && this.state.getEncoderFunctions().some((info) =>
              !!info.parameter && hasValue(stateValue(previousState, info.parameter)) !== hasValue(stateValue(nextState, info.parameter))))) {
          void this.discoverEncoderFunctions();
        }
        break;
    }
    if (typeof message.requestId !== "string") return;
    const pending = this.pending.get(message.requestId);
    if (!pending) return;
    const data = message.data;
    if (message.type === "response" && message.success === true && data && typeof data === "object" && "status" in data && data.status === "accepted") return;
    if (message.type !== "response" && message.type !== "command.result" && message.type !== "pong") return;
    this.pending.delete(message.requestId);
    clearTimeout(pending.timer);
    if (message.success === false) {
      const error = message.error;
      const detail = error && typeof error === "object" && "code" in error && "message" in error
        ? `${String(error.code)}: ${String(error.message)}` : "Invalid server error response";
      pending.reject(new Error(`Request ${message.requestId}: ${detail}`));
    } else if (message.type !== "pong" && message.success !== true) {
      pending.reject(new Error(`Request ${message.requestId}: invalid response success field`));
    } else if (pending.fields.command === "tx.power.set" &&
        (message.type !== "command.result" || !data || typeof data !== "object" || !("txPowerWatts" in data) || data.txPowerWatts !== pending.fields.value)) {
      const error = new Error(`Request ${message.requestId}: invalid or unconfirmed TX power result`);
      this.recordError(error.message);
      pending.reject(error);
    } else if (pending.fields.command === "encoder.override.set" &&
        (message.type !== "response" || !data || typeof data !== "object" || !("status" in data) ||
          (data.status !== "cleared" && (data.status !== "active" || !("function" in data) || data.function !== pending.fields.value)))) {
      const error = new Error(`Request ${message.requestId}: invalid encoder override response`);
      this.recordError(error.message);
      pending.reject(error);
    } else if ((pending.fields.command === "split.set" || pending.fields.command === "split.toggle") &&
        (message.type !== "command.result" || !data || typeof data !== "object" || !("split" in data) || typeof data.split !== "boolean" ||
          (pending.fields.command === "split.set" && data.split !== pending.fields.value))) {
      const error = new Error(`Request ${message.requestId}: invalid or unconfirmed SPLIT result`);
      this.recordError(error.message);
      pending.reject(error);
    } else if (pending.fields.command === "vfo.swap" &&
        (message.type !== "command.result" || !data || typeof data !== "object" || !("mainSubSwapped" in data) || data.mainSubSwapped !== true)) {
      const error = new Error(`Request ${message.requestId}: invalid or unconfirmed MAIN/SUB swap result`);
      this.recordError(error.message);
      pending.reject(error);
    } else {
      if (pending.type === "get.state" && message.type === "response") {
        const previousConnection = this.state.getSnapshot()?.radioConnected;
        this.state.applyFullState(data);
        if (previousConnection !== undefined && previousConnection !== this.state.getSnapshot()?.radioConnected) {
          void this.discoverEncoderFunctions();
        }
      }
      pending.resolve(message);
    }
  }

  private send(message: ProtocolEnvelope): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) throw new Error("FTX1Control WebSocket is not connected");
    const json = JSON.stringify(message);
    if (message.type !== "ping") {
      streamDeck.logger.info(`WebSocket sending: ${json}`);
      if (message.type === "command") this.update({ lastCommand: json });
    }
    this.socket.send(json);
  }

  private startHeartbeat(): void {
    this.heartbeatTimer = setInterval(() => {
      void this.request("ping", {}, 4000).catch((error: unknown) => {
        this.recordError(`Heartbeat failed: ${errorText(error)}`);
        this.socket?.terminate();
      });
    }, 15000);
  }

  private disconnectPending(reason: string): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(new Error(`Request ${id}: ${reason}`));
    }
    this.pending.clear();
  }

  private clearTimers(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.handshakeTimer) clearTimeout(this.handshakeTimer);
    this.reconnectTimer = null;
    this.heartbeatTimer = null;
    this.handshakeTimer = null;
  }

  private scheduleReconnect(): void {
    if (!this.explicitlyStopped) {
      const delay = this.reconnectDelay;
      this.reconnectDelay = Math.min(delay * 2, 30000);
      this.reconnectTimer = setTimeout(() => this.connect(this.url), delay);
    }
  }

  recordError(message: string): void {
    streamDeck.logger.warn(message);
    this.update({ lastError: message });
  }

  private update(patch: Partial<Diagnostics>): void {
    Object.assign(this.diagnostics, patch);
    this.handlers.onDiagnostics?.();
  }
}
