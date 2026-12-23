/* One small drawing per tour step, all on the same five staff lines. */
import { motion, useReducedMotion } from 'framer-motion';
import { SPRING_VALUE } from '../../motion/tokens.js';

const LINES = [50, 90, 130, 170, 210];
const BLUE = '#2563eb';
const GREEN = '#059669';
const INK = '#0b1220';

export default function Scene({ step }) {
  const reduced = useReducedMotion();
  const come = (from, i = 0) => ({
    initial: reduced ? false : from,
    animate: { x: 0, y: 0, scale: 1, opacity: 1 },
    transition: { ...SPRING_VALUE, delay: reduced ? 0 : 0.1 + i * 0.09 },
  });
  const note = (cx, cy, i, fill = INK) => (
    <motion.circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="10" fill={fill} {...come({ y: -22, opacity: 0 }, i)} />
  );
  const ring = (cx, cy) => <circle cx={cx} cy={cy} r="10" fill="#fff" stroke="#64748b" strokeWidth="1.5" strokeDasharray="3 3" />;

  return (
    <svg className="rh-scene" viewBox="0 0 420 260" aria-hidden="true" key={step}>
      {LINES.map((y) => <line key={y} x1="0" x2="420" y1={y} y2={y} stroke="#cbd5e1" strokeWidth="1" />)}
      {step === 0 && (
        <>
          {[[40, 90], [100, 130], [160, 90], [220, 170]].map(([x, y], i) => note(x, y, i))}
          {note(280, 50, 4, BLUE)}
          <motion.path d="M330 40V220" stroke={BLUE} strokeWidth="2.5" strokeLinecap="round" {...come({ x: -40, opacity: 0 }, 5)} />
          {ring(370, 130)}
        </>
      )}
      {step === 1 && (
        <>
          <path d="M60 130 150 50M60 130 150 210M150 50 270 90" stroke={GREEN} strokeWidth="2" fill="none" />
          <path d="M270 90 312 140M338 170 372 210" stroke="#64748b" strokeWidth="2" strokeDasharray="5 5" fill="none" />
          <path d="M316 146l20 20M336 146l-20 20" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
          {[[60, 130], [150, 50], [150, 210], [270, 90]].map(([x, y], i) => note(x, y, i, GREEN))}
          <motion.circle cx="372" cy="210" r="10" fill="#fff" stroke={INK} strokeWidth="3" {...come({ y: -120 }, 4)} />
        </>
      )}
      {step === 2 && (
        <>
          {note(60, 90, 0, '#64748b')}{note(120, 130, 1, '#64748b')}{note(360, 90, 2, '#64748b')}
          {ring(230, 90)}
          <path d="M230 80V56" stroke="#64748b" strokeWidth="1.5" />
          <motion.circle cx="230" cy="50" r="15" fill={GREEN} {...come({ y: 40 }, 2)} />
          <motion.path d="M222 50l6 6 11-12" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" {...come({ y: 40 }, 2)} />
        </>
      )}
      {step === 3 && (
        <motion.g {...come({ y: -60, opacity: 0 })}>
          <path d="M120 20h180v222l-15-10-15 10-15-10-15 10-15-10-15 10-15-10-15 10-15-10-15 10-15-10-15 10Z" fill="#fff" stroke={INK} strokeWidth="1.5" strokeLinejoin="round" />
          {[44, 54, 64].map((y) => <line key={y} x1="140" x2="280" y1={y} y2={y} stroke="#64748b" />)}
          <circle cx="170" cy="54" r="5" fill={GREEN} /><circle cx="214" cy="44" r="5" fill={BLUE} /><circle cx="252" cy="64" r="5" fill={INK} />
          {[96, 118, 140, 162].map((y) => (
            <g key={y}><rect x="140" y={y} width="86" height="7" rx="3.5" fill="#cbd5e1" /><rect x="248" y={y} width="32" height="7" rx="3.5" fill="#64748b" /></g>
          ))}
          <rect x="140" y="194" width="140" height="10" rx="3" fill={INK} />
        </motion.g>
      )}
      {step === 4 && (
        <>
          <path d="M292 40V220M306 40V220" stroke={INK} strokeWidth="3" />
          {[[368, 90], [386, 170]].map(([x, y], i) => (
            <motion.circle key={y} cx={x} cy={y} r="10" fill={GREEN} {...come({ x: -180 }, i + 2)} />
          ))}
          {[[60, 90], [110, 170]].map(([x, y], i) => note(x, y, i))}
          <motion.circle cx="262" cy="130" r="13" fill={INK} {...come({ x: -140 }, 4)} />
          <motion.path d="M256 124l12 12M268 124l-12 12" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" {...come({ x: -140 }, 4)} />
        </>
      )}
    </svg>
  );
}
