function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[char] || char));
}

type ButtonStyleOptions = {
  kind: "radio" | "toggle" | "encoder";
  active: boolean;
  connected: boolean;
  radioConnected: boolean;
  unavailable: boolean;
  error: boolean;
};

const palette = {
  radio: ["#216c9c", "#163b59"],
  encoder: ["#70449d", "#34224e"],
  toggleActive: ["#19683f", "#123a29"],
  encoderActive: ["#855208", "#4b300b"],
  unavailable: ["#30353c", "#20242a"],
  error: ["#643333", "#352426"]
} as const;

function buttonFrame(options: ButtonStyleOptions): string {
  const muted = !options.connected || !options.radioConnected || options.unavailable;
  const colors = options.error ? palette.error : muted ? palette.unavailable
    : options.kind === "toggle" && options.active ? palette.toggleActive
      : options.kind === "encoder" ? (options.active ? palette.encoderActive : palette.encoder)
        : palette.radio;
  const border = options.error ? "#d94a4a" : muted ? "#7a7f87"
    : options.active ? (options.kind === "encoder" ? "#e2a543" : "#38c978") : "#3a3f46";
  return `<defs><linearGradient id="background" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="${colors[0]}"/><stop offset="100%" stop-color="${colors[1]}"/>
    </linearGradient></defs>
    <rect width="144" height="144" rx="18" fill="url(#background)"/>
    <rect x="5" y="5" width="134" height="134" rx="14" fill="none" stroke="${border}" stroke-width="${options.active && !muted && !options.error ? 7 : 3}"/>`;
}

function textWidth(text: string, fontSize: number): number {
  return Array.from(text).reduce((width, char) => {
    if (/\s/.test(char)) return width + 0.35;
    if (/[MW@%mw]/.test(char)) return width + 0.9;
    if (/[ilI.,!:;'|\/\-]/.test(char)) return width + 0.4;
    if (/[A-Z0-9]/.test(char)) return width + 0.75;
    if (/[a-z]/.test(char)) return width + 0.6;
    return width + 0.7;
  }, 0) * fontSize;
}

function wrapName(name: string, fontSize: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of name.trim().split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (textWidth(candidate, fontSize) <= 118) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const char of Array.from(word)) {
      if (line && textWidth(line + char, fontSize) > 118) {
        lines.push(line);
        line = "";
      }
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function encoderName(name: string, hasValue: boolean): string {
  const top = 24;
  const bottom = hasValue ? 78 : 116;
  let fontSize = 23;
  let lines = wrapName(name, fontSize);
  while (fontSize > 1 && lines.length * fontSize * 1.15 > bottom - top) {
    fontSize--;
    lines = wrapName(name, fontSize);
  }
  const lineHeight = fontSize * 1.15;
  const height = lines.length * lineHeight;
  const scale = height > bottom - top ? (bottom - top) / height : 1;
  const firstBaseline = top + (bottom - top - height * scale) / 2 + fontSize * 0.9 * scale;
  return lines.map((line, index) =>
    `<text x="72" y="${firstBaseline + index * lineHeight * scale}" text-anchor="middle" font-family="Arial,sans-serif" font-size="${fontSize * scale}" font-weight="700" fill="#e8edf3">${escapeXml(line)}</text>`
  ).join("");
}

function fitFontSize(text: string, maxFontSize: number): number {
  return Math.min(maxFontSize, maxFontSize * 118 / Math.max(118, textWidth(text, maxFontSize)));
}

function encoderValueLines(name: string, lines: readonly [string, string], disabled: boolean, active: boolean): string {
  const labelSize = fitFontSize(name, 19);
  const frequencySize = fitFontSize(lines[0], 30);
  const levelSize = fitFontSize(lines[1], 30);
  const valueColor = disabled ? "#d8dce2" : active ? "#f4ede0" : "#e8edf3";
  return `<text x="72" y="34" text-anchor="middle" font-family="Arial,sans-serif" font-size="${labelSize}" font-weight="700" fill="#e8edf3">${escapeXml(name)}</text>
    <text x="72" y="82" text-anchor="middle" font-family="Arial,sans-serif" font-size="${frequencySize}" font-weight="700" fill="${valueColor}">${escapeXml(lines[0])}</text>
    <text x="72" y="118" text-anchor="middle" font-family="Arial,sans-serif" font-size="${levelSize}" font-weight="700" fill="${valueColor}">${escapeXml(lines[1])}</text>`;
}

export function powerSvg(value: number | null, options: { active: boolean; unavailable: boolean; connected: boolean; radioConnected: boolean; error: boolean; name?: string }): string {
  const accent = value === 100 ? "#ffe1b3" : "#e8edf3";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">
    ${buttonFrame({ ...options, kind: "radio", unavailable: options.unavailable || value === null })}
    ${options.name ? `<text x="72" y="38" text-anchor="middle" font-family="Arial,sans-serif" font-size="13" fill="#e8edf3">${escapeXml(options.name)}</text>` : ""}
    <text x="72" y="88" text-anchor="middle" font-family="Arial,sans-serif" font-size="${value !== null && value >= 100 ? 46 : 52}" font-weight="700" fill="${accent}">${value ?? "-"}</text>
    ${value !== null ? `<text x="72" y="112" text-anchor="middle" font-family="Arial,sans-serif" font-size="18" font-weight="700" fill="#e8edf3">W</text>` : ""}
  </svg>`;
}

export function encoderSvg(name: string, options: { active: boolean; unavailable: boolean; connected: boolean; radioConnected: boolean; value?: string; valueLines?: readonly [string, string]; showValue?: boolean; disabled?: boolean; error: boolean; kind?: "radio" | "encoder" }): string {
  const multilineValues = options.showValue === false ? undefined : options.valueLines;
  const displayValue = options.showValue === false ? undefined : options.value?.trim() || "-";
  const unavailable = options.unavailable || (options.showValue !== false && (multilineValues ? multilineValues.includes("-") : displayValue === "-"));
  const frame = buttonFrame({ ...options, kind: options.kind ?? "encoder", unavailable });
  const activeColor = options.active && !unavailable && options.connected && options.radioConnected && !options.error;
  if (multilineValues) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">
    ${frame}
    ${encoderValueLines(name, multilineValues, !!options.disabled, activeColor)}
  </svg>`;
  }
  const maxFontSize = 30;
  const valueFontSize = displayValue ? Math.min(maxFontSize, maxFontSize * 118 / Math.max(118, textWidth(displayValue, maxFontSize))) : maxFontSize;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">
    ${frame}
    ${encoderName(name, !!displayValue)}
    ${displayValue ? `<text x="72" y="108" text-anchor="middle" font-family="Arial,sans-serif" font-size="${valueFontSize}" font-weight="700" fill="${options.disabled ? "#d8dce2" : activeColor ? "#f4ede0" : "#e8edf3"}">${escapeXml(displayValue)}</text>` : ""}
  </svg>`;
}

export function filterToggleSvg(name: string, enabled: boolean | null,
  options: { connected: boolean; radioConnected: boolean }): string {
  const active = enabled === true;
  const accent = "#e8edf3";
  const state = enabled === null ? "-" : active ? "ON" : "OFF";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">
    ${buttonFrame({ ...options, kind: "toggle", active, unavailable: enabled === null, error: false })}
    <text x="72" y="34" text-anchor="middle" font-family="Arial,sans-serif" font-size="20" font-weight="700" fill="#e8edf3">${escapeXml(name)}</text>
    <text x="72" y="61" text-anchor="middle" font-family="Arial,sans-serif" font-size="16" font-weight="700" fill="#e8edf3">Toggle</text>
    <text x="72" y="111" text-anchor="middle" font-family="Arial,sans-serif" font-size="36" font-weight="700" fill="${accent}">${state}</text>
  </svg>`;
}

export function swapMainSubSvg(options: { connected: boolean; radioConnected: boolean }): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">
    ${buttonFrame({ ...options, kind: "radio", active: false, unavailable: false, error: false })}
    <text x="13" y="57" font-family="Arial,sans-serif" font-size="16" font-weight="700" fill="#e8edf3">MAIN</text>
    <text x="131" y="57" text-anchor="end" font-family="Arial,sans-serif" font-size="16" font-weight="700" fill="#e8edf3">SUB</text>
    <path d="M66 52H79M79 52l-7-7M79 52l-7 7" fill="none" stroke="#e8edf3" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="13" y="101" font-family="Arial,sans-serif" font-size="16" font-weight="700" fill="#e8edf3">SUB</text>
    <text x="131" y="101" text-anchor="end" font-family="Arial,sans-serif" font-size="16" font-weight="700" fill="#e8edf3">MAIN</text>
    <path d="M79 96H66M66 96l7-7M66 96l7 7" fill="none" stroke="#e8edf3" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
}

export function splitSvg(split: boolean | null, options: { connected: boolean; radioConnected: boolean }): string {
  const active = split === true;
  const state = split === null ? "-" : active ? "ON" : "OFF";
  const accent = "#e8edf3";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">
    ${buttonFrame({ ...options, kind: "toggle", active, unavailable: split === null, error: false })}
    <text x="72" y="52" text-anchor="middle" font-family="Arial,sans-serif" font-size="22" font-weight="700" fill="#e8edf3">SPLIT</text>
    <text x="72" y="101" text-anchor="middle" font-family="Arial,sans-serif" font-size="42" font-weight="700" fill="${accent}">${state}</text>
    <path d="M38 116H106M38 124H106" fill="none" stroke="${accent}" stroke-width="4" stroke-linecap="round"/>
  </svg>`;
}
