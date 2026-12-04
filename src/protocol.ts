export const PROTOCOL_VERSION = "1.0";
export const DEFAULT_SERVER_URL = "ws://127.0.0.1:18765/radio";

export type RadioState = {
  radioConnected: boolean;
  txPowerWatts: number | null;
  maxTxPowerWatts: number | null;
  split?: boolean;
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
  parameter?: string;
};

export type ProtocolEnvelope = Record<string, unknown> & {
  type: string;
  protocolVersion?: string;
  requestId?: string | null;
};
