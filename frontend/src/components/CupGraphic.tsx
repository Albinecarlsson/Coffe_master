import { useId } from "react";

const CUP_PATH = "M13 17h38l-4.3 36.6A7 7 0 0 1 39.8 60H24.2a7 7 0 0 1-6.9-6.4L13 17Z";

interface CupGraphicProps {
  /** Fill fraction from 0 to 1. */
  level: number;
  className?: string;
}

export function CupGraphic({ level, className = "" }: CupGraphicProps) {
  const clipId = useId();
  const clamped = Math.max(0, Math.min(1, level));
  const translateY = ((1 - clamped) * 40).toFixed(2);

  return (
    <svg className={`cup ${className}`.trim()} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <clipPath id={clipId}>
          <path d={CUP_PATH} />
        </clipPath>
      </defs>
      <path className="handle" d="M50 24h3.6a8 8 0 0 1 0 16H48.6" />
      <g clipPath={`url(#${clipId})`}>
        <rect
          className="liquid"
          x="9"
          y="22"
          width="46"
          height="42"
          style={{ transform: `translateY(${translateY}px)` }}
        />
      </g>
      <path className="body" d={CUP_PATH} />
      <path className="rim" d="M11.4 17h41.2" />
    </svg>
  );
}
