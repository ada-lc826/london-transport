import { wallSize } from './layout';
import { useWallStage } from './stage';

// Thin dark lines where the physical bezels are, so the preview shows what crosses them.
// Presentation mode draws them finer and softer: there they are a guide, not the hardware.
export function Bezels({ width = 16, colour = 'black' }: { width?: number; colour?: string }) {
    const { layout } = useWallStage();
    const wall = wallSize(layout);
    return (
        <div className="pointer-events-none absolute top-0 left-0" style={wall}>
            {Array.from({ length: layout.columns - 1 }, (_, i) => (
                <div
                    key={`c${i}`}
                    className="absolute top-0"
                    style={{
                        left: (i + 1) * layout.screenWidth - width / 2,
                        background: colour,
                        width,
                        height: wall.height
                    }}
                />
            ))}
            {Array.from({ length: layout.rows - 1 }, (_, i) => (
                <div
                    key={`r${i}`}
                    className="absolute left-0"
                    style={{
                        top: (i + 1) * layout.screenHeight - width / 2,
                        background: colour,
                        height: width,
                        width: wall.width
                    }}
                />
            ))}
        </div>
    );
}
