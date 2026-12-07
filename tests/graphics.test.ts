import sharp from "sharp";
import { antennaTuneSvg, encoderSvg, filterToggleSvg, powerSvg, splitSvg, swapMainSubSvg } from "../src/graphics";

const connected = { active: false, unavailable: false, connected: true, radioConnected: true, error: false };

test("button palettes follow action type and prioritize errors, disconnection and unavailable data", () => {
  const radio = powerSvg(25, connected);
  const encoder = encoderSvg("AF", { ...connected, value: "25" });
  const active = encoderSvg("AF", { ...connected, active: true, value: "25" });
  const off = filterToggleSvg("NOTCH", false, connected);
  const on = filterToggleSvg("NOTCH", true, connected);
  for (const [svg, start, end] of [
    [radio, "#216c9c", "#163b59"], [off, "#216c9c", "#163b59"],
    [encoder, "#293F70", "#101B36"], [active, "#855208", "#4b300b"],
    [on, "#405B99", "#20345D"]
  ]) {
    expect(svg).toContain(`stop-color="${start}"`);
    expect(svg).toContain(`stop-color="${end}"`);
  }
  expect(encoder).toContain('stroke="#5A77B5"');
  expect(on).toContain('stroke="#91B2FF"');
  expect(active).toContain('stroke="#e2a543"');
  for (const svg of [
    encoderSvg("AF", { ...connected, active: true, value: "25", connected: false }),
    encoderSvg("AF", { ...connected, active: true, value: "25", radioConnected: false }),
    encoderSvg("AF", { ...connected, active: true, value: "25", unavailable: true }),
    encoderSvg("AF", { ...connected, active: true, value: "-" }),
    filterToggleSvg("NOTCH", null, connected),
    powerSvg(25, { ...connected, unavailable: true })
  ]) expect(svg).toContain('stop-color="#30353c"');
  const error = encoderSvg("AF", { ...connected, active: true, connected: false, unavailable: true, error: true, value: "25" });
  expect(error).toContain('stop-color="#643333"');
  expect(error).toContain('stroke="#d94a4a"');
});

test("labels follow the selected palette while normal values and units stay white", () => {
  const textColors = (svg: string) => [...svg.matchAll(/<text\b[^>]*fill="([^"]+)"[^>]*>([^<]*)<\/text>/g)]
    .map((match) => [match[2], match[1]]);
  const cases: [string, string, string[], string[]][] = [
    [powerSvg(100, { ...connected, name: "Power" }), "#9CDDFF", ["Power"], ["100", "W"]],
    [encoderSvg("TRX", { ...connected, kind: "radio", value: "MAIN" }), "#9CDDFF", ["TRX"], ["MAIN"]],
    [encoderSvg("AF", { ...connected, value: "25" }), "#AABFF5", ["AF"], ["25"]],
    [encoderSvg("AF", { ...connected, active: true, disabled: true, value: "OFF" }), "#C7F0DA", ["AF"], ["OFF"]],
    [encoderSvg("CNTR", { ...connected, active: true, valueLines: ["3200 Hz", "+10 dB"] }), "#C7F0DA", ["CNTR"], ["3200 Hz", "+10 dB"]],
    [filterToggleSvg("NOTCH", false, connected), "#9CDDFF", ["NOTCH", "Toggle"], ["OFF"]],
    [filterToggleSvg("NOTCH", true, connected), "#C0D3FF", ["NOTCH", "Toggle"], ["ON"]],
    [splitSvg(false, connected), "#9CDDFF", ["SPLIT"], ["OFF"]],
    [splitSvg(true, connected), "#C0D3FF", ["SPLIT"], ["ON"]],
    [swapMainSubSvg(connected), "#9CDDFF", ["MAIN", "SUB"], []]
  ];
  for (const [svg, labelColor, labels, values] of cases) {
    const text = textColors(svg);
    for (const label of labels) expect(text.filter(([content]) => content === label).every(([, color]) => color === labelColor)).toBe(true);
    for (const value of values) expect(text).toContainEqual([value, "#FFFFFF"]);
    expect(text.filter(([content]) => labels.includes(content)).length).toBeGreaterThanOrEqual(labels.length);
  }
});

test("error and unavailable text retain their existing colors", () => {
  for (const svg of [
    encoderSvg("AF", { ...connected, active: true, value: "25", error: true }),
    encoderSvg("AF", { ...connected, active: true, value: "25", connected: false }),
    encoderSvg("AF", { ...connected, active: true, value: "-", unavailable: true })
  ]) {
    expect(svg).toContain('fill="#e8edf3">AF</text>');
    expect(svg).toMatch(/fill="#e8edf3">(?:25|-)<\/text>/);
  }
  const disabled = encoderSvg("AF", { ...connected, unavailable: true, disabled: true, value: "OFF" });
  expect(disabled).toContain('fill="#d8dce2">OFF</text>');
  const power = powerSvg(100, { ...connected, unavailable: true, name: "Power" });
  expect(power).toContain('fill="#e8edf3">Power</text>');
  expect(power).toContain('fill="#ffe1b3">100</text>');
  expect(power).toContain('fill="#e8edf3">W</text>');
});

test("button text maintains contrast against its backgrounds", () => {
  const luminance = (hex: string) => {
    const components = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
      .map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return components[0] * 0.2126 + components[1] * 0.7152 + components[2] * 0.0722;
  };
  for (const color of ["#216c9c", "#163b59", "#293F70", "#101B36", "#405B99", "#20345D", "#855208", "#4b300b"]) {
    expect((luminance("#e8edf3") + 0.05) / (luminance(color) + 0.05)).toBeGreaterThanOrEqual(4.5);
  }
  for (const color of ["#293F70", "#101B36"]) {
    expect((luminance("#AABFF5") + 0.05) / (luminance(color) + 0.05)).toBeGreaterThanOrEqual(4.5);
  }
  for (const color of ["#405B99", "#20345D"]) {
    expect((luminance("#C0D3FF") + 0.05) / (luminance(color) + 0.05)).toBeGreaterThanOrEqual(4.4);
  }
  for (const color of ["#855208", "#4b300b"]) {
    expect((luminance("#C7F0DA") + 0.05) / (luminance(color) + 0.05)).toBeGreaterThanOrEqual(4.5);
  }
  const antenna = antennaTuneSvg(connected);
  const backgrounds = [...antenna.matchAll(/stop-color="(#[0-9a-f]{6})"/gi)].map((match) => match[1]);
  const labels = [...antenna.matchAll(/<text[^>]*fill="(#[0-9a-f]{6})"/gi)].map((match) => match[1]);
  expect(backgrounds).toHaveLength(2);
  expect(labels).toHaveLength(2);
  for (const color of backgrounds) {
    for (const label of labels) {
      expect((luminance(label) + 0.05) / (luminance(color) + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  }
});

function nameLines(svg: string): { text: string; size: number; y: number }[] {
  return [...svg.matchAll(/<text x="72" y="([\d.]+)"[^>]*font-size="([\d.]+)"[^>]*>([^<]*)<\/text>/g)]
    .map((match) => ({ y: Number(match[1]), size: Number(match[2]), text: match[3] }))
    .filter((line) => line.y !== 108);
}

test("short names use a larger font", () => {
  const lines = nameLines(encoderSvg("D-LEVEL", connected));
  expect(lines).toHaveLength(1);
  expect(lines[0].size).toBeGreaterThan(15);
});

test("MAIN/SUB swap icon uses opposing arrows and distinct labels", () => {
  const svg = swapMainSubSvg({ connected: true, radioConnected: true });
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
  expect(on).toContain('stroke="#91B2FF"');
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
  const valueSize = svg.match(/font-size="([\d.]+)"[^>]*fill="#FFFFFF"/);
  expect(Number(valueSize?.[1])).toBeLessThan(30);
  expect(svg).toContain(">EA8/SP8KAF/P</text>");
  const { data, info } = await sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const valuePixels: number[] = [];
  for (let y = 78; y < 120; y++) {
    for (let x = 0; x < info.width; x++) {
      const index = (y * info.width + x) * info.channels;
      if (data[index] > 200 && data[index + 1] > 200 && data[index + 2] > 190) valuePixels.push(x);
    }
  }
  expect(valuePixels.length).toBeGreaterThan(0);
  expect(Math.min(...valuePixels)).toBeGreaterThanOrEqual(10);
  expect(Math.max(...valuePixels)).toBeLessThan(134);
  expect(svg).not.toContain('<circle cx="72" cy="127" r="7"');
  expect(svg).not.toContain("M72 121V127L77 130");
  expect(svg).toContain('stroke="#e2a543"');
});

test("NOTCH and CONTOUR toggles render the name, Toggle and ON/OFF on separate lines", () => {
  for (const [name, enabled, state] of [["NOTCH", false, "OFF"], ["CNTR", true, "ON"]] as const) {
    const svg = filterToggleSvg(name, enabled, { connected: true, radioConnected: true });
    const lines = [...svg.matchAll(/<text x="72" y="([\d.]+)"[^>]*>([^<]*)<\/text>/g)];
    expect(lines.map((match) => match[2])).toEqual([name, "Toggle", state]);
    expect(lines.map((match) => Number(match[1]))).toEqual([34, 61, 111]);
    expect(svg).toContain(`stroke="${enabled ? "#91B2FF" : "#3a3f46"}"`);
  }
});

test("CONTOUR frequency and signed level fit independently on separate lines", () => {
  const active = encoderSvg("CNTR", {
    ...connected, active: true, valueLines: ["3200 Hz", "+10 dB"]
  });
  const valueLines = [...active.matchAll(/<text x="72" y="(?:82|118)"[^>]*font-size="([\d.]+)"[^>]*fill="#FFFFFF">([^<]+)<\/text>/g)];
  expect(valueLines.map((match) => match[2])).toEqual(["3200 Hz", "+10 dB"]);
  expect(valueLines.every((match) => Number(match[1]) > 24)).toBe(true);
  expect(Number(valueLines[1][1])).toBe(30);
  expect(active).toContain('stroke="#e2a543"');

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
