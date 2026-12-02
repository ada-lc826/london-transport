// Small SVG effects shared by the scenes. Gradient ids are per-SVG, so each scene names its own.

/**
 * A vertical fade for an area chart: `colour` at `opacity` along `top`, clear at `base`. In
 * user space, so it lines up with the chart however wide the SVG is.
 */
export function AreaFade({
    id,
    colour,
    top,
    base,
    opacity = 0.6
}: {
    id: string;
    colour: string;
    top: number;
    base: number;
    opacity?: number;
}) {
    return (
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={top} y2={base}>
            <stop offset="0%" stopColor={colour} stopOpacity={opacity} />
            <stop offset="100%" stopColor={colour} stopOpacity={0.03} />
        </linearGradient>
    );
}

/**
 * A soft halo for the few marks a scene wants the room to find: draw the mark once with
 * `filter="url(#id)"` under the crisp one. `blur` is in wall pixels.
 */
export function Glow({ id, blur = 40 }: { id: string; blur?: number }) {
    return (
        <filter id={id} x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation={blur} />
        </filter>
    );
}
