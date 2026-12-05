/**
 * The pictures for Spot It Together, drawn in code (800 × 520). Each scene
 * is a background plus spots; each spot is drawn in the look a round gives
 * it (see SI_SPOTS in lib/games/spot-it.ts: names, sizes and boxes must
 * match what is drawn here). Flat shapes in the kid palette, no text.
 */

import type { ReactNode } from 'react';
import type { SIScene } from '@/lib/games/spot-it';

type Spot = (look: number) => ReactNode;

const OUT = '#3B3A4A';
const sw = { stroke: OUT, strokeWidth: 3, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };

// ── Kitchen ──────────────────────────────────────────────────────────────

function KitchenBack() {
  return (
    <g>
      <rect width={800} height={520} fill="#FCEFD9" />
      <g opacity={0.35}>{Array.from({ length: 16 }, (_, i) => <rect key={i} x={i * 50} y={0} width={25} height={420} fill="#F6E1BF" />)}</g>
      {/* Back counter with drawers, the stove and a shelf for the jar. */}
      <rect x={0} y={258} width={480} height={20} fill="#C98B52" {...sw} />
      <rect x={0} y={278} width={480} height={142} fill="#E3B27A" {...sw} />
      {[0, 120, 240, 360].map((x) => <g key={x}><rect x={x + 12} y={292} width={96} height={110} rx={8} fill="#EDC28F" {...sw} /><circle cx={x + 60} cy={310} r={5} fill={OUT} /></g>)}
      <rect x={170} y={248} width={130} height={12} rx={3} fill="#5B6270" {...sw} />
      <rect x={365} y={240} width={100} height={10} rx={3} fill="#A8703F" {...sw} />
      {/* Floor tiles. */}
      <rect x={0} y={420} width={800} height={100} fill="#E7C9A0" />
      {Array.from({ length: 9 }, (_, i) => <line key={i} x1={i * 100} y1={420} x2={i * 100 - 40} y2={520} stroke="#D2AF83" strokeWidth={3} />)}
      <line x1={0} y1={468} x2={800} y2={468} stroke="#D2AF83" strokeWidth={3} />
      <line x1={0} y1={420} x2={800} y2={420} stroke={OUT} strokeWidth={3} />
      {/* Table. */}
      <rect x={120} y={378} width={420} height={16} rx={6} fill="#B5794A" {...sw} />
      <rect x={140} y={394} width={14} height={66} fill="#9A6439" {...sw} />
      <rect x={506} y={394} width={14} height={66} fill="#9A6439" {...sw} />
      {/* Window frame (the view is a spot) and a shelf for the plant. */}
      <rect x={512} y={32} width={216} height={166} rx={10} fill="#FFFFFF" {...sw} />
      <rect x={500} y={196} width={240} height={12} rx={4} fill="#FFFFFF" {...sw} />
      <rect x={716} y={318} width={84} height={10} fill="#A8703F" {...sw} />
    </g>
  );
}

const KITCHEN: Spot[] = [
  // the window
  (look) => (
    <g>
      <rect x={522} y={42} width={196} height={146} fill={['#9FDCF5', '#23305C', '#9AA9B8'][look]} />
      {look === 0 && <><circle cx={680} cy={78} r={20} fill="#FFD25C" /><rect x={556} y={130} width={10} height={58} fill="#7A5636" /><circle cx={561} cy={120} r={28} fill="#5DAA57" /><circle cx={540} cy={186} r={0} /></>}
      {look === 1 && <><path d="M690 70a20 20 0 1 0 14 30a16 16 0 1 1 -14 -30z" fill="#F7E7A0" />{[[560, 70], [600, 110], [640, 60], [580, 150], [660, 140]].map(([x, y]) => <circle key={x} cx={x} cy={y} r={3} fill="#FFFFFF" />)}</>}
      {look === 2 && <><ellipse cx={620} cy={80} rx={60} ry={24} fill="#E9EEF2" /><ellipse cx={660} cy={70} rx={36} ry={20} fill="#E9EEF2" />{[560, 590, 620, 650, 680].map((x, i) => <line key={x} x1={x} y1={110 + (i % 2) * 14} x2={x - 8} y2={130 + (i % 2) * 14} stroke="#3F8FCF" strokeWidth={4} strokeLinecap="round" />)}</>}
      <line x1={620} y1={42} x2={620} y2={188} stroke="#FFFFFF" strokeWidth={8} />
      <line x1={522} y1={115} x2={718} y2={115} stroke="#FFFFFF" strokeWidth={8} />
      <rect x={522} y={42} width={196} height={146} fill="none" {...sw} />
    </g>
  ),
  // the clock
  (look) => {
    const [h, m] = [[90, 0], [270, 0], [0, 0]][look];
    const hand = (deg: number, len: number, w: number) => {
      const a = ((deg - 90) * Math.PI) / 180;
      return <line x1={425} y1={85} x2={425 + Math.cos(a) * len} y2={85 + Math.sin(a) * len} stroke={OUT} strokeWidth={w} strokeLinecap="round" />;
    };
    return (
      <g>
        <circle cx={425} cy={85} r={40} fill="#FFFFFF" {...sw} strokeWidth={5} />
        {Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return <circle key={i} cx={425 + Math.cos(a) * 31} cy={85 + Math.sin(a) * 31} r={i % 3 ? 1.8 : 3.2} fill={OUT} />; })}
        {hand(h, 18, 5)}{hand(m, 28, 3)}
        <circle cx={425} cy={85} r={4} fill="#E2412E" />
      </g>
    );
  },
  // the cat
  (look) => look === 2 ? (
    <g><ellipse cx={635} cy={470} rx={68} ry={22} fill="#8C6BB1" {...sw} /><ellipse cx={635} cy={464} rx={52} ry={12} fill="#B39BD0" /></g>
  ) : (
    <g>
      <ellipse cx={635} cy={470} rx={68} ry={22} fill="#8C6BB1" {...sw} />
      <ellipse cx={630} cy={448} rx={52} ry={30} fill={look ? '#9AA3AD' : '#F2A33A'} {...sw} />
      <path d="M676 452q30 4 18 -24" fill="none" stroke={look ? '#9AA3AD' : '#F2A33A'} strokeWidth={10} strokeLinecap="round" />
      <circle cx={588} cy={430} r={22} fill={look ? '#9AA3AD' : '#F2A33A'} {...sw} />
      <path d="M570 418l-4 -20l16 12zM598 412l10 -18l2 20z" fill={look ? '#9AA3AD' : '#F2A33A'} {...sw} />
      <path d="M578 430q4 4 8 0M592 430q4 4 8 0" fill="none" stroke={OUT} strokeWidth={2.5} strokeLinecap="round" />
      <circle cx={589} cy={438} r={2.5} fill="#E2412E" />
      {!look && <path d="M615 425q6 10 0 22M635 422q6 12 0 26" fill="none" stroke="#D9862A" strokeWidth={4} strokeLinecap="round" />}
    </g>
  ),
  // the fruit bowl
  (look) => (
    <g>
      {look === 0 && [[175, 345], [205, 335], [235, 345], [190, 322], [222, 320]].map(([x, y]) => <g key={x + y}><circle cx={x} cy={y} r={15} fill="#E2412E" {...sw} /><line x1={x} y1={y - 15} x2={x + 3} y2={y - 22} stroke="#7A5636" strokeWidth={3} /></g>)}
      {look === 1 && <g>{[0, 1, 2].map((i) => (
        <g key={i} transform={`rotate(${-14 + i * 14} 210 352)`}>
          <path d="M168 344Q210 288 252 344Q210 316 168 344Z" fill="#F7D046" {...sw} strokeWidth={2.5} />
          <path d="M250 342l8 -6" stroke="#7A5636" strokeWidth={4} strokeLinecap="round" />
        </g>
      ))}</g>}
      {look === 2 && [[178, 345], [210, 338], [242, 345], [195, 318], [228, 318]].map(([x, y]) => <g key={x + y}><circle cx={x} cy={y} r={15} fill="#F28C28" {...sw} /><circle cx={x + 2} cy={y - 13} r={2.5} fill="#4E9A5B" /></g>)}
      <path d="M145 345h130q-10 34 -65 34q-55 0 -65 -34z" fill="#4FA3C7" {...sw} />
      <path d="M160 356h100" stroke="#FFFFFF" strokeWidth={4} opacity={0.6} />
    </g>
  ),
  // the kettle
  (look) => {
    const c = ['#E2412E', '#3F7FD9', '#3FA35C'][look];
    return (
      <g>
        <path d="M60 256q-8 -62 40 -70q48 8 40 70z" fill={c} {...sw} />
        <path d="M58 206l-16 -18q-4 10 6 30" fill={c} {...sw} />
        <path d="M74 186q26 -26 52 0" fill="none" stroke={OUT} strokeWidth={6} strokeLinecap="round" />
        <circle cx={100} cy={180} r={7} fill={OUT} />
        <ellipse cx={88} cy={214} rx={10} ry={16} fill="#FFFFFF" opacity={0.4} />
      </g>
    );
  },
  // the plant
  (look) => (
    <g>
      <path d="M740 318l6 -40h34l6 40z" fill="#C95F45" {...sw} />
      {[-60, -30, 0, 30, 60].map((deg) => <ellipse key={deg} cx={763} cy={252} rx={8} ry={26} fill="#4E9A5B" {...sw} strokeWidth={2} transform={`rotate(${deg} 763 280)`} />)}
      {look === 1 && [[745, 222], [763, 196], [785, 220]].map(([x, y]) => <g key={x}>{[0, 72, 144, 216, 288].map((a) => <circle key={a} cx={x + Math.cos((a * Math.PI) / 180) * 7} cy={y + Math.sin((a * Math.PI) / 180) * 7} r={5} fill="#F28DB2" />)}<circle cx={x} cy={y} r={4} fill="#F7D046" /></g>)}
    </g>
  ),
  // the pot
  (look) => (
    <g>
      {look === 0 && [200, 235, 270].map((x) => <path key={x} d={`M${x} 190q-12 -12 0 -24q12 -12 0 -24`} fill="none" stroke="#B9C4CF" strokeWidth={5} strokeLinecap="round" />)}
      <rect x={190} y={196} width={90} height={54} rx={10} fill="#6E7A8A" {...sw} />
      <rect x={176} y={206} width={16} height={8} rx={3} fill={OUT} />
      <rect x={278} y={206} width={16} height={8} rx={3} fill={OUT} />
      {look === 1 && <><path d="M186 198q49 -26 98 0z" fill="#8995A5" {...sw} /><circle cx={235} cy={182} r={6} fill={OUT} /></>}
    </g>
  ),
  // the mug
  (look) => (
    <g>
      {look === 0 && <line x1={344} y1={336} x2={360} y2={318} stroke="#9AA3AD" strokeWidth={5} strokeLinecap="round" />}
      <rect x={318} y={336} width={40} height={42} rx={6} fill="#F7D046" {...sw} />
      <path d="M358 346q14 2 12 14q-2 10 -12 10" fill="none" stroke={OUT} strokeWidth={4} />
      <circle cx={338} cy={357} r={7} fill="#E2412E" />
    </g>
  ),
  // the fish bowl
  (look) => (
    <g>
      <circle cx={465} cy={338} r={40} fill="#BFE6F5" {...sw} />
      <path d="M430 330h70" stroke="#7FC5E6" strokeWidth={3} />
      {[[452, 345], [478, 356], [470, 322]].slice(0, look + 1).map(([x, y], i) => (
        <g key={i}><ellipse cx={x} cy={y} rx={10} ry={6} fill="#F28C28" /><path d={`M${x + 9} ${y}l8 -6v12z`} fill="#F28C28" /><circle cx={x - 5} cy={y - 1} r={1.6} fill={OUT} /></g>
      ))}
      <rect x={440} y={296} width={50} height={8} rx={4} fill="#FFFFFF" {...sw} />
    </g>
  ),
  // the cupboard
  (look) => (
    <g>
      <rect x={36} y={26} width={188} height={98} rx={6} fill="#E3B27A" {...sw} />
      {look === 1 ? (
        <>
          <rect x={44} y={34} width={84} height={82} fill="#7A5636" />
          {[50, 70, 90].map((y) => <rect key={y} x={52} y={y} width={68} height={10} rx={5} fill="#FFFFFF" {...sw} strokeWidth={2} />)}
          <path d="M44 34l-24 10v78l24 -6z" fill="#EDC28F" {...sw} />
        </>
      ) : <rect x={44} y={34} width={84} height={82} rx={4} fill="#EDC28F" {...sw} />}
      <rect x={132} y={34} width={84} height={82} rx={4} fill="#EDC28F" {...sw} />
      {look === 0 && <circle cx={118} cy={75} r={5} fill={OUT} />}
      <circle cx={142} cy={75} r={5} fill={OUT} />
    </g>
  ),
  // the rug
  (look) => (
    <g>
      <rect x={246} y={458} width={248} height={46} rx={20} fill="#5E7FB8" {...sw} />
      {look === 0 && [270, 310, 350, 390, 430, 470].map((x) => <rect key={x} x={x - 6} y={462} width={12} height={38} fill="#F7D046" />)}
      {look === 1 && [280, 320, 360, 400, 440].flatMap((x) => [<circle key={`a${x}`} cx={x} cy={472} r={6} fill="#F7D046" />, <circle key={`b${x}`} cx={x + 20} cy={490} r={6} fill="#F7D046" />])}
      {look === 2 && <path d="M262 490l20 -20l20 20l20 -20l20 20l20 -20l20 20l20 -20l20 20l20 -20l20 20l20 -20" fill="none" stroke="#F7D046" strokeWidth={6} strokeLinejoin="round" />}
    </g>
  ),
  // the cookie jar
  (look) => (
    <g>
      <rect x={386} y={176} width={58} height={62} rx={12} fill="#DDF1F8" {...sw} opacity={0.95} />
      {look === 0 && [[400, 222], [420, 226], [410, 204], [430, 206]].map(([x, y]) => <g key={x + y}><circle cx={x} cy={y} r={10} fill="#C98B52" {...sw} strokeWidth={2} /><circle cx={x - 3} cy={y - 2} r={1.6} fill={OUT} /><circle cx={x + 3} cy={y + 2} r={1.6} fill={OUT} /></g>)}
      <rect x={392} y={166} width={46} height={12} rx={5} fill="#E2412E" {...sw} />
    </g>
  ),
];

// ── Beach ────────────────────────────────────────────────────────────────

function BeachBack() {
  return (
    <g>
      <defs>
        <linearGradient id="si-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7FD0F2" /><stop offset="1" stopColor="#D9F3FB" /></linearGradient>
      </defs>
      <rect width={800} height={230} fill="url(#si-sky)" />
      <rect y={220} width={800} height={120} fill="#3FA9D6" />
      {[240, 268, 296].map((y, i) => <path key={y} d={`M${i * 30} ${y}q25 -8 50 0t50 0t50 0t50 0t50 0t50 0t50 0t50 0t50 0t50 0t50 0t50 0t50 0t50 0t50 0t50 0t50 0`} fill="none" stroke="#FFFFFF" strokeWidth={3} opacity={0.6} />)}
      <path d="M0 330q200 -24 400 0t400 0v190h-800z" fill="#F6DFA4" />
      {Array.from({ length: 40 }, (_, i) => <circle key={i} cx={(i * 197) % 800} cy={360 + ((i * 53) % 150)} r={2} fill="#E3C47E" />)}
      {/* The headland under the lighthouse. */}
      <path d="M660 300q40 -30 140 -20v40h-150z" fill="#8C98A4" {...sw} />
    </g>
  );
}

/** The umbrella's canopy: a dome with a scalloped edge. */
const UMBRELLA = `M64 236A92 78 0 0 1 248 236${Array.from({ length: 6 }, (_, k) => {
  const x0 = 248 - (k * 184) / 6, x1 = 248 - ((k + 1) * 184) / 6;
  return `Q${(x0 + x1) / 2} 226 ${x1} 236`;
}).join('')}Z`;

const BEACH: Spot[] = [
  // the sun
  (look) => (
    <g>
      {Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2; return <line key={i} x1={690 + Math.cos(a) * 50} y1={90 + Math.sin(a) * 50} x2={690 + Math.cos(a) * 66} y2={90 + Math.sin(a) * 66} stroke="#F7B731" strokeWidth={6} strokeLinecap="round" />; })}
      <circle cx={690} cy={90} r={42} fill="#FFD25C" {...sw} />
      {look === 1 && <><rect x={660} y={76} width={26} height={16} rx={6} fill={OUT} /><rect x={694} y={76} width={26} height={16} rx={6} fill={OUT} /><line x1={686} y1={82} x2={694} y2={82} stroke={OUT} strokeWidth={3} /></>}
      {look !== 1 && <><circle cx={676} cy={84} r={4} fill={OUT} /><circle cx={704} cy={84} r={4} fill={OUT} /></>}
      <path d="M674 104q16 12 32 0" fill="none" stroke={OUT} strokeWidth={3} strokeLinecap="round" />
      {look === 2 && <g><ellipse cx={700} cy={122} rx={58} ry={24} fill="#FFFFFF" {...sw} /><ellipse cx={668} cy={110} rx={30} ry={22} fill="#FFFFFF" /><ellipse cx={720} cy={106} rx={30} ry={20} fill="#FFFFFF" /></g>}
    </g>
  ),
  // the boat
  (look) => {
    const sail = ['#E2412E', '#3F7FD9', '#F7D046'][look];
    return (
      <g>
        <line x1={364} y1={100} x2={364} y2={200} stroke={OUT} strokeWidth={4} />
        <path d="M368 104l52 86h-52z" fill={sail} {...sw} />
        <path d="M360 120l-46 70h46z" fill="#FFFFFF" {...sw} />
        <path d="M304 200h124l-16 18h-92z" fill="#8A5A3B" {...sw} />
      </g>
    );
  },
  // the crab
  (look) => look === 2 ? (
    <g>{[[620, 470], [640, 482], [660, 470], [680, 482]].map(([x, y]) => <circle key={x} cx={x} cy={y} r={3} fill="#E3C47E" />)}</g>
  ) : (
    <g>
      {[-1, 1].map((d) => <g key={d}>{[0, 1, 2].map((k) => <line key={k} x1={655 + d * 24} y1={470 + k * 6} x2={655 + d * 44} y2={478 + k * 8} stroke={look ? '#F28C28' : '#E2412E'} strokeWidth={4} strokeLinecap="round" />)}</g>)}
      <ellipse cx={655} cy={468} rx={30} ry={20} fill={look ? '#F28C28' : '#E2412E'} {...sw} />
      {[-1, 1].map((d) => <path key={d} d={`M${655 + d * 26} 456q${d * 18} -12 ${d * 14} -28q${-d * 10} 8 ${-d * 4} 14`} fill={look ? '#F28C28' : '#E2412E'} {...sw} />)}
      <line x1={647} y1={450} x2={645} y2={438} stroke={OUT} strokeWidth={3} /><line x1={663} y1={450} x2={665} y2={438} stroke={OUT} strokeWidth={3} />
      <circle cx={645} cy={436} r={4} fill="#FFFFFF" {...sw} strokeWidth={2} /><circle cx={665} cy={436} r={4} fill="#FFFFFF" {...sw} strokeWidth={2} />
      <path d="M648 474q7 5 14 0" fill="none" stroke={OUT} strokeWidth={2.5} strokeLinecap="round" />
    </g>
  ),
  // the umbrella
  (look) => {
    const [a, b] = [['#E2412E', '#FFFFFF'], ['#3F7FD9', '#F7D046'], ['#3FA35C', '#F28DB2']][look];
    return (
      <g>
        <line x1={155} y1={226} x2={150} y2={388} stroke="#8A5A3B" strokeWidth={6} strokeLinecap="round" />
        <defs><clipPath id={`si-umbrella-${look}`}><path d={UMBRELLA} /></clipPath></defs>
        <path d={UMBRELLA} fill={a} />
        <g clipPath={`url(#si-umbrella-${look})`}>
          {[1, 3, 5].map((k) => <path key={k} d={`M156 158L${64 + (k * 184) / 6} 250L${64 + ((k + 1) * 184) / 6} 250Z`} fill={b} />)}
        </g>
        {[1, 2, 3, 4, 5].map((k) => <line key={k} x1={156} y1={158} x2={64 + (k * 184) / 6} y2={236} stroke={OUT} strokeWidth={2} />)}
        <path d={UMBRELLA} fill="none" {...sw} />
        <circle cx={156} cy={156} r={6} fill={OUT} />
      </g>
    );
  },
  // the sandcastle
  (look) => (
    <g>
      <path d="M410 446v-52h24v-14h16v14h16v-30h24v30h16v-14h16v14h20v52z" fill="#E8C27A" {...sw} />
      <rect x={455} y={412} width={22} height={34} rx={11} fill="#B88A4A" />
      {look === 0 && <><line x1={478} y1={364} x2={478} y2={336} stroke={OUT} strokeWidth={3} /><path d="M478 336l26 8l-26 8z" fill="#E2412E" {...sw} strokeWidth={2} /></>}
    </g>
  ),
  // the seagulls
  (look) => (
    <g>{[[150, 60], [205, 45], [250, 78]].slice(0, look + 1).map(([x, y]) => <path key={x} d={`M${x - 22} ${y}q11 -14 22 0q11 -14 22 0`} fill="none" stroke={OUT} strokeWidth={4} strokeLinecap="round" />)}</g>
  ),
  // the beach ball
  (look) => {
    const c = [['#E2412E', '#3F7FD9'], ['#3FA35C', '#F7D046'], ['#8C6BB1', '#F28C28']][look];
    return (
      <g>
        <circle cx={335} cy={446} r={30} fill="#FFFFFF" {...sw} />
        <path d="M335 416q-22 30 0 60q-12 -30 0 -60z" fill={c[0]} />
        <path d="M335 416q22 30 0 60q12 -30 0 -60z" fill={c[1]} />
        <path d="M306 440q29 -8 58 0q-29 -2 -58 0z" fill={c[0]} />
        <circle cx={335} cy={446} r={30} fill="none" {...sw} />
      </g>
    );
  },
  // the starfish
  (look) => (
    <g>{[[562, 470, 14], [590, 492, 11], [590, 455, 10]].slice(0, look + 1).map(([x, y, r]) => (
      <path key={x + y} d={Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? r * 0.45 : r; return `${i ? 'L' : 'M'}${x + Math.cos(a) * rr} ${y + Math.sin(a) * rr}`; }).join('') + 'Z'} fill="#F28C28" {...sw} strokeWidth={2} />
    ))}</g>
  ),
  // the kite
  (look) => look === 1 ? null : (
    <g>
      <path d="M505 30l36 40l-36 50l-36 -50z" fill="#8C6BB1" {...sw} />
      <path d="M505 30v90M469 70h72" stroke="#FFFFFF" strokeWidth={3} />
      <path d="M505 120q-12 14 4 24q14 10 -2 22" fill="none" stroke={OUT} strokeWidth={2.5} />
      {[132, 148, 162].map((y, i) => <path key={y} d={`M${500 + (i % 2) * 8} ${y}l8 -5v10z`} fill="#F7D046" />)}
    </g>
  ),
  // the towel
  (look) => (
    <g>
      <rect x={66} y={430} width={188} height={62} rx={8} fill="#F28DB2" {...sw} transform="rotate(-3 160 461)" />
      <g transform="rotate(-3 160 461)">
        {look === 0 && [90, 130, 170, 210].map((x) => <rect key={x} x={x} y={430} width={16} height={62} fill="#FFFFFF" />)}
        {look === 1 && [[95, 446], [135, 476], [175, 446], [215, 476], [115, 470], [195, 452]].map(([x, y]) => <circle key={x + y} cx={x} cy={y} r={7} fill="#FFFFFF" />)}
        {look === 2 && [0, 1, 2, 3, 4, 5].flatMap((i) => [0, 1].map((j) => ((i + j) % 2 ? <rect key={`${i}${j}`} x={66 + i * 31.3} y={430 + j * 31} width={31.3} height={31} fill="#FFFFFF" /> : null)))}
        <rect x={66} y={430} width={188} height={62} rx={8} fill="none" {...sw} />
      </g>
    </g>
  ),
  // the lighthouse
  (look) => {
    const c = ['#E2412E', '#3F7FD9', '#3FA35C'][look];
    return (
      <g>
        <path d="M716 296l8 -100h22l8 100z" fill="#FFFFFF" {...sw} />
        <path d="M719 262l3 -26h26l3 26z" fill={c} />
        <path d="M714 296l2 -16h38l2 16z" fill={c} />
        <path d="M722 214h26l1 -12h-28z" fill={c} />
        <rect x={720} y={176} width={30} height={22} rx={4} fill="#FFE9A8" {...sw} />
        <path d="M716 176l19 -14l19 14z" fill={OUT} />
      </g>
    );
  },
  // the bucket
  (look) => {
    const c = ['#3F7FD9', '#E2412E', '#3FA35C'][look];
    return (
      <g>
        <path d="M566 350l6 44h36l6 -44z" fill={c} {...sw} />
        <path d="M570 352q20 -36 40 0" fill="none" stroke={OUT} strokeWidth={3} />
        <rect x={562} y={344} width={56} height={10} rx={4} fill={c} {...sw} />
      </g>
    );
  },
];

// ── Space station ────────────────────────────────────────────────────────

function SpaceBack() {
  return (
    <g>
      <rect width={800} height={520} fill="#2B3561" />
      {/* A long window onto space. */}
      <rect x={20} y={24} width={760} height={200} rx={28} fill="#0E1433" stroke="#9AA6C8" strokeWidth={8} />
      {Array.from({ length: 50 }, (_, i) => <circle key={i} cx={40 + ((i * 151) % 720)} cy={40 + ((i * 67) % 170)} r={i % 5 ? 1.5 : 2.5} fill="#FFFFFF" opacity={0.85} />)}
      {[200, 400, 600].map((x) => <rect key={x} x={x - 4} y={24} width={8} height={200} fill="#9AA6C8" />)}
      {/* Wall panels, a desk and the floor grid. */}
      {[0, 200, 400, 600].map((x) => <rect key={x} x={x + 8} y={236} width={184} height={196} rx={14} fill="#34407A" />)}
      <rect x={280} y={350} width={240} height={60} rx={10} fill="#4A5794" stroke="#1B2245" strokeWidth={3} />
      <rect x={0} y={440} width={800} height={80} fill="#1F274F" />
      {Array.from({ length: 9 }, (_, i) => <line key={i} x1={i * 100} y1={440} x2={i * 100} y2={520} stroke="#2E3970" strokeWidth={3} />)}
      {/* The porthole frame for the alien. */}
      <circle cx={120} cy={115} r={68} fill="none" stroke="#C9D3E8" strokeWidth={10} />
    </g>
  );
}

const SPACE: Spot[] = [
  // the planet
  (look) => (
    <g>
      {look === 1 && <ellipse cx={660} cy={115} rx={96} ry={22} fill="none" stroke="#F7D046" strokeWidth={8} transform="rotate(-15 660 115)" />}
      <circle cx={660} cy={115} r={52} fill={look === 2 ? '#E98C5A' : '#8C6BB1'} />
      {look === 2 && [92, 112, 132].map((y) => <path key={y} d={`M612 ${y}q48 ${y === 112 ? 10 : 6} 96 0`} fill="none" stroke="#B85C34" strokeWidth={6} />)}
      {look !== 2 && <><circle cx={642} cy={100} r={9} fill="#A68BC9" /><circle cx={676} cy={132} r={6} fill="#A68BC9" /></>}
      {look === 1 && <path d="M566 140q94 16 188 -50" fill="none" stroke="#F7D046" strokeWidth={8} transform="rotate(0)" />}
    </g>
  ),
  // the astronaut
  (look) => {
    const visor = ['#F7B731', '#5BC0EB', '#F28DB2'][look];
    return (
      <g>
        <rect x={120} y={330} width={90} height={92} rx={24} fill="#F2F4F8" stroke="#1B2245" strokeWidth={3} />
        <rect x={146} y={350} width={38} height={26} rx={5} fill="#9AA6C8" />
        <circle cx={154} cy={363} r={4} fill="#E2412E" /><circle cx={170} cy={363} r={4} fill="#3FA35C" />
        <rect x={100} y={340} width={24} height={56} rx={12} fill="#F2F4F8" stroke="#1B2245" strokeWidth={3} transform="rotate(20 112 340)" />
        <rect x={206} y={332} width={24} height={56} rx={12} fill="#F2F4F8" stroke="#1B2245" strokeWidth={3} transform="rotate(-40 218 332)" />
        <rect x={130} y={414} width={28} height={34} rx={10} fill="#F2F4F8" stroke="#1B2245" strokeWidth={3} />
        <rect x={172} y={414} width={28} height={34} rx={10} fill="#F2F4F8" stroke="#1B2245" strokeWidth={3} />
        <circle cx={165} cy={300} r={44} fill="#F2F4F8" stroke="#1B2245" strokeWidth={3} />
        <rect x={135} y={282} width={60} height={40} rx={18} fill={visor} stroke="#1B2245" strokeWidth={3} />
        <path d="M142 292q8 -6 16 0" stroke="#FFFFFF" strokeWidth={4} strokeLinecap="round" fill="none" opacity={0.8} />
      </g>
    );
  },
  // the robot
  (look) => (
    <g>
      {Array.from({ length: look + 1 }, (_, i) => { const x = 650 + (i - look / 2) * 26; return <g key={i}><line x1={x} y1={340} x2={x} y2={312} stroke="#C9D3E8" strokeWidth={4} /><circle cx={x} cy={310} r={7} fill="#E2412E" /></g>; })}
      <rect x={610} y={338} width={80} height={60} rx={14} fill="#9AD3C8" stroke="#1B2245" strokeWidth={3} />
      <circle cx={634} cy={366} r={10} fill="#FFFFFF" /><circle cx={666} cy={366} r={10} fill="#FFFFFF" />
      <circle cx={636} cy={368} r={4} fill="#1B2245" /><circle cx={668} cy={368} r={4} fill="#1B2245" />
      <rect x={636} y={384} width={28} height={6} rx={3} fill="#1B2245" />
      <rect x={600} y={404} width={100} height={64} rx={14} fill="#6FB8AA" stroke="#1B2245" strokeWidth={3} />
      <circle cx={650} cy={436} r={12} fill="#F7D046" stroke="#1B2245" strokeWidth={3} />
      <rect x={618} y={468} width={20} height={16} fill="#5A9A8E" /><rect x={662} y={468} width={20} height={16} fill="#5A9A8E" />
    </g>
  ),
  // the screen
  (look) => (
    <g>
      <rect x={306} y={226} width={188} height={118} rx={12} fill="#0E1433" stroke="#C9D3E8" strokeWidth={6} />
      {look === 0 && <path d="M326 320l30 -30l26 18l30 -42l26 22l30 -40" fill="none" stroke="#5BE0A0" strokeWidth={5} strokeLinejoin="round" strokeLinecap="round" />}
      {look === 1 && <g><circle cx={400} cy={285} r={40} fill="#F7D046" /><circle cx={386} cy={274} r={5} fill="#0E1433" /><circle cx={414} cy={274} r={5} fill="#0E1433" /><path d="M380 294q20 18 40 0" fill="none" stroke="#0E1433" strokeWidth={5} strokeLinecap="round" /></g>}
      {look === 2 && <g><circle cx={350} cy={300} r={8} fill="#5BC0EB" /><circle cx={450} cy={260} r={12} fill="#E98C5A" /><path d="M350 300q50 -60 100 -40" fill="none" stroke="#FFFFFF" strokeWidth={3} strokeDasharray="8 8" /></g>}
    </g>
  ),
  // the rocket
  (look) => (
    <g transform="rotate(25 445 110)">
      {look === 0 && <path d="M432 156q13 28 26 0q-6 8 -13 2q-7 6 -13 -2z" fill="#F7B731" />}
      <path d="M445 52q22 30 16 92h-32q-6 -62 16 -92z" fill="#F2F4F8" stroke="#1B2245" strokeWidth={3} />
      <path d="M429 128l-14 20h16zM461 128l14 20h-16z" fill="#E2412E" stroke="#1B2245" strokeWidth={3} />
      <circle cx={445} cy={96} r={9} fill="#5BC0EB" stroke="#1B2245" strokeWidth={3} />
    </g>
  ),
  // the moon
  (look) => (
    <g>
      <circle cx={305} cy={95} r={44} fill="#D9DEE8" />
      {[[290, 82, 11], [322, 108, 9], [318, 72, 7]].slice(0, look + 1).map(([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} fill="#A3ADBF" stroke="#8C97AB" strokeWidth={2} />)}
    </g>
  ),
  // the lights
  (look) => (
    <g>{[320, 360, 400, 440, 480].map((x) => <circle key={x} cx={x} cy={390} r={9} fill={['#5BE0A0', '#F25C54', '#5BC0EB'][look]} stroke="#1B2245" strokeWidth={2} />)}</g>
  ),
  // the floating snack
  (look) => (
    <g transform="rotate(-15 535 245)">
      {look === 0 && <path d="M508 250q30 20 56 -14q-4 26 -30 32q-18 2 -26 -18z" fill="#F7D046" stroke="#1B2245" strokeWidth={3} />}
      {look === 1 && <g><circle cx={535} cy={248} r={22} fill="#E2412E" stroke="#1B2245" strokeWidth={3} /><path d="M535 226q4 -10 12 -12" stroke="#7A5636" strokeWidth={3} fill="none" /><ellipse cx={546} cy={222} rx={7} ry={4} fill="#3FA35C" /></g>}
      {look === 2 && <g><path d="M512 262l23 -40l23 40z" fill="#F6DFA4" stroke="#1B2245" strokeWidth={3} /><path d="M518 254h34" stroke="#3FA35C" strokeWidth={4} /><path d="M520 246h30" stroke="#E2412E" strokeWidth={4} /></g>}
    </g>
  ),
  // the alien (in the porthole)
  (look) => look === 1 ? null : (
    <g>
      <ellipse cx={120} cy={150} rx={34} ry={28} fill="#7ED957" />
      <ellipse cx={120} cy={108} rx={36} ry={30} fill="#7ED957" />
      <line x1={104} y1={82} x2={96} y2={62} stroke="#7ED957" strokeWidth={4} /><circle cx={96} cy={60} r={5} fill="#F7D046" />
      <line x1={136} y1={82} x2={144} y2={62} stroke="#7ED957" strokeWidth={4} /><circle cx={144} cy={60} r={5} fill="#F7D046" />
      <circle cx={108} cy={106} r={9} fill="#FFFFFF" /><circle cx={132} cy={106} r={9} fill="#FFFFFF" />
      <circle cx={110} cy={108} r={4} fill="#1B2245" /><circle cx={134} cy={108} r={4} fill="#1B2245" />
      <path d="M110 124q10 8 20 0" fill="none" stroke="#1B2245" strokeWidth={3} strokeLinecap="round" />
      <path d="M152 146q22 -10 24 -34" fill="none" stroke="#7ED957" strokeWidth={9} strokeLinecap="round" />
    </g>
  ),
  // the plant pod
  (look) => (
    <g>
      <rect x={258} y={466} width={44} height={30} rx={8} fill="#9AA6C8" stroke="#1B2245" strokeWidth={3} />
      <path d="M280 466v-38" stroke="#5BE0A0" strokeWidth={4} />
      <path d="M280 450q-18 -6 -16 -20q12 2 16 20zM280 444q18 -6 16 -20q-12 2 -16 20z" fill="#5BE0A0" />
      {look === 1 && <g>{[0, 72, 144, 216, 288].map((a) => <circle key={a} cx={280 + Math.cos((a * Math.PI) / 180) * 7} cy={424 + Math.sin((a * Math.PI) / 180) * 7} r={5} fill="#F28DB2" />)}<circle cx={280} cy={424} r={4} fill="#F7D046" /></g>}
    </g>
  ),
  // the stars (a shooting star)
  (look) => look === 1 ? null : (
    <g><path d="M210 210l60 -36" stroke="#FFFFFF" strokeWidth={3} strokeLinecap="round" opacity={0.6} /><path d="M270 168l4 8l9 1l-7 6l2 9l-8 -5l-8 5l2 -9l-7 -6l9 -1z" fill="#F7D046" /></g>
  ),
  // the flag
  (look) => (
    <g>
      <line x1={738} y1={228} x2={738} y2={296} stroke="#C9D3E8" strokeWidth={4} />
      <rect x={740} y={228} width={46} height={32} fill="#F2F4F8" stroke="#1B2245" strokeWidth={2} />
      {look === 0 && <path d="M763 234l3 7l7 0l-5 5l2 7l-7 -4l-7 4l2 -7l-5 -5l7 0z" fill="#F7B731" />}
      {look === 1 && <g><circle cx={763} cy={244} r={8} fill="#8C6BB1" /><ellipse cx={763} cy={244} rx={14} ry={4} fill="none" stroke="#F7D046" strokeWidth={2} /></g>}
      {look === 2 && <path d="M763 254q-14 -9 -10 -16q4 -6 10 0q6 -6 10 0q4 7 -10 16z" fill="#E2412E" />}
    </g>
  ),
];

const SCENES: Record<SIScene, { Back: () => ReactNode; spots: Spot[] }> = {
  kitchen: { Back: KitchenBack, spots: KITCHEN },
  beach: { Back: BeachBack, spots: BEACH },
  space: { Back: SpaceBack, spots: SPACE },
};

/** A whole picture: background, then every spot in its look. */
export function SpotItScene({ scene, looks }: { scene: SIScene; looks: number[] }) {
  const { Back, spots } = SCENES[scene];
  return (
    <g>
      <Back />
      {spots.map((draw, i) => <g key={i}>{draw(looks[i] ?? 0)}</g>)}
    </g>
  );
}
