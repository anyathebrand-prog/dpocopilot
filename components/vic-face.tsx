import { useId } from "react";

// Vic, the DPO Copilot guide: a friendly pilot in a leather flying cap with goggles and a white scarf. Drawn here so it scales and needs no image file.
export function VicFace({ size = 56, className = "" }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, ""); // ids unique per face, so several on a page don't clash
  return (
    <svg className={`vic-face ${className}`} width={size} height={size} viewBox="0 0 120 120" role="img" aria-label="Vic">
      <defs>
        <clipPath id={`vic-clip-${id}`}><circle cx="60" cy="60" r="60" /></clipPath>
        <linearGradient id={`vic-sky-${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3b82c4" /><stop offset="1" stopColor="#1d4f80" /></linearGradient>
        <linearGradient id={`vic-cap-${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7a4e2d" /><stop offset="1" stopColor="#5b3a22" /></linearGradient>
      </defs>
      <g clipPath={`url(#vic-clip-${id})`}>
        <rect width="120" height="120" fill={`url(#vic-sky-${id})`} />
        <path d="M18 34 q6 -5 12 0 q5 -4 10 0 z M84 22 q5 -4 10 0 q4 -3 8 0 z" fill="#fff" opacity=".35" />
        {/* jacket and scarf */}
        <path d="M10 124 C14 102 34 95 60 95 C86 95 106 102 110 124 Z" fill="#6b4226" />
        <path d="M48 96 L60 112 L72 96 Z" fill="#f3e3c7" />
        <rect x="51" y="82" width="18" height="16" rx="6" fill="#8a5434" />
        <path d="M42 95 C50 103 70 103 78 95 L80 101 C70 110 50 110 40 101 Z" fill="#fff" />
        <path d="M67 104 L77 121 L66 118 Z" fill="#f1f3f7" />
        {/* head */}
        <ellipse cx="60" cy="66" rx="23" ry="26" fill="#a0673f" />
        <g className="vic-eyes">
          <ellipse cx="51" cy="68" rx="3" ry="3.6" fill="#1b1b1b" />
          <ellipse cx="69" cy="68" rx="3" ry="3.6" fill="#1b1b1b" />
          <circle cx="52.1" cy="66.8" r="1" fill="#fff" />
          <circle cx="70.1" cy="66.8" r="1" fill="#fff" />
        </g>
        <path d="M46.5 61.5 q4.5 -3 9 0 M64.5 61.5 q4.5 -3 9 0" stroke="#3a2416" strokeWidth="2" fill="none" strokeLinecap="round" />
        <path d="M60 70 c-2 4.5 -1.2 6.6 2.2 6.6" stroke="#6e4127" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <circle cx="45.5" cy="77" r="3.6" fill="#e07a5f" opacity=".35" />
        <circle cx="74.5" cy="77" r="3.6" fill="#e07a5f" opacity=".35" />
        <path d="M51 80.5 Q60 90 69 80.5 Q60 84.5 51 80.5 Z" fill="#5a2a1a" />
        {/* flying cap with ear flaps */}
        <path d="M35 80 L35 64 C35 44 46 33 60 33 C74 33 85 44 85 64 L85 80 C85 84 79 84 79 80 L79 61 C79 53 70 50.5 60 50.5 C50 50.5 41 53 41 61 L41 80 C41 84 35 84 35 80 Z" fill={`url(#vic-cap-${id})`} />
        <path d="M60 33.5 L60 50" stroke="#4a2e1a" strokeWidth="1.6" />
        {/* goggles pushed up on the cap */}
        <rect x="35" y="42" width="50" height="5" rx="2.5" fill="#2f2a26" />
        <circle cx="50" cy="44.5" r="7.6" fill="#bfe6ff" stroke="#c9a227" strokeWidth="3" />
        <circle cx="70" cy="44.5" r="7.6" fill="#bfe6ff" stroke="#c9a227" strokeWidth="3" />
        <path d="M46 41.5 q2.5 -2.2 5 -1.2 M66 41.5 q2.5 -2.2 5 -1.2" stroke="#fff" strokeWidth="1.6" fill="none" strokeLinecap="round" />
        <rect x="57.2" y="43" width="5.6" height="3" rx="1.5" fill="#c9a227" />
      </g>
    </svg>
  );
}
