import { createFileRoute, useHydrated } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { withBase } from '../lib/base-path';
import { controlEngine } from '../lib/realtime/engines/control-engine';
import { screenEngine } from '../lib/realtime/engines/screen-engine';
import { useScreenStore } from '../lib/realtime/stores/screen-store';
import { SceneHost } from '../scenes/registry';
import { SCENE_META } from '../scenes/scene-state';
import { Bezels } from '../wall/bezels';
import { DO_LAYOUT, wallSize, type WallRect } from '../wall/layout';
import { actionForKey, navigate, type NavAction } from '../wall/present-nav';
import { WallStage } from '../wall/stage';

// Presentation mode: the wall on one ordinary screen, for showing the demo on a laptop or a
// projector. The 16 x 4 wall is 64:9, so on a 16:9 screen it would be a thin strip with
// unreadable text; here its left and right halves (screens 1-8 and 9-16) are stacked, which
// fills a 16:9 screen exactly at twice the size. The page is also the presenter's tablet:
// arrow keys, Page Up/Down (most clickers), Space and the digits drive the scenes, so no
// second device or tab is needed. It changes nothing on the real wall.

export const Route = createFileRoute('/present')({
    component: PresentPage
});

const HUD_IDLE_MS = 2_500;

function PresentPage() {
    // Realtime state arrives over the socket, possibly before React hydrates, so this page
    // renders on the client only; the server sends an empty dark shell.
    if (!useHydrated()) return <main className="h-screen w-screen bg-[#0a0e14]" />;
    return <PresentPageContent />;
}

function run(action: NavAction | null) {
    if (!action) return;
    if (action.kind === 'step') controlEngine.stepScene(action.delta);
    else controlEngine.gotoScene(action.sceneId, action.step);
}

function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => {});
}

function PresentPageContent() {
    const scene = useScreenStore((state) => state.scene);
    const [hudVisible, setHudVisible] = useState(true);
    const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    // The HUD and the pointer show on any key or mouse movement and fade when idle, so the
    // screen shows only the wall while you talk.
    const wake = useCallback(() => {
        setHudVisible(true);
        if (idleTimer.current) clearTimeout(idleTimer.current);
        idleTimer.current = setTimeout(() => setHudVisible(false), HUD_IDLE_MS);
    }, []);

    useEffect(() => {
        screenEngine.getRole();
        wake();
        return () => {
            if (idleTimer.current) clearTimeout(idleTimer.current);
        };
    }, [wake]);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            wake();
            if (event.key === 'f' || event.key === 'F') {
                toggleFullscreen();
                return;
            }
            if (!scene) return;
            const action = actionForKey(event.key, scene);
            if (action || event.key === ' ') event.preventDefault();
            run(action);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [scene, wake]);

    const wall = wallSize(DO_LAYOUT);
    const half = wall.width / 2;
    const left: WallRect = { x: 0, y: 0, width: half, height: wall.height };
    const right: WallRect = { x: half, y: 0, width: half, height: wall.height };
    // Each half keeps the wall's aspect ratio and takes at most half the screen's height.
    const halfStyle = {
        aspectRatio: `${half} / ${wall.height}`,
        width: `min(100vw, calc((50vh - 4px) * ${half / wall.height}))`
    };

    return (
        <main
            data-present=""
            onMouseMove={wake}
            className={`relative flex h-screen w-screen flex-col items-center justify-center gap-2 overflow-hidden bg-[#05070b] text-white ${
                hudVisible ? '' : 'cursor-none'
            }`}
        >
            {[left, right].map((view) => (
                <div key={view.x} style={halfStyle} className="shrink-0" data-present-half="">
                    <WallStage layout={DO_LAYOUT} view={view}>
                        <SceneHost scene={scene} />
                        <Bezels width={8} colour="rgba(0, 0, 0, 0.55)" />
                    </WallStage>
                </div>
            ))}
            <div
                className={`absolute right-3 bottom-3 flex items-center gap-2 rounded-lg bg-black/70 px-3 py-2 text-xs text-white/80 transition-opacity duration-500 ${
                    hudVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
                }`}
            >
                <span data-present-status="" className="font-medium text-white">
                    {scene
                        ? `${SCENE_META[scene.id].title} · step ${scene.step + 1}/${SCENE_META[scene.id].steps}`
                        : 'connecting…'}
                </span>
                <span className="hidden text-white/50 md:inline">
                    ← → step · 0–8 scene · F full screen
                </span>
                <HudButton label="Previous" onClick={() => scene && run(navigate(scene, -1))}>
                    ◀
                </HudButton>
                <HudButton label="Next" onClick={() => scene && run(navigate(scene, 1))}>
                    ▶
                </HudButton>
                <HudButton label="Full screen" onClick={toggleFullscreen}>
                    ⛶
                </HudButton>
                <a className="text-white/50 underline" href={withBase('/')}>
                    Exit
                </a>
            </div>
        </main>
    );
}

function HudButton({
    label,
    onClick,
    children
}: {
    label: string;
    onClick: () => void;
    children: string;
}) {
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            onClick={(event) => {
                // Drop focus so Space and Enter keep driving the talk, not this button.
                event.currentTarget.blur();
                onClick();
            }}
            className="cursor-pointer rounded bg-white/10 px-2 py-0.5 text-white hover:bg-white/20"
        >
            {children}
        </button>
    );
}
