export const PROTOCOL_VERSION = "1.0";
export const DEFAULT_SERVER_URL = "ws://127.0.0.1:18765/radio";

export type RadioState = Record<string, unknown> & {
  radioConnected: boolean;
  txPowerWatts: number | null;
  maxTxPowerWatts: number | null;
  split?: boolean;
  transmitSide?: "MAIN" | "SUB" | null;
  dnfEnabled?: boolean | null;
  microphoneEqualizerEnabled?: boolean | null;
  amcLevel?: number | null;
  agcMode?: "OFF" | "FAST" | "MID" | "SLOW" | "AUTO" | null;
  clarMode?: "OFF" | "RX" | "TX" | "RX/TX" | null;
  clarOffsetHz?: number | null;
  encoder?: {
    overrideActive: boolean;
    overrideFunction: string | null;
    overrideTimeoutSeconds?: number;
  };
};

export type EncoderFunction = {
  id: string;
  name: string;
  category?: string;
  available: boolean;
  parameter?: string | null;
  shortName?: string | null;
  unit?: string | null;
  enabledParameter?: string | null;
  secondaryParameter?: string | null;
  presentation?: {
    format: string;
    rawMinimum: number;
    rawMaximum: number;
    direction: string;
    unit: string | null;
  } | null;
};

const encoderNames: Record<string, string> = {
  "tx.power": "RF POWER",
  "main.volume": "VOL MAIN",
  "sub.volume": "VOL SUB",
  "main.rfGain": "RF MAIN",
  "sub.rfGain": "RF SUB",
  "main.squelch": "SQL MAIN",
  "sub.squelch": "SQL SUB",
  "nb.level": "NR",
  "dnr.level": "DNR",
  "agc.mode": "AGC",
  dLevel: "D-LEVEL",
  "pinnedFrequency.select": "PINS"
};

export function encoderDisplayName(info: EncoderFunction): string {
  if (info.id === "main.volume" || info.id === "sub.volume") return encoderNames[info.id];
  return info.shortName
    || (Object.prototype.hasOwnProperty.call(encoderNames, info.id) ? encoderNames[info.id] : undefined)
    || info.name || info.id;
}

export function stateValue(state: RadioState | null, path: string | null | undefined): unknown {
  if (!state || !path) return undefined;
  return path.split(".").reduce<unknown>((value, segment) =>
    value && typeof value === "object" && Object.prototype.hasOwnProperty.call(value, segment)
      ? (value as Record<string, unknown>)[segment] : undefined, state);
}

const percentFunctions = new Set(["main.rfGain", "sub.rfGain", "main.squelch", "sub.squelch"]);

export function encoderValue(info: EncoderFunction | undefined, raw: unknown): string | undefined {
  if (!info) return undefined;
  if (info.id === "amc.level" && (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1 || raw > 100)) return undefined;
  if (info.id === "agc.mode" && (typeof raw !== "string" || !["OFF", "FAST", "MID", "SLOW", "AUTO"].includes(raw))) return undefined;
  if (info.id === "clar.mode" && (typeof raw !== "string" || !["OFF", "RX", "TX", "RX/TX"].includes(raw))) return undefined;
  if (info.id === "clar.offset") {
    if (typeof raw !== "number" || !Number.isInteger(raw) || Math.abs(raw) > 9999) return undefined;
    return `${raw > 0 ? "+" : ""}${raw} Hz`;
  }
  if (typeof raw === "string") return info.presentation == null ? raw.trim() || undefined : undefined;
  if (typeof raw !== "boolean" && (typeof raw !== "number" || !Number.isFinite(raw))) return undefined;
  const presentation = info.presentation;
  if (!presentation && percentFunctions.has(info.id)) return undefined;
  if (presentation) {
    if (presentation.format !== "percent" || typeof raw !== "number" ||
        !Number.isFinite(presentation.rawMinimum) || !Number.isFinite(presentation.rawMaximum) ||
        presentation.rawMaximum <= presentation.rawMinimum ||
        (presentation.direction !== "ascending" && presentation.direction !== "descending") ||
        raw < presentation.rawMinimum || raw > presentation.rawMaximum) return undefined;
    const fraction = (raw - presentation.rawMinimum) / (presentation.rawMaximum - presentation.rawMinimum);
    return `${Math.round((presentation.direction === "descending" ? 1 - fraction : fraction) * 100)}%`;
  }
  const unit = info.unit === undefined && info.parameter === "txPowerWatts" ? "W" : info.unit;
  const value = info.id === "dLevel" && typeof raw === "number" ? raw.toFixed(1) : raw;
  return `${value}${unit ? ` ${unit}` : ""}`;
}

export function encoderShowsUnknown(id: string | undefined, info: EncoderFunction | undefined): boolean {
  return (!!id && percentFunctions.has(id)) || info?.presentation?.format === "percent";
}

export type ProtocolEnvelope = Record<string, unknown> & {
  type: string;
  protocolVersion?: string;
  requestId?: string | null;
};
