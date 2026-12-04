import { EncoderFunction, RadioState } from "./protocol";

export class SharedRadioState {
  private snapshot: RadioState | null = null;
  private applicationConnected = false;
  private synchronized = false;
  private encoderFunctions: EncoderFunction[] = [];
  private listeners = new Set<(state: RadioState | null) => void>();

  isApplicationConnected(): boolean { return this.applicationConnected; }
  isSynchronized(): boolean { return this.synchronized; }
  getSnapshot(): RadioState | null { return this.snapshot ? { ...this.snapshot, encoder: this.snapshot.encoder ? { ...this.snapshot.encoder } : undefined } : null; }
  getEncoderFunctions(): EncoderFunction[] { return [...this.encoderFunctions]; }

  setApplicationConnected(value: boolean): void {
    this.applicationConnected = value;
    if (!value) this.synchronized = false;
    this.emit();
  }

  applyFullState(data: unknown): void {
    if (!data || typeof data !== "object") return;
    const d = data as Partial<RadioState>;
    if (typeof d.radioConnected !== "boolean") return;
    this.snapshot = {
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
    if (!this.snapshot || !data || typeof data !== "object") return;
    const d = data as Partial<RadioState>;
    if (typeof d.radioConnected === "boolean") this.snapshot.radioConnected = d.radioConnected;
    if ("txPowerWatts" in d) this.snapshot.txPowerWatts = typeof d.txPowerWatts === "number" ? d.txPowerWatts : null;
    if ("maxTxPowerWatts" in d) this.snapshot.maxTxPowerWatts = typeof d.maxTxPowerWatts === "number" ? d.maxTxPowerWatts : null;
    if (typeof d.split === "boolean") this.snapshot.split = d.split;
    if (d.encoder && typeof d.encoder === "object") this.snapshot.encoder = { ...this.snapshot.encoder, ...d.encoder };
    this.emit();
  }

  setEncoderFunctions(functions: EncoderFunction[]): void {
    this.encoderFunctions = functions;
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
    this.emit();
  }

  private emit(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) listener(snapshot);
  }
}
