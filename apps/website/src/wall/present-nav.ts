import { SCENE_META, type SceneId } from '../scenes/scene-state';

// Keyboard navigation for presentation mode (`/present`): one key walks the whole talk, so a
// presenter with a laptop or a clicker needs no tablet.

// Scenes by their S-number, for the digit keys.
export const SCENE_BY_DIGIT: Record<string, SceneId> = {
    '0': 'attract',
    '1': 'the-pulse',
    '2': 'the-step',
    '3': 'two-londons',
    '4': 'who-pays',
    '5': 'the-lifts',
    '6': 'the-race',
    '7': 'the-fix',
    '8': 'the-close'
};

// The order of the five-minute talk. Every story scene comes after it, in S-number order, so
// the arrow keys still reach S1, S3 and S5 once the talk is done.
export const TALK_ORDER: SceneId[] = [
    'attract',
    'the-step',
    'the-race',
    'who-pays',
    'the-fix',
    'the-close',
    'the-pulse',
    'two-londons',
    'the-lifts'
];

export type NavAction =
    | { kind: 'step'; delta: 1 | -1 }
    | { kind: 'goto'; sceneId: SceneId; step: number };

/**
 * What a forward or backward key does: move a step within the scene, or past its last (first)
 * step to the first step of the next scene (last step of the previous one). Null at either end.
 */
export function navigate(current: { id: SceneId; step: number }, delta: 1 | -1): NavAction | null {
    const steps = SCENE_META[current.id].steps;
    const next = current.step + delta;
    if (next >= 0 && next < steps) return { kind: 'step', delta };
    const index = TALK_ORDER.indexOf(current.id);
    // A scene outside the talk (calibration, map check) goes back to the start of the talk.
    const target = index < 0 ? (delta > 0 ? TALK_ORDER[0] : undefined) : TALK_ORDER[index + delta];
    if (!target) return null;
    return { kind: 'goto', sceneId: target, step: delta > 0 ? 0 : SCENE_META[target].steps - 1 };
}

const FORWARD = new Set(['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter']);
const BACKWARD = new Set(['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace']);

/** The action for a key press, or null for keys presentation mode does not use. */
export function actionForKey(
    key: string,
    current: { id: SceneId; step: number }
): NavAction | null {
    if (FORWARD.has(key)) return navigate(current, 1);
    if (BACKWARD.has(key)) return navigate(current, -1);
    const sceneId = SCENE_BY_DIGIT[key];
    return sceneId ? { kind: 'goto', sceneId, step: 0 } : null;
}
