import sharp from "sharp";
import { encoderSvg, filterToggleSvg, powerSvg, splitSvg, swapMainSubSvg } from "../src/graphics";

const connected = { active: false, unavailable: false, connected: true, radioConnected: true, error: false };

function nameLines(svg: string): { text: string; size: number; y: number }[] {
  return [...svg.matchAll(/<text x="72" y="([\d.]+)"[^>]*font-size="([\d.]+)"[^>]*fill="#e8edf3">([^<]*)<\/text>/g)]
    .map((match) => ({ y: Number(match[1]), size: Number(match[2]), text: match[3] }));
}

test("short names use a larger font", () => {
  const lines = nameLines(encoderSvg("D-LEVEL", connected));
  expect(lines).toHaveLength(1);
  expect(lines[0].size).toBeGreaterThan(15);
});

test("MAIN/SUB swap icon uses opposing arrows and distinct labels", () => {
  const svg = swapMainSubSvg();
  expect(svg).toContain(">MAIN</text>");
  expect(svg).toContain(">SUB</text>");
  expect(svg).toContain("M66 52H79");
  expect(svg).toContain("M79 96H66");
});

test("SPLIT icons distinguish OFF and ON", () => {
  const off = splitSvg(false, { connected: true, radioConnected: true });
  const on = splitSvg(true, { connected: true, radioConnected: true });
  expect(off).toContain(">OFF</text>");
  expect(on).toContain(">ON</text>");
  expect(on).toContain('stroke="#38c978"');
});

test("unknown power, encoder, and SPLIT values use a hyphen without top status text", () => {
  const power = powerSvg(null, { active: false, unavailable: false, connected: false, radioConnected: false, error: false });
  const encoder = encoderSvg("PINS", { ...connected, connected: false, radioConnected: false });
  const split = splitSvg(null, { connected: false, radioConnected: false });
  for (const svg of [power, encoder, split]) {
    expect(svg).toContain(">-</text>");
    expect(svg).not.toMatch(/APP OFF|RADIO OFF|UNAVAILABLE/);
    expect(svg).not.toMatch(/>\?|>—/);
  }
  expect(power).not.toContain(">W</text>");
});

test("long names wrap at words and leave space for the displayed value", () => {
  const svg = encoderSvg("Transmit power", { ...connected, radioConnected: false, value: "25 W" });
  const lines = nameLines(svg);
  expect(lines.map((line) => line.text)).toEqual(["Transmit", "power"]);
  expect(lines.every((line) => line.size > 15 && line.y >= 24 && line.y <= 78)).toBe(true);
  expect(svg).not.toMatch(/APP OFF|RADIO OFF|UNAVAILABLE/);
  expect(svg).toContain(">25 W</text>");
});

test("long unbroken names wrap without losing text and escape XML", () => {
  const name = "ZażółćGęśląJaźń&VeryLongCustomName";
  const lines = nameLines(encoderSvg(name, connected));
  expect(lines.length).toBeGreaterThan(1);
  expect(lines.map((line) => line.text).join("")).toBe(name.replace("&", "&amp;"));
  expect(lines.every((line) => line.y >= 24 && line.y <= 116)).toBe(true);
});

test("encoder values fit callsigns with prefixes and suffixes and retain the encoder glyph", async () => {
  const svg = encoderSvg("PINS", { ...connected, active: true, value: "EA8/SP8KAF/P" });
  const valueSize = svg.match(/font-size="([\d.]+)"[^>]*fill="#8bbcff"/);
  expect(Number(valueSize?.[1])).toBeLessThan(30);
  expect(svg).toContain(">EA8/SP8KAF/P</text>");
  const { data, info } = await sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const valuePixels: number[] = [];
  for (let y = 78; y < 120; y++) {
    for (let x = 0; x < info.width; x++) {
      const index = (y * info.width + x) * info.channels;
      if (data[index] > 100 && data[index + 2] > 170 && data[index + 2] > data[index] * 1.3) valuePixels.push(x);
    }
  }
  expect(valuePixels.length).toBeGreaterThan(0);
  expect(Math.min(...valuePixels)).toBeGreaterThanOrEqual(10);
  expect(Math.max(...valuePixels)).toBeLessThan(134);
  expect(svg).not.toContain('<circle cx="72" cy="127" r="7"');
  expect(svg).not.toContain("M72 121V127L77 130");
  expect(svg).toContain('stroke="#4a91ff"');
});

test("NOTCH and CONTOUR toggles render the name, Toggle and ON/OFF on separate lines", () => {
  for (const [name, enabled, state] of [["NOTCH", false, "OFF"], ["CNTR", true, "ON"]] as const) {
    const svg = filterToggleSvg(name, enabled, { connected: true, radioConnected: true });
    const lines = [...svg.matchAll(/<text x="72" y="([\d.]+)"[^>]*>([^<]*)<\/text>/g)];
    expect(lines.map((match) => match[2])).toEqual([name, "Toggle", state]);
    expect(lines.map((match) => Number(match[1]))).toEqual([34, 61, 111]);
    expect(svg).toContain(`stroke="${enabled ? "#38c978" : "#3a3f46"}"`);
  }
});

test("CONTOUR frequency and signed level fit independently on separate lines", () => {
  const active = encoderSvg("CNTR", {
    ...connected, active: true, valueLines: ["3200 Hz", "+10 dB"]
  });
  const valueLines = [...active.matchAll(/<text x="72" y="(?:82|118)"[^>]*font-size="([\d.]+)"[^>]*fill="#8bbcff">([^<]+)<\/text>/g)];
  expect(valueLines.map((match) => match[2])).toEqual(["3200 Hz", "+10 dB"]);
  expect(valueLines.every((match) => Number(match[1]) > 24)).toBe(true);
  expect(Number(valueLines[1][1])).toBe(30);
  expect(active).toContain('stroke="#4a91ff"');

  const disabled = encoderSvg("CNTR", { ...connected, disabled: true, value: "OFF" });
  expect(disabled).toContain(">CNTR</text>");
  expect(disabled).toContain(">OFF</text>");
  expect(disabled).not.toContain("3200 Hz");
  expect(disabled).not.toContain("+10 dB");
});

test("empty encoder values show a hyphen and leave the display name above it", () => {
  const svg = encoderSvg("PINS", connected);
  const lines = nameLines(svg);
  expect(lines).toHaveLength(1);
  expect(lines[0].text).toBe("PINS");
  expect(lines[0].y).toBeGreaterThan(50);
  expect(lines[0].y).toBeLessThan(65);
  expect(svg).toContain(">-</text>");
  expect(svg).not.toContain('<circle cx="72" cy="127" r="7"');
  expect(svg).not.toContain("M72 121V127L77 130");
  expect(svg).not.toMatch(/>\?|>—|>NONE|>NaN</);
});

test("encoder current-value display can still be disabled", () => {
  const svg = encoderSvg("PINS", { ...connected, showValue: false });
  expect(svg).not.toContain(">-</text>");
});

test.each(["MAIN volume", "Transmit power", "Digital noise reduction level", "ŻÓŁĆ WĄSKA WARTOŚĆ"])(
  "rendered name stays within button borders: %s",
  async (name) => {
    const svg = encoderSvg(name, connected);
    const { data, info } = await sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const pixels: { x: number; y: number }[] = [];
    for (let y = 0; y < info.height; y++) {
      for (let x = 0; x < info.width; x++) {
        const index = (y * info.width + x) * info.channels;
        if (data[index] > 170 && data[index + 1] > 175 && data[index + 2] > 180) pixels.push({ x, y });
      }
    }
    expect(pixels.length).toBeGreaterThan(0);
    expect(Math.min(...pixels.map((pixel) => pixel.x))).toBeGreaterThanOrEqual(10);
    expect(Math.max(...pixels.map((pixel) => pixel.x))).toBeLessThan(134);
    expect(Math.min(...pixels.map((pixel) => pixel.y))).toBeGreaterThanOrEqual(20);
    expect(Math.max(...pixels.map((pixel) => pixel.y))).toBeLessThan(120);
  }
);
