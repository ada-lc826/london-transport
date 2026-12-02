import { describe, expect, test } from 'vite-plus/test';

import { smoothPath, THAMES } from './thames';

describe('the Thames landmark', () => {
    test('runs west to east across Greater London', () => {
        const [west, east] = [THAMES[0]!, THAMES[THAMES.length - 1]!];
        expect(west[0]).toBeLessThan(-0.5);
        expect(east[0]).toBeGreaterThan(0.2);
        for (const [lon, lat] of THAMES) {
            expect(lon).toBeGreaterThan(-0.8);
            expect(lon).toBeLessThan(0.8);
            expect(lat).toBeGreaterThan(51.2);
            expect(lat).toBeLessThan(51.8);
        }
    });

    test('is drawn as one smooth curve through every point', () => {
        const d = smoothPath([
            [0, 0],
            [10, 0],
            [20, 10]
        ]);
        expect(d.startsWith('M 0.0 0.0')).toBe(true);
        expect(d.match(/ C /g)).toHaveLength(2);
        expect(d.endsWith('20.0 10.0')).toBe(true);
        expect(smoothPath([[1, 1]])).toBe('');
    });
});
