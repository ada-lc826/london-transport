import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { rectsIntersect, regionRect } from './layout';
import { useWallStage } from './stage';
import { INK, INK_2, INK_3 } from './theme';

// Type scale in wall pixels, as fractions of screen height (plan §4.6; BEST_PRACTICES §6 asks
// for primary text of at least 20% of screen height for viewing at ~10 m). Nothing is smaller
// than h2: the DO Visualisation Toolkit asks for text at least 3-5% of the canvas height, and
// 0.12 of a 1080 px screen is 130 px, 3% of the 4320 px wall.
export const TYPE = {
    display: 0.4, // 432 px: the title, one word per screen
    h1: 0.2, // 216 px: headline numbers and the key message
    h2: 0.12 // 130 px: labels, sources and credits
} as const;

/** `text` cut at a word boundary to at most `limit` characters, with an ellipsis: for long
 *  labels that must fit a screen at the wall's smallest type size rather than be clipped. */
export function clipText(text: string, limit: number): string {
    if (text.length <= limit) return text;
    const cut = text.slice(0, Math.max(1, limit - 1));
    const space = cut.lastIndexOf(' ');
    return `${(space > limit / 2 ? cut.slice(0, space) : cut).replace(/[,.;:/]\s*$/, '').trimEnd()}…`;
}

/** Characters of `level` text that fit in `width` wall pixels (a conservative estimate). */
export function charsThatFit(width: number, level: TypeLevel, screenHeight: number): number {
    return Math.floor(width / (0.6 * typeSize(level, screenHeight)));
}

/** The smallest text the toolkit allows, as a fraction of the wall's height. */
export const MIN_TEXT_OF_CANVAS = 0.03;

export type TypeLevel = keyof typeof TYPE;

export function typeSize(level: TypeLevel, screenHeight: number) {
    return Math.round(TYPE[level] * screenHeight);
}

/**
 * Text ink. `primary` for titles, key numbers and messages; `secondary` for the labels that
 * explain them; `muted` for sources and credits. The hierarchy is in colour and weight, since
 * the toolkit's size floor leaves little room for it in size.
 */
export type TextTone = 'primary' | 'secondary' | 'muted';
const TONE_INK: Record<TextTone, string> = { primary: INK, secondary: INK_2, muted: INK_3 };
// A colour class a scene sets itself wins over the default tone.
const OWN_COLOUR = /(^|\s)text-(white|black|\[#)/;

type ScreenTextProps = {
    col: number;
    row: number;
    level?: TypeLevel;
    // Defaults to `primary` for display and h1 text, `secondary` for h2.
    tone?: TextTone;
    align?: 'left' | 'center' | 'right';
    className?: string;
    children: ReactNode;
};

/**
 * Text confined to a single screen. Text must never run across a bezel, so this is the only
 * way scenes place text. With `?m=dev`, overflowing text is outlined in red.
 */
export function ScreenText({
    col,
    row,
    level = 'h1',
    tone,
    align = 'center',
    className,
    children
}: ScreenTextProps) {
    const { layout, view, debug } = useWallStage();
    const rect = regionRect(layout, { col, row, colSpan: 1, rowSpan: 1 });
    const visible = rectsIntersect(rect, view);
    const boxRef = useRef<HTMLDivElement | null>(null);
    const [overflows, setOverflows] = useState(false);

    useLayoutEffect(() => {
        if (!debug || !boxRef.current) return;
        const box = boxRef.current;
        setOverflows(
            box.scrollWidth > box.clientWidth + 1 || box.scrollHeight > box.clientHeight + 1
        );
    });

    if (!visible) return null;
    // Keep a safe margin from the bezel so nothing touches the panel edge.
    const padding = Math.round(layout.screenHeight * 0.06);
    return (
        <div
            ref={boxRef}
            // Marks wall text for the end-to-end bezel checks (e2e/wall-text.spec.ts).
            data-wall-text=""
            className={`absolute flex flex-col justify-center overflow-hidden leading-[1.05] ${className ?? ''}`}
            style={{
                left: rect.x,
                top: rect.y,
                width: rect.width,
                height: rect.height,
                padding,
                fontSize: typeSize(level, layout.screenHeight),
                color:
                    tone || !OWN_COLOUR.test(className ?? '')
                        ? TONE_INK[tone ?? (level === 'h2' ? 'secondary' : 'primary')]
                        : undefined,
                fontWeight: level === 'h2' ? undefined : 600,
                letterSpacing: level === 'h2' ? undefined : '-0.015em',
                fontVariantNumeric: 'tabular-nums',
                textAlign: align,
                outline: debug && overflows ? '12px solid #ff3b30' : undefined,
                outlineOffset: -12
            }}
        >
            {children}
        </div>
    );
}
