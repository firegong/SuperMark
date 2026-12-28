import { describe, expect, test } from '@jest/globals';
import { computeActiveLineRect } from '../src/styling/nodes/line';

describe('computeActiveLineRect', () => {
  test('subtracts scroller left offset when a left sidebar is open', () => {
    const rect = computeActiveLineRect({
      scrollerLeft: 280,
      scrollerTop: 64,
      scrollerScrollLeft: 0,
      scrollerScrollTop: 120,
      scrollerClientWidth: 700,
      scrollerScrollWidth: 700,
      contentLeft: 320,
      contentWidth: 660,
      lineWrapping: true,
      lineTop: 200,
      lineHeight: 24,
    });

    expect(rect.x).toBe(40);
    expect(rect.width).toBe(660);
    expect(rect.y).toBe(256);
    expect(rect.height).toBe(24);
  });

  test('covers full scrollWidth when horizontally scrolled without wrapping', () => {
    const rect = computeActiveLineRect({
      scrollerLeft: 280,
      scrollerTop: 64,
      scrollerScrollLeft: 100,
      scrollerScrollTop: 0,
      scrollerClientWidth: 700,
      scrollerScrollWidth: 1200,
      contentLeft: 220,
      contentWidth: 1160,
      lineWrapping: false,
      lineTop: 100,
      lineHeight: 22,
    });

    expect(rect.x).toBe(40);
    expect(rect.width).toBe(1160);
    expect(rect.y).toBe(36);
    expect(rect.height).toBe(22);
  });

  test('expands width to fill scroller viewport when content is narrower', () => {
    const rect = computeActiveLineRect({
      scrollerLeft: 0,
      scrollerTop: 0,
      scrollerScrollLeft: 0,
      scrollerScrollTop: 0,
      scrollerClientWidth: 900,
      scrollerScrollWidth: 900,
      contentLeft: 48,
      contentWidth: 300,
      lineWrapping: true,
      lineTop: 80,
      lineHeight: 20,
    });

    expect(rect.x).toBe(48);
    expect(rect.width).toBe(852);
  });
});
