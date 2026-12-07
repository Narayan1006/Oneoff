import { describe, expect, it } from 'vitest';

const TOKENS = {
  surface: '#FFFDF6',
  surfaceElevated: '#FFFFFF',
  yellowTint: '#FFF1B8',
  accent: '#FFD84D',
  accentInk: '#1C1A14',
  ink: '#1C1A14',
  inkMuted: '#686354',
  controlBorder: '#948E7D',
  focusRing: '#1C1A14',
};

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

describe('Theme token WCAG contrast thresholds', () => {
  it('primary ink on cream and white backgrounds meets >= 4.5:1', () => {
    expect(contrastRatio(TOKENS.ink, TOKENS.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(TOKENS.ink, TOKENS.surfaceElevated)).toBeGreaterThanOrEqual(4.5);
  });

  it('muted text on cream, white, and yellow tint meets >= 4.5:1', () => {
    expect(contrastRatio(TOKENS.inkMuted, TOKENS.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(TOKENS.inkMuted, TOKENS.surfaceElevated)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(TOKENS.inkMuted, TOKENS.yellowTint)).toBeGreaterThanOrEqual(4.5);
  });

  it('form control border on cream and white meets >= 3.0:1', () => {
    expect(contrastRatio(TOKENS.controlBorder, TOKENS.surface)).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio(TOKENS.controlBorder, TOKENS.surfaceElevated)).toBeGreaterThanOrEqual(3.0);
  });

  it('focus ring on cream, white, and yellow button meets >= 3.0:1', () => {
    expect(contrastRatio(TOKENS.focusRing, TOKENS.surface)).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio(TOKENS.focusRing, TOKENS.surfaceElevated)).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio(TOKENS.focusRing, TOKENS.accent)).toBeGreaterThanOrEqual(3.0);
  });

  it('primary button text on yellow accent meets >= 4.5:1', () => {
    expect(contrastRatio(TOKENS.accentInk, TOKENS.accent)).toBeGreaterThanOrEqual(4.5);
  });
});
