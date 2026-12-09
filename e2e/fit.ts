import { expect, type Page } from '@playwright/test';

// Screens must fit the visible viewport on phones and tablets: no sideways
// panning, and no vertical scrolling unless `scroll: true`. Heights are Safari's
// visible area with its toolbars showing, not the full screen.
export const viewports = [
  { name: 'iPhone SE Safari', width: 375, height: 548 },
  { name: 'iPhone 16e Safari', width: 390, height: 630 },
  { name: 'iPhone 16e home screen', width: 390, height: 844 },
  { name: 'iPhone Pro Max Safari', width: 440, height: 760 },
  { name: 'small Android', width: 360, height: 600 },
  { name: 'iPhone 16e landscape', width: 844, height: 340 },
  { name: 'iPad portrait', width: 768, height: 960 },
  { name: 'iPad landscape', width: 1024, height: 700 },
];

// Retries briefly so a frame measured before fonts or a resize settle doesn't
// fail the deploy; overflow that persists still does.
export async function expectFits(page: Page, screen: string, opts: { scroll?: boolean } = {}) {
  await page.evaluate(() => document.fonts.ready);
  await expect(() => check(page, screen, opts)).toPass({ timeout: 3000 });
}

async function check(page: Page, screen: string, { scroll = false } = {}) {
  const o = await page.evaluate(() => {
    const { innerWidth: w, innerHeight: h } = window;
    const de = document.documentElement;
    const rects = [...document.querySelectorAll<HTMLElement>('body *')]
      // The map clips its bus markers and a sheet scrolls its own list, so what
      // lies beyond those two boxes is not page overflow. The boxes themselves must fit.
      .filter(el => el.checkVisibility() && !el.closest('.maplibregl-canvas-container') && !el.parentElement?.closest('.sheet .body'))
      .map(el => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width && r.height);
    const name = (el: Element, r: DOMRect) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${el.className} [${Math.round(r.left)},${Math.round(r.top)} → ${Math.round(r.right)},${Math.round(r.bottom)}]`;
    return {
      width: w, height: h, scrollWidth: de.scrollWidth, scrollHeight: de.scrollHeight,
      sideways: rects.filter(({ r }) => r.left < -0.5 || r.right > w + 0.5).map(({ el, r }) => name(el, r)).slice(0, 5),
      below: rects.filter(({ r }) => r.top < -0.5 || r.bottom > h + 0.5).map(({ el, r }) => name(el, r)).slice(0, 5),
    };
  });
  expect(o.sideways, `${screen}: elements past the sides of ${o.width}×${o.height}`).toEqual([]);
  expect(o.scrollWidth, `${screen}: page is wider than the screen`).toBeLessThanOrEqual(o.width);
  if (scroll) return;
  expect(o.below, `${screen}: elements off screen vertically in ${o.width}×${o.height}`).toEqual([]);
  expect(o.scrollHeight, `${screen}: page is taller than the screen`).toBeLessThanOrEqual(o.height);
}
