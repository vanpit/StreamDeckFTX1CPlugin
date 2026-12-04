import { EncoderFunction, RadioState } from "./protocol";

export class SharedRadioState {
  private snapshot: RadioState | null = null;
  private applicationConnected = false;
  private synchronized = false;
  private encoderFunctions: EncoderFunction[] = [];
  private encoderFunctionsFresh = false;
  private listeners = new Set<(state: RadioState | null) => void>();

  isApplicationConnected(): boolean { return this.applicationConnected; }
  isSynchronized(): boolean { return this.synchronized; }
  getSnapshot(): RadioState | null { return this.snapshot ? { ...this.snapshot, encoder: this.snapshot.encoder ? { ...this.snapshot.encoder } : undefined } : null; }
  getEncoderFunctions(): EncoderFunction[] { return [...this.encoderFunctions]; }
  hasFreshEncoderFunctions(): boolean { return this.encoderFunctionsFresh; }

  setApplicationConnected(value: boolean): void {
    this.applicationConnected = value;
    if (!value) {
      this.synchronized = false;
      this.encoderFunctionsFresh = false;
    }
    this.emit();
  }

  applyFullState(data: unknown): void {
    if (!data || typeof data !== "object" || Array.isArray(data)) return;
    const d = data as Partial<RadioState>;
    if (typeof d.radioConnected !== "boolean") return;
    if (this.snapshot && d.radioConnected !== this.snapshot.radioConnected) this.encoderFunctionsFresh = false;
    this.snapshot = {
      ...d,
      radioConnected: d.radioConnected,
      txPowerWatts: typeof d.txPowerWatts === "number" ? d.txPowerWatts : null,
      maxTxPowerWatts: typeof d.maxTxPowerWatts === "number" ? d.maxTxPowerWatts : null,
      ...(typeof d.split === "boolean" ? { split: d.split } : {}),
      encoder: d.encoder
    };
    this.synchronized = true;
    this.emit();
  }

  applyChanged(data: unknown): void {
    if (!this.snapshot || !data || typeof data !== "object" || Array.isArray(data)) return;
    const d = data as Partial<RadioState>;
    if (typeof d.radioConnected === "boolean" && d.radioConnected !== this.snapshot.radioConnected) {
      // Do not reuse values from the previous radio connection after reconnect.
      this.encoderFunctionsFresh = false;
      this.snapshot = {
        radioConnected: this.snapshot.radioConnected,
        txPowerWatts: null,
        maxTxPowerWatts: null,
        ...(typeof this.snapshot.split === "boolean" ? { split: this.snapshot.split } : {})
      };
    }
    this.snapshot = { ...this.snapshot, ...d };
    this.emit();
  }

  setEncoderFunctions(functions: EncoderFunction[], fresh = true): void {
    this.encoderFunctions = functions;
    this.encoderFunctionsFresh = fresh;
    this.emit();
  }

  subscribe(listener: (state: RadioState | null) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  clearOnDisconnect(): void {
    this.snapshot = null;
    this.synchronized = false;
    this.encoderFunctionsFresh = false;
    this.emit();
  }

  private emit(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) listener(snapshot);
  }
}
