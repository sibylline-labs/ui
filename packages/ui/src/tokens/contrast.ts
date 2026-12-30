/** WCAG 2.2 contrast between two token values, either of which may be translucent. */

type Rgb = readonly [number, number, number];

/** Reads the two notations the tokens are written in. */
function parse(colour: string): { readonly rgb: Rgb; readonly alpha: number } {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour);
  if (hex) return { rgb: [parseInt(hex[1] ?? "", 16), parseInt(hex[2] ?? "", 16), parseInt(hex[3] ?? "", 16)], alpha: 1 };
  const channels = /^rgb\((\d+) (\d+) (\d+)(?: \/ ([\d.]+))?\)$/.exec(colour);
  if (!channels) throw new Error(`cannot read the colour ${colour}`);
  return {
    rgb: [Number(channels[1]), Number(channels[2]), Number(channels[3])],
    alpha: Number(channels[4] ?? 1),
  };
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function over(colour: string, backdrop: Rgb): Rgb {
  const { rgb, alpha } = parse(colour);
  return rgb.map((channel, i) => channel * alpha + (backdrop[i] ?? 0) * (1 - alpha)) as unknown as Rgb;
}

/**
 * The ratio of `foreground` on `background`. A translucent foreground is laid over the background first, and a translucent
 * background over `ground`, which must then be given and must be opaque.
 */
export function contrast(foreground: string, background: string, ground?: string): number {
  const base = parse(ground ?? background);
  if (base.alpha !== 1) throw new Error(`${ground ?? background} is translucent, so its contrast depends on what is under it`);
  const behind = over(background, base.rgb);
  const [lighter, darker] = [luminance(over(foreground, behind)), luminance(behind)].toSorted((a, b) => b - a) as [number, number];
  return (lighter + 0.05) / (darker + 0.05);
}
