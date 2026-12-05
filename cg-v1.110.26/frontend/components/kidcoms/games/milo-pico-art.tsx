/**
 * Milo (sea otter) and Pico (tern) in the series' flat game style (Look 1,
 * in Look 3 colours): see docs/milo-pico/designs/look1-bright-shapes.png.
 * Each holds half of the glowing pocket stone. Decoration only.
 */

export const MP = {
  otter: '#6B4A3A',
  otterDark: '#4E3428',
  face: '#F2D3A8',
  nose: '#3A2620',
  ternWhite: '#FFFFFF',
  ternGrey: '#C9D3DE',
  cap: '#24345C',
  beak: '#E2412E',
  satchel: '#8A5A3B',
  stone: '#9AA0A6',
  glow: '#F7B731',
};

/** Half of the pocket stone; `side` picks the left or right half. */
export function StoneHalf({ side, glow, x, y, s = 1 }: { side: 'left' | 'right'; glow: boolean; x: number; y: number; s?: number }) {
  const d = side === 'left'
    ? 'M0 -14C-10 -14 -16 -6 -16 2C-16 10 -9 15 0 15L-3 9L2 4L-2 -2L3 -8Z'
    : 'M0 -14C10 -14 16 -6 16 2C16 10 9 15 0 15L-3 9L2 4L-2 -2L3 -8Z';
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      {glow && <circle r={22} fill={MP.glow} opacity={0.35} />}
      <path d={d} fill={MP.stone} stroke="#5E6369" strokeWidth={1.5} />
      <path d="M0 -14L3 -8L-2 -2L2 4L-3 9L0 15" fill="none" stroke={MP.glow} strokeWidth={glow ? 3.5 : 2} strokeLinejoin="round" />
    </g>
  );
}

/** Milo standing, holding his half of the stone. Origin at his feet, about 110 tall. */
export function Milo({ x, y, glow = false, s = 1 }: { x: number; y: number; glow?: boolean; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-14 -8C-40 -2 -46 10 -30 12C-20 12 -12 4 -8 -2Z" fill={MP.otter} />
      <ellipse cx={0} cy={-38} rx={26} ry={36} fill={MP.otter} />
      <ellipse cx={-10} cy={-2} rx={11} ry={6} fill={MP.otterDark} />
      <ellipse cx={11} cy={-2} rx={11} ry={6} fill={MP.otterDark} />
      <circle cx={-20} cy={-92} r={6} fill={MP.otterDark} />
      <circle cx={20} cy={-92} r={6} fill={MP.otterDark} />
      <ellipse cx={0} cy={-78} rx={24} ry={21} fill={MP.otter} />
      <ellipse cx={0} cy={-80} rx={20} ry={17} fill={MP.face} />
      <circle cx={-8} cy={-84} r={3.4} fill={MP.nose} />
      <circle cx={8} cy={-84} r={3.4} fill={MP.nose} />
      <circle cx={-7} cy={-85} r={1.1} fill="#fff" />
      <circle cx={9} cy={-85} r={1.1} fill="#fff" />
      <path d="M-5 -77Q0 -73 5 -77Q4 -71 0 -70Q-4 -71 -5 -77Z" fill={MP.nose} />
      <path d="M-4 -68Q0 -65 4 -68" fill="none" stroke={MP.nose} strokeWidth={1.5} strokeLinecap="round" />
      <g stroke="#fff" strokeWidth={1} opacity={0.9}>
        <line x1={-9} y1={-73} x2={-24} y2={-76} /><line x1={-9} y1={-71} x2={-24} y2={-69} />
        <line x1={9} y1={-73} x2={24} y2={-76} /><line x1={9} y1={-71} x2={24} y2={-69} />
      </g>
      <StoneHalf side="left" glow={glow} x={6} y={-38} s={0.9} />
      <ellipse cx={14} cy={-34} rx={8} ry={6} fill={MP.otterDark} />
    </g>
  );
}

/** Pico standing, satchel on, holding her half of the stone. Origin at her feet, about 90 tall. */
export function Pico({ x, y, glow = false, s = 1 }: { x: number; y: number; glow?: boolean; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-4 -6L-6 0M4 -6L6 0" stroke={MP.beak} strokeWidth={3} strokeLinecap="round" />
      <path d="M8 -40C30 -46 40 -36 44 -30C30 -32 20 -28 12 -22Z" fill={MP.ternGrey} />
      <ellipse cx={0} cy={-30} rx={20} ry={24} fill={MP.ternWhite} stroke="#DDE3EA" strokeWidth={1.5} />
      <path d="M-18 -40L18 -14" stroke={MP.satchel} strokeWidth={3} />
      <rect x={10} y={-20} width={14} height={11} rx={3} fill={MP.satchel} />
      <circle cx={0} cy={-62} r={17} fill={MP.ternWhite} stroke="#DDE3EA" strokeWidth={1.5} />
      <path d="M-17 -64C-17 -82 17 -82 17 -64Z" fill={MP.cap} />
      <rect x={-20} y={-66} width={40} height={5} rx={2.5} fill={MP.cap} />
      <path d="M-7 -55Q-5 -58 -3 -55" fill="none" stroke="#1F2328" strokeWidth={2.2} strokeLinecap="round" />
      <path d="M4 -55Q6 -58 8 -55" fill="none" stroke="#1F2328" strokeWidth={2.2} strokeLinecap="round" />
      <path d="M-4 -51L-22 -47L-4 -45Z" fill={MP.beak} />
      <path d="M-14 -40C-34 -42 -40 -30 -42 -24C-30 -28 -22 -26 -14 -20Z" fill={MP.ternGrey} />
      <StoneHalf side="right" glow={glow} x={-12} y={-26} s={0.8} />
    </g>
  );
}
