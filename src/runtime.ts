import { FtxTransport } from "./transport";
import { SharedRadioState } from "./state";
import { EncoderFunction } from "./protocol";

export const radioState = new SharedRadioState();
export let diagnosticsChanged: () => void = () => {};
export let capabilitiesChanged: (functions: EncoderFunction[]) => void | Promise<void> = () => {};
export function setRuntimeHandlers(handlers: {
  diagnostics: () => void;
  capabilities: (functions: EncoderFunction[]) => void | Promise<void>;
}): void {
  diagnosticsChanged = handlers.diagnostics;
  capabilitiesChanged = handlers.capabilities;
}
export const transport = new FtxTransport(radioState, {
  onEncoderFunctions: (functions) => capabilitiesChanged(functions),
  onDiagnostics: () => diagnosticsChanged()
});
