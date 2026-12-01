import { expect, test } from '@playwright/test';

import { Bus } from './bus';

// Presentation mode: the wall on one 16:9 screen as two stacked halves, driven by the keyboard.

test('presentation mode shows both halves and the keyboard walks the talk', async ({
    page,
    baseURL
}) => {
    const bus = await Bus.connect(baseURL!);
    await bus.show('attract', 0);
    bus.close();

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/present');
    const halves = page.locator('[data-present-half]');
    await expect(halves).toHaveCount(2);
    // The two halves of the 64:9 wall fill a 16:9 screen.
    for (const half of await halves.all()) {
        const box = (await half.boundingBox())!;
        expect(box.width).toBeGreaterThan(1900);
        expect(box.height).toBeGreaterThan(520);
    }
    const scene = page.locator('[data-scene]').first();
    await expect(scene).toHaveAttribute('data-scene', 'attract');

    // Forward past S0's only step goes to S2, the next scene of the talk.
    await page.keyboard.press('ArrowRight');
    await expect(scene).toHaveAttribute('data-scene', 'the-step');
    await page.keyboard.press('PageDown');
    await expect(scene).toHaveAttribute('data-step', '1');
    await page.keyboard.press('ArrowLeft');
    await expect(scene).toHaveAttribute('data-step', '0');

    // Digits jump by S-number.
    await page.keyboard.press('6');
    await expect(scene).toHaveAttribute('data-scene', 'the-race');
    await expect(page.locator('[data-present-status]')).toHaveText('S6 · The Race · step 1/3');
});
