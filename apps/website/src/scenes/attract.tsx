import { loadNetwork, type Network } from '../data/network';
import { projectToWall } from '../wall/camera';
import { wallRect } from '../wall/layout';
import { useWallStage } from '../wall/stage';
import { Thames } from '../wall/thames';
import { NETWORK } from '../wall/theme';
import { ScreenText } from '../wall/typography';
import type { SceneProps } from './registry';
import { networkCamera, useAsset } from './use-asset';
import { useTimelineMs } from './use-timeline';

// S0 · Attract. The title sits around the wall's centre line, one word per screen so no word
// crosses a bezel, in the eye-height band. The step glyph "breathes" on the shared timeline:
// a quick visual check that every screen is on the same clock. Behind it, faintly, the whole
// network and the Thames, with the step-free stations already picked out in amber.

const BREATH_PERIOD_MS = 6_000;

export function AttractScene({ scene }: SceneProps) {
    const { layout } = useWallStage();
    // On the 16-column wall the four title screens c6-c9 straddle the centre bezel.
    const mid = Math.max(2, Math.floor(layout.columns / 2));
    const t = useTimelineMs(scene);
    const breath =
        t === null ? 1 : 0.55 + 0.45 * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / BREATH_PERIOD_MS));
    const titleRow = Math.min(1, layout.rows - 1);
    const subtitleRow = Math.min(2, layout.rows - 1);
    const network = useAsset(loadNetwork);

    return (
        <>
            {network ? <NetworkWatermark network={network} /> : null}
            <ScreenText
                col={mid - 2}
                row={titleRow}
                level="display"
                className="font-bold tracking-tight"
            >
                MIND
            </ScreenText>
            <ScreenText
                col={mid - 1}
                row={titleRow}
                level="display"
                className="font-bold tracking-tight"
            >
                THE
            </ScreenText>
            <ScreenText
                col={mid}
                row={titleRow}
                level="display"
                className="font-bold tracking-tight text-[#e69f00]"
            >
                STEP
            </ScreenText>
            <StepGlyph col={mid + 1} row={titleRow} opacity={breath} />
            {subtitleRow !== titleRow ? (
                <>
                    <ScreenText
                        col={mid - 1}
                        row={subtitleRow}
                        level="h2"
                        align="right"
                        className="text-white/80"
                    >
                        One network,
                    </ScreenText>
                    <ScreenText
                        col={mid}
                        row={subtitleRow}
                        level="h2"
                        align="left"
                        className="text-white/80"
                    >
                        two Londons
                    </ScreenText>
                </>
            ) : null}
        </>
    );
}

function StepGlyph({ col, row, opacity }: { col: number; row: number; opacity: number }) {
    const { layout } = useWallStage();
    const w = layout.screenWidth;
    const h = layout.screenHeight;
    // A single kerb step: the barrier the whole story is about.
    return (
        <svg
            className="absolute"
            style={{ left: col * w, top: row * h, width: w, height: h, opacity }}
            viewBox={`0 0 ${w} ${h}`}
        >
            <path
                d={`M ${w * 0.12} ${h * 0.72} H ${w * 0.45} V ${h * 0.4} H ${w * 0.88}`}
                fill="none"
                stroke="#e69f00"
                strokeWidth={h * 0.05}
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </svg>
    );
}

const STEP_FREE = '#e69f00';

/** The whole network, faint, across the centre of the wall: a cover image, not a chart. */
function NetworkWatermark({ network }: { network: Network }) {
    const { layout } = useWallStage();
    const frame = wallRect(layout);
    const camera = networkCamera(network, frame, layout.screenHeight * 0.25);
    if (!camera) return null;
    const project = (lon: number, lat: number) => projectToWall(camera, frame, [lon, lat]);
    return (
        <svg
            aria-hidden
            className="absolute"
            // Faint enough that the title and subtitle read cleanly over it.
            style={{ left: 0, top: 0, opacity: 0.45 }}
            width={frame.width}
            height={frame.height}
            viewBox={`0 0 ${frame.width} ${frame.height}`}
        >
            <Thames project={project} width={90} />
            <g opacity={0.22}>
                {network.lines.map((line) =>
                    line.paths.map((path, i) => (
                        <polyline
                            key={`${line.id}-${i}`}
                            points={path.map((p) => project(p[0], p[1]).join(',')).join(' ')}
                            fill="none"
                            stroke={NETWORK}
                            strokeWidth={10}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                        />
                    ))
                )}
            </g>
            {network.stations.map((station) => {
                const [x, y] = project(station.lon, station.lat);
                const stepFree = station.stepFree === 'full';
                return (
                    <circle
                        key={station.id}
                        cx={x}
                        cy={y}
                        r={stepFree ? 24 : 16}
                        fill={stepFree ? STEP_FREE : NETWORK}
                        opacity={stepFree ? 0.45 : 0.25}
                    />
                );
            })}
        </svg>
    );
}
