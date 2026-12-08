import { describe, expect, it } from 'vitest';

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

const SURFACE = '#F7F1E8';
const SURFACE_ELEVATED = '#FFFCF7';
const ACCENT_TINT = '#EAD6D3';
const ACCENT = '#8F2638';
const ACCENT_INK = '#FFFFFF';
const INK = '#201A18';
const INK_MUTED = '#645B57';
const CONTROL_BORDER = '#756B65';

describe('Editorial burgundy/parchment theme WCAG contrast', () => {
  it('form control border clears 3:1 against page and elevated surfaces', () => {
    expect(contrastRatio(CONTROL_BORDER, SURFACE)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(CONTROL_BORDER, SURFACE_ELEVATED)).toBeGreaterThanOrEqual(3);
  });

  it('muted text and placeholders clear 4.5:1 against all surfaces', () => {
    expect(contrastRatio(INK_MUTED, SURFACE)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(INK_MUTED, SURFACE_ELEVATED)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(INK_MUTED, ACCENT_TINT)).toBeGreaterThanOrEqual(4.5);
  });

  it('primary button text clears 4.5:1 on burgundy accent', () => {
    expect(contrastRatio(ACCENT_INK, ACCENT)).toBeGreaterThanOrEqual(4.5);
  });

  it('primary ink clears 4.5:1 on all surfaces', () => {
    expect(contrastRatio(INK, SURFACE)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(INK, SURFACE_ELEVATED)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(INK, ACCENT_TINT)).toBeGreaterThanOrEqual(4.5);
  });

  it('::selection (ink on accent-tint) clears 4.5:1', () => {
    expect(contrastRatio(INK, ACCENT_TINT)).toBeGreaterThanOrEqual(4.5);
  });

  it('focus ring (#201A18) clears 3:1 against adjacent backgrounds', () => {
    expect(contrastRatio(INK, SURFACE)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(INK, SURFACE_ELEVATED)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(INK, ACCENT_TINT)).toBeGreaterThanOrEqual(3);
  });
});
