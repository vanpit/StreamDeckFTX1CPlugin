function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[char] || char));
}

function textWidth(text: string, fontSize: number): number {
  return Array.from(text).reduce((width, char) => {
    if (/\s/.test(char)) return width + 0.35;
    if (/[MW@%mw]/.test(char)) return width + 0.9;
    if (/[ilI.,!:;'|\-]/.test(char)) return width + 0.4;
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

export function powerSvg(value: number | null, options: { active: boolean; unavailable: boolean; connected: boolean; radioConnected: boolean; error: boolean; name?: string }): string {
  const border = options.error ? "#d94a4a" : !options.connected || !options.radioConnected ? "#7a7f87" : options.active ? "#38c978" : "#3a3f46";
  const accent = value === 100 ? "#f08a24" : "#dce3ea";
  const status = !options.connected ? "APP OFF" : !options.radioConnected ? "RADIO OFF" : options.unavailable ? "UNAVAILABLE" : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">
    <rect width="144" height="144" rx="18" fill="#20242a"/>
    <rect x="5" y="5" width="134" height="134" rx="14" fill="none" stroke="${border}" stroke-width="${options.active ? 7 : 3}"/>
    ${options.name ? `<text x="72" y="38" text-anchor="middle" font-family="Arial,sans-serif" font-size="13" fill="#e8edf3">${escapeXml(options.name)}</text>` : ""}
    <text x="72" y="88" text-anchor="middle" font-family="Arial,sans-serif" font-size="${value !== null && value >= 100 ? 46 : 52}" font-weight="700" fill="${accent}">${value ?? "?"}</text>
    <text x="72" y="112" text-anchor="middle" font-family="Arial,sans-serif" font-size="18" font-weight="700" fill="#bfc7d1">W</text>
    ${status ? `<text x="72" y="17" text-anchor="middle" font-family="Arial,sans-serif" font-size="10" font-weight="700" fill="#d5d9de">${escapeXml(status)}</text>` : ""}
  </svg>`;
}

export function encoderSvg(name: string, options: { active: boolean; unavailable: boolean; connected: boolean; radioConnected: boolean; value?: string; error: boolean }): string {
  const border = options.error ? "#d94a4a" : !options.connected || !options.radioConnected ? "#7a7f87" : options.active ? "#4a91ff" : "#3a3f46";
  const status = !options.connected ? "APP OFF" : !options.radioConnected ? "RADIO OFF" : options.unavailable ? "UNAVAILABLE" : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">
    <rect width="144" height="144" rx="18" fill="#20242a"/>
    <rect x="5" y="5" width="134" height="134" rx="14" fill="none" stroke="${border}" stroke-width="${options.active ? 7 : 3}"/>
    ${encoderName(name, !!options.value)}
    ${options.value ? `<text x="72" y="108" text-anchor="middle" font-family="Arial,sans-serif" font-size="24" font-weight="700" fill="#8bbcff">${escapeXml(options.value)}</text>` : ""}
    ${status ? `<text x="72" y="17" text-anchor="middle" font-family="Arial,sans-serif" font-size="10" font-weight="700" fill="#d5d9de">${escapeXml(status)}</text>` : ""}
  </svg>`;
}
