import { WATER, WATER_EDGE } from './theme';

// The Thames through Greater London, from Natural Earth's 1:10m rivers (public domain,
// naturalearthdata.com), clipped to London and rounded to 4 decimals (about 10 m). The source
// is generalised, so the line is drawn as a smooth curve through its points: a landmark for
// reading the maps, not a survey.
export const THAMES: Array<[number, number]> = [
    [-0.7432, 51.5621],
    [-0.719, 51.5633],
    [-0.6968, 51.5592],
    [-0.6856, 51.5494],
    [-0.6888, 51.5298],
    [-0.6995, 51.5174],
    [-0.7012, 51.5072],
    [-0.6788, 51.4941],
    [-0.6617, 51.4916],
    [-0.6202, 51.4951],
    [-0.6036, 51.4941],
    [-0.5905, 51.4873],
    [-0.5791, 51.4755],
    [-0.5729, 51.461],
    [-0.5758, 51.4457],
    [-0.5316, 51.4337],
    [-0.4698, 51.3896],
    [-0.4249, 51.3911],
    [-0.418, 51.3944],
    [-0.4114, 51.3984],
    [-0.4031, 51.4022],
    [-0.3907, 51.4047],
    [-0.385, 51.4072],
    [-0.3797, 51.4112],
    [-0.3739, 51.4128],
    [-0.3496, 51.3998],
    [-0.3492, 51.3985],
    [-0.3344, 51.3984],
    [-0.3237, 51.4009],
    [-0.3155, 51.4073],
    [-0.3082, 51.419],
    [-0.3188, 51.428],
    [-0.3204, 51.4361],
    [-0.3082, 51.4457],
    [-0.3231, 51.4647],
    [-0.3101, 51.4727],
    [-0.271, 51.4737],
    [-0.2596, 51.4758],
    [-0.2471, 51.4852],
    [-0.2365, 51.4873],
    [-0.2261, 51.4842],
    [-0.2099, 51.4706],
    [-0.1983, 51.4674],
    [-0.1793, 51.4701],
    [-0.1567, 51.4774],
    [-0.1355, 51.4872],
    [-0.1022, 51.5091],
    [-0.0848, 51.5117],
    [-0.0672, 51.5081],
    [-0.0488, 51.5009],
    [-0.0377, 51.4975],
    [-0.0066, 51.4941],
    [0.0099, 51.5006],
    [0.0207, 51.5024],
    [0.0483, 51.4912],
    [0.072, 51.4925],
    [0.1287, 51.5046],
    [0.1484, 51.5052],
    [0.1685, 51.4995],
    [0.1884, 51.4838],
    [0.2034, 51.4765],
    [0.2747, 51.46],
    [0.3063, 51.4669],
    [0.3223, 51.467],
    [0.3293, 51.4566],
    [0.3376, 51.4488],
    [0.3564, 51.4464],
    [0.3682, 51.4488],
    [0.3845, 51.4532]
];

type Point = [number, number];

/** A smooth SVG path through `points` (Catmull-Rom, as cubic Béziers). */
export function smoothPath(points: Point[]): string {
    if (points.length < 2) return '';
    const [first] = points;
    let d = `M ${first![0].toFixed(1)} ${first![1].toFixed(1)}`;
    for (let i = 0; i < points.length - 1; i++) {
        const p0 = points[Math.max(0, i - 1)]!;
        const p1 = points[i]!;
        const p2 = points[i + 1]!;
        const p3 = points[Math.min(points.length - 1, i + 2)]!;
        const c1: Point = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
        const c2: Point = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
        d += ` C ${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
    }
    return d;
}

/** The Thames as a soft band, for the first child of a map's SVG. `width` is in wall pixels. */
export function Thames({
    project,
    width = 70
}: {
    project: (lon: number, lat: number) => Point;
    width?: number;
}) {
    const d = smoothPath(THAMES.map(([lon, lat]) => project(lon, lat)));
    return (
        <g data-thames="" pointerEvents="none">
            <path
                d={d}
                fill="none"
                stroke={WATER_EDGE}
                strokeWidth={width + 12}
                strokeLinecap="round"
                strokeLinejoin="round"
            />
            <path
                d={d}
                fill="none"
                stroke={WATER}
                strokeWidth={width}
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </g>
    );
}
