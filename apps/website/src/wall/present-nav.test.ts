import { describe, expect, test } from 'vite-plus/test';

import { SCENE_IDS, SCENE_META } from '../scenes/scene-state';
import { actionForKey, navigate, SCENE_BY_DIGIT, TALK_ORDER } from './present-nav';

describe('presentation mode navigation', () => {
    test('steps within a scene before leaving it', () => {
        expect(navigate({ id: 'the-race', step: 0 }, 1)).toEqual({ kind: 'step', delta: 1 });
        expect(navigate({ id: 'the-race', step: 1 }, -1)).toEqual({ kind: 'step', delta: -1 });
    });

    test('runs the talk in order: S0, S2, S6, S4, S7, S8', () => {
        const visited: string[] = [];
        let current = { id: TALK_ORDER[0]!, step: 0 };
        for (;;) {
            if (current.step === 0) visited.push(SCENE_META[current.id].title.split(' ')[0]!);
            const action = navigate(current, 1);
            if (!action) break;
            current =
                action.kind === 'step'
                    ? { id: current.id, step: current.step + action.delta }
                    : { id: action.sceneId, step: action.step };
        }
        expect(visited.slice(0, 6)).toEqual(['S0', 'S2', 'S6', 'S4', 'S7', 'S8']);
        // Every story scene is reachable with the arrow keys alone.
        expect(new Set(TALK_ORDER)).toEqual(new Set(Object.values(SCENE_BY_DIGIT)));
    });

    test('going back from a first step lands on the last step of the previous scene', () => {
        expect(navigate({ id: 'the-race', step: 0 }, -1)).toEqual({
            kind: 'goto',
            sceneId: 'the-step',
            step: SCENE_META['the-step'].steps - 1
        });
    });

    test('stops at both ends of the talk', () => {
        expect(navigate({ id: 'attract', step: 0 }, -1)).toBeNull();
        const last = TALK_ORDER[TALK_ORDER.length - 1]!;
        expect(navigate({ id: last, step: SCENE_META[last].steps - 1 }, 1)).toBeNull();
    });

    test('digits jump to a scene by its S-number; other keys do nothing', () => {
        const here = { id: 'attract' as const, step: 0 };
        expect(actionForKey('6', here)).toEqual({ kind: 'goto', sceneId: 'the-race', step: 0 });
        expect(actionForKey('PageDown', here)).toEqual(navigate(here, 1));
        expect(actionForKey('x', here)).toBeNull();
        for (const id of Object.values(SCENE_BY_DIGIT)) expect(SCENE_IDS).toContain(id);
    });
});
