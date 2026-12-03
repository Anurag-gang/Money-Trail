const NODES = [
  { x: 260, y: 148, r: 7, tone: "origin" },
  { x: 196, y: 92, r: 4, tone: "mid" },
  { x: 180, y: 196, r: 4.5, tone: "mid" },
  { x: 322, y: 84, r: 4, tone: "mid" },
  { x: 336, y: 208, r: 4.5, tone: "mid" },
  { x: 120, y: 132, r: 3.5, tone: "mid" },
  { x: 106, y: 62, r: 3, tone: "mid" },
  { x: 402, y: 132, r: 3.5, tone: "mid" },
  { x: 430, y: 62, r: 3, tone: "mid" },
  { x: 74, y: 218, r: 3, tone: "mid" },
  { x: 246, y: 36, r: 3, tone: "mid" },
  { x: 448, y: 214, r: 3.5, tone: "dest" },
  { x: 52, y: 30, r: 3, tone: "dest" },
  { x: 480, y: 24, r: 3, tone: "dest" },
] as const;

const EDGES: Array<[number, number]> = [
  [0, 1],
  [0, 2],
  [0, 3],
  [0, 4],
  [1, 5],
  [1, 6],
  [2, 5],
  [2, 9],
  [3, 7],
  [3, 8],
  [4, 7],
  [4, 11],
  [6, 12],
  [8, 13],
  [5, 6],
  [7, 8],
  [2, 4],
  [1, 3],
];

const TONES: Record<string, string> = {
  origin: "#0e9f9a",
  mid: "#d98e04",
  dest: "#d1445a",
};

/**
 * Static SVG fallback for the 3D network. Rendered on the server, before
 * hydration and whenever the visitor prefers reduced motion.
 */
export function NetworkFallback({ className }: { className?: string }) {
  return (
    <div className={className}>
      <svg
        viewBox="0 0 520 260"
        role="img"
        aria-label="Diagram of a transaction trail from an origin account through intermediary accounts to a destination account"
        className="h-full w-full"
      >
        <defs>
          <radialGradient id="network-glow" cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor="#2f55f5" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#2f55f5" stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width="520" height="260" fill="url(#network-glow)" />

        <g stroke="#c2c7d0" strokeWidth="1.1" strokeOpacity="0.9">
          {EDGES.map(([from, to]) => (
            <line
              key={`${from}-${to}`}
              x1={NODES[from].x}
              y1={NODES[from].y}
              x2={NODES[to].x}
              y2={NODES[to].y}
            />
          ))}
        </g>

        <g>
          {NODES.map((node, index) => (
            <g key={index}>
              {node.tone !== "mid" && (
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={node.r * 2.6}
                  fill={TONES[node.tone]}
                  opacity="0.12"
                />
              )}
              <circle
                cx={node.x}
                cy={node.y}
                r={node.r}
                fill={TONES[node.tone]}
                stroke="#ffffff"
                strokeWidth="1.5"
              />
            </g>
          ))}
        </g>

        <g fontFamily="var(--font-geist-mono), monospace" fontSize="8" fill="#6b7280">
          <text x="260" y="176" textAnchor="middle">
            ORIGIN
          </text>
          <text x="448" y="232" textAnchor="middle">
            DESTINATION
          </text>
        </g>
      </svg>
    </div>
  );
}
