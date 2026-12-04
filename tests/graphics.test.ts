import sharp from "sharp";
import { encoderSvg, splitSvg, swapMainSubSvg } from "../src/graphics";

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

test("long names wrap at words and leave space for the displayed value and status", () => {
  const svg = encoderSvg("Transmit power", { ...connected, radioConnected: false, value: "25 W" });
  const lines = nameLines(svg);
  expect(lines.map((line) => line.text)).toEqual(["Transmit", "power"]);
  expect(lines.every((line) => line.size > 15 && line.y >= 24 && line.y <= 78)).toBe(true);
  expect(svg).toContain(">RADIO OFF</text>");
  expect(svg).toContain(">25 W</text>");
});

test("long unbroken names wrap without losing text and escape XML", () => {
  const name = "ZażółćGęśląJaźń&VeryLongCustomName";
  const lines = nameLines(encoderSvg(name, connected));
  expect(lines.length).toBeGreaterThan(1);
  expect(lines.map((line) => line.text).join("")).toBe(name.replace("&", "&amp;"));
  expect(lines.every((line) => line.y >= 24 && line.y <= 116)).toBe(true);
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
