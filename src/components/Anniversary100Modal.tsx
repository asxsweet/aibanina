import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, Crown, Download, Loader2, X } from 'lucide-react';
import { captureNodeToPng, downloadDataUrl } from '../utils/captureUtils';
import type { UserProgress } from '../types';
import type { AppUser } from '../utils/authUtils';
import { DoubleCapsuleCards } from './DoubleCapsuleCards';

interface Anniversary100ModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** «Профильде қайта көру» сілтемесі басылғанда профильді ашу үшін. */
  onOpenProfile?: () => void;
  /** Қос капсула карталары үшін (100-күн хаты + 200-күнге хат). */
  user?: AppUser | null;
  progress?: UserProgress;
  /** 100-күні ойыннан кейін өзі ашылғанда: жұлдыздар жиналған соң капсула бөлігіне өзі өтеді. */
  autoFlow?: boolean;
}

interface StarPoint {
  id: number;
  sx: number;
  sy: number;
  fx: number;
  fy: number;
  r: number;
  delay: number;
}

interface Meteor {
  id: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  delay: number;
}

// Макет (anniversary-100.gif): қара фон, алтын жарық, крем мәтін.
const BG = '#0C0A07';
const GOLD = '#F0C75E';

// SVG-дің ішкі координаттары: 390x300 (мобайл 390 енге 1:1).
const VB_W = 390;
const VB_H = 300;
// Ең жарық жұлдыз (макетте жүректің жоғарырақ ортасында) мен жүрек контурының ортасы.
const HEART_CENTER = { x: 195, y: 171 };
const HEART_MID_Y = 192;

// Детерминированный генератор: карта әр ашуда бірдей көрінуі керек,
// әйтпесе сақталған сурет пен экран әр түрлі болып шығады.
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (n: number) => Math.round(n * 10) / 10;

// Тәждің контуры (макеттің кадрынан алынған): сол бағана → төбелер → оң бағана → табан.
const CROWN_PATH: Array<[number, number]> = [
  [132, 80], [133, 47], [163, 62], [195, 27], [227, 62], [257, 48], [257, 80], [132, 80],
];

const HEART_STARS = 60;
const CROWN_STARS = 39;
// 60 + 39 + ортадағы ең жарық жұлдыз = дәл 100 жұлдыз.
export const TOTAL_STARS = HEART_STARS + CROWN_STARS + 1;

function build100Stars() {
  const rnd = mulberry32(100);
  const stars: StarPoint[] = [];
  const heart: Array<[number, number]> = [];
  const crown: Array<[number, number]> = [];

  const scatter = (id: number, fx: number, fy: number, r: number): StarPoint => {
    const angle = rnd() * Math.PI * 2;
    const radius = 130 + rnd() * 120;
    return {
      id,
      sx: Math.max(6, Math.min(VB_W - 6, round(HEART_CENTER.x + Math.cos(angle) * radius))),
      sy: Math.max(6, Math.min(VB_H - 6, round(HEART_CENTER.y + Math.sin(angle) * radius * 0.85))),
      fx: round(fx),
      fy: round(fy),
      r: round(r),
      delay: round(rnd() * 0.9),
    };
  };

  // Жүрек: 60 жұлдыз, контур бойымен.
  for (let i = 0; i < HEART_STARS; i++) {
    const t = (i / HEART_STARS) * Math.PI * 2;
    const hx = 16 * Math.pow(Math.sin(t), 3);
    const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    const fx = HEART_CENTER.x + hx * 6.05 + (rnd() - 0.5) * 1.6;
    const fy = HEART_MID_Y - (hy + 2.5) * 6.1 + (rnd() - 0.5) * 1.6;
    heart.push([round(fx), round(fy)]);
    stars.push(scatter(stars.length, fx, fy, 1.2 + rnd() * 1.6));
  }

  // Тәж: ломаная бойымен бірқалыпты 39 нүкте.
  const segLen = CROWN_PATH.slice(0, -1).map(([x1, y1], i) => {
    const [x2, y2] = CROWN_PATH[i + 1];
    return Math.hypot(x2 - x1, y2 - y1);
  });
  const total = segLen.reduce((a, b) => a + b, 0);
  for (let i = 0; i < CROWN_STARS; i++) {
    let dist = (i / CROWN_STARS) * total;
    let seg = 0;
    while (seg < segLen.length - 1 && dist > segLen[seg]) {
      dist -= segLen[seg];
      seg++;
    }
    const [x1, y1] = CROWN_PATH[seg];
    const [x2, y2] = CROWN_PATH[seg + 1];
    const ratio = segLen[seg] === 0 ? 0 : dist / segLen[seg];
    const fx = x1 + (x2 - x1) * ratio;
    const fy = y1 + (y2 - y1) * ratio;
    crown.push([round(fx), round(fy)]);
    stars.push(scatter(stars.length, fx, fy, 1.3 + rnd() * 1.5));
  }

  // Ең жарық жұлдыз — жүректің дәл ортасында (100-ші).
  stars.push({
    id: stars.length,
    sx: HEART_CENTER.x,
    sy: HEART_CENTER.y - 90,
    fx: HEART_CENTER.x,
    fy: HEART_CENTER.y,
    r: 5,
    delay: 0.95,
  });

  // Сәулелі жұлдыздар (макеттегі «құйрықты» нүктелер): декор, 100-ге кірмейді.
  const meteors: Meteor[] = [];
  const mr = mulberry32(7);
  for (let i = 0; i < 9; i++) {
    const left = i % 2 === 0;
    meteors.push({
      id: i,
      x: round(left ? 6 + mr() * 90 : 300 + mr() * 82),
      y: round(10 + mr() * 270),
      dx: round((left ? 1 : -1) * (10 + mr() * 8)),
      dy: round(-(10 + mr() * 10)),
      delay: round(0.5 + mr() * 0.9),
    });
  }

  return {
    stars,
    meteors,
    heartLine: heart.map(([x, y]) => `${x},${y}`).join(' '),
    crownLine: crown.map(([x, y]) => `${x},${y}`).join(' '),
  };
}

// Фонға шашылған ұсақ жұлдыздар (детерминированный).
function buildDust() {
  const rnd = mulberry32(2025);
  return Array.from({ length: 46 }, (_, i) => ({
    id: i,
    x: round(rnd() * 100),
    y: round(rnd() * 100),
    r: round(0.5 + rnd() * 0.9),
    o: round(0.25 + rnd() * 0.5),
  }));
}

export const Anniversary100Modal: React.FC<Anniversary100ModalProps> = ({
  isOpen,
  onClose,
  onOpenProfile,
  user = null,
  progress,
  autoFlow = false,
}) => {
  const posterRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const capsuleRef = useRef<HTMLDivElement>(null);
  const savedTimerRef = useRef<number | null>(null);
  const { stars, meteors, heartLine, crownLine } = useMemo(build100Stars, []);
  const dust = useMemo(buildDust, []);
  const [reduced] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) {
      setSaved(false);
      setNotice(null);
    }
    return () => {
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    };
  }, [isOpen]);

  const scrollToCapsules = () =>
    capsuleRef.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });

  // Ойыннан кейін 100-күн экраны өзі ашылғанда: жұлдыздар жиналып біткен соң
  // «Екі капсула» бөліміне өзі өтеді (видеодағы хат ашылуы сонда ойнайды).
  // Пайдаланушы өзі скролл жасаса/түртсе — араласпаймыз.
  useEffect(() => {
    if (!isOpen || !autoFlow || !progress) return;
    const box = scrollRef.current;
    let touched = false;
    const stop = () => { touched = true; };
    box?.addEventListener('pointerdown', stop, { passive: true });
    box?.addEventListener('wheel', stop, { passive: true });
    const timer = window.setTimeout(() => {
      if (!touched) capsuleRef.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    }, reduced ? 800 : 5200);
    return () => {
      window.clearTimeout(timer);
      box?.removeEventListener('pointerdown', stop);
      box?.removeEventListener('wheel', stop);
    };
  }, [isOpen, autoFlow, progress, reduced]);

  const handleSave = async () => {
    const node = posterRef.current;
    if (!node || saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const dataUrl = await captureNodeToPng(node, { backgroundColor: BG, scale: 2 });
      downloadDataUrl(dataUrl, '100-kun-sozvezdie.png');
      setSaved(true);
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = window.setTimeout(() => setSaved(false), 2200);
    } catch {
      setNotice('Картаны сақтау мүмкін болмады. Қайтадан байқап көр.');
    } finally {
      setSaving(false);
    }
  };

  const topPad = 'max(60px, calc(env(safe-area-inset-top, 0px) + 24px))';

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="anniversary-100"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduced ? 0 : 0.25 }}
          className="fixed inset-0 z-[80] bg-[#0C0A07] text-[#FBF3DC]"
          role="dialog"
          aria-modal="true"
          aria-label="100 күн"
        >
          <div ref={scrollRef} className="relative mx-auto h-full w-full max-w-[430px] overflow-y-auto overflow-x-hidden no-scrollbar">
           {/* Бірінші «бет»: бұрынғы 100-күн экраны өзгеріссіз (түймелер көрінетін жерде) */}
           <div className="relative flex min-h-full flex-col">
            {/* Экспортталатын карта: белгі, 100, созвездие, мәтін. Түймелер сыртта. */}
            <div
              ref={posterRef}
              className="relative flex w-full flex-1 flex-col items-center"
              style={{ background: BG, paddingTop: topPad, minHeight: 560 }}
            >
              {/* Жарық: filter емес, radial-gradient (html2canvas үшін) */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'radial-gradient(ellipse 60% 22% at 50% 15%, rgba(240,199,94,0.16), transparent 70%), radial-gradient(ellipse 55% 24% at 50% 52%, rgba(240,199,94,0.12), transparent 70%)',
                }}
              />
              <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full">
                {dust.map((d) => (
                  <circle key={d.id} cx={`${d.x}%`} cy={`${d.y}%`} r={d.r} fill={GOLD} opacity={d.o} />
                ))}
              </svg>

              {/* «👑 100 КҮН» белгісі */}
              <div
                className="relative z-10 inline-flex min-h-[30px] items-center gap-2 rounded-full px-4 text-[11px] font-bold tracking-[0.2em] text-[#F0C75E]"
                style={{
                  border: '1px solid rgba(240,199,94,0.45)',
                  background: 'rgba(240,199,94,0.08)',
                  boxShadow: '0 0 18px rgba(240,199,94,0.18)',
                }}
              >
                <Crown className="h-3.5 w-3.5" />
                <span>100 КҮН</span>
              </div>

              {/* Үлкен «100» және жұқа алтын орбита */}
              <div className="relative z-10 mt-1 flex h-[150px] w-[270px] shrink-0 items-center justify-center">
                <svg viewBox="0 0 270 110" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
                  <g transform="rotate(-8 135 55)">
                    <ellipse cx="135" cy="55" rx="131" ry="40" fill="none" stroke={GOLD} strokeOpacity="0.45" strokeWidth="0.8" />
                    <circle r="3.2" fill="#FFE9A8" style={{ filter: 'drop-shadow(0 0 5px #F0C75E)' }} cx={reduced ? 266 : undefined} cy={reduced ? 55 : undefined}>
                      {!reduced && (
                        <animateMotion
                          dur="16s"
                          repeatCount="indefinite"
                          path="M 266 55 A 131 40 0 1 1 4 55 A 131 40 0 1 1 266 55"
                        />
                      )}
                    </circle>
                  </g>
                </svg>
                <span
                  data-gold-text
                  className="relative bg-gradient-to-b from-[#FBE7A1] via-[#F0C75E] to-[#CFA23A] bg-clip-text font-serif text-[120px] font-medium leading-none text-transparent"
                  style={{ filter: 'drop-shadow(0 0 18px rgba(240,199,94,0.35))' }}
                >
                  100
                </span>
              </div>

              {/* ДӘЛ 100 жұлдыз ішке қарай жиналып, жүрек + тәж құрайды */}
              <div className="relative z-10 w-full flex-1" style={{ minHeight: 250 }}>
                <svg
                  viewBox={`0 0 ${VB_W} ${VB_H}`}
                  preserveAspectRatio="xMidYMid meet"
                  className="absolute inset-0 h-full w-full overflow-visible"
                  aria-hidden="true"
                >
                  {/* Сәулелі жұлдыздар (декор) */}
                  {meteors.map((m) => (
                    <motion.g
                      key={m.id}
                      initial={{ opacity: reduced ? 0.55 : 0 }}
                      animate={{ opacity: 0.55 }}
                      transition={{ delay: reduced ? 0 : m.delay, duration: reduced ? 0 : 0.8 }}
                    >
                      <line x1={m.x} y1={m.y} x2={m.x + m.dx} y2={m.y + m.dy} stroke={GOLD} strokeOpacity="0.35" strokeWidth="0.8" strokeLinecap="round" />
                      <circle cx={m.x} cy={m.y} r="2" fill="#FFE9A8" />
                    </motion.g>
                  ))}

                  {/* Жұқа алтын байланыс сызықтары */}
                  <motion.polyline
                    points={heartLine}
                    fill="none"
                    stroke={GOLD}
                    strokeWidth="0.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    initial={{ opacity: reduced ? 0.4 : 0 }}
                    animate={{ opacity: 0.4 }}
                    transition={{ delay: reduced ? 0 : 0.9, duration: reduced ? 0 : 1 }}
                  />
                  <motion.polyline
                    points={crownLine}
                    fill="none"
                    stroke={GOLD}
                    strokeWidth="0.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    initial={{ opacity: reduced ? 0.4 : 0 }}
                    animate={{ opacity: 0.4 }}
                    transition={{ delay: reduced ? 0 : 1.1, duration: reduced ? 0 : 1 }}
                  />
                  <motion.line
                    x1="146" y1="63" x2="244" y2="63"
                    stroke={GOLD} strokeWidth="0.5" strokeDasharray="2 5"
                    initial={{ opacity: reduced ? 0.35 : 0 }}
                    animate={{ opacity: 0.35 }}
                    transition={{ delay: reduced ? 0 : 1.2, duration: reduced ? 0 : 0.8 }}
                  />

                  {/* Ең жарық жұлдыздың жарқылы (жүрек ортасында) */}
                  <motion.g
                    initial={{ opacity: reduced ? 1 : 0 }}
                    animate={{ opacity: reduced ? 1 : [0.85, 1, 0.85] }}
                    transition={
                      reduced
                        ? { duration: 0 }
                        : { delay: 1.2, duration: 3.2, repeat: Infinity, ease: 'easeInOut' }
                    }
                  >
                    <defs>
                      <radialGradient id="a100-glow">
                        <stop offset="0%" stopColor="#FFF1BE" stopOpacity="0.55" />
                        <stop offset="45%" stopColor={GOLD} stopOpacity="0.18" />
                        <stop offset="100%" stopColor={GOLD} stopOpacity="0" />
                      </radialGradient>
                    </defs>
                    <circle cx={HEART_CENTER.x} cy={HEART_CENTER.y} r="38" fill="url(#a100-glow)" />
                    <g stroke="#FFF1BE" strokeOpacity="0.85" strokeWidth="0.7" strokeLinecap="round">
                      <line x1={HEART_CENTER.x - 30} y1={HEART_CENTER.y - 2} x2={HEART_CENTER.x + 30} y2={HEART_CENTER.y + 2} />
                      <line x1={HEART_CENTER.x - 2} y1={HEART_CENTER.y - 30} x2={HEART_CENTER.x + 2} y2={HEART_CENTER.y + 30} />
                      <line x1={HEART_CENTER.x - 22} y1={HEART_CENTER.y - 22} x2={HEART_CENTER.x + 22} y2={HEART_CENTER.y + 22} strokeOpacity="0.5" />
                      <line x1={HEART_CENTER.x + 22} y1={HEART_CENTER.y - 22} x2={HEART_CENTER.x - 22} y2={HEART_CENTER.y + 22} strokeOpacity="0.5" />
                    </g>
                    <path
                      d={`M ${HEART_CENTER.x} ${HEART_CENTER.y + 12} C ${HEART_CENTER.x - 16} ${HEART_CENTER.y} ${HEART_CENTER.x - 12} ${HEART_CENTER.y - 12} ${HEART_CENTER.x} ${HEART_CENTER.y - 5} C ${HEART_CENTER.x + 12} ${HEART_CENTER.y - 12} ${HEART_CENTER.x + 16} ${HEART_CENTER.y} ${HEART_CENTER.x} ${HEART_CENTER.y + 12} Z`}
                      fill="none" stroke="#FFF1BE" strokeOpacity="0.45" strokeWidth="0.8"
                    />
                  </motion.g>

                  {/* 100 жұлдыз: cx/cy/r/opacity анимациясы, әрқайсысына кіші delay */}
                  <g style={{ filter: 'drop-shadow(0 0 2.5px rgba(240,199,94,0.9))' }}>
                    {stars.map((s) => (
                      <motion.circle
                        key={s.id}
                        data-star
                        fill={s.id === TOTAL_STARS - 1 ? '#FFF6D2' : '#F5CF6A'}
                        initial={{
                          cx: reduced ? s.fx : s.sx,
                          cy: reduced ? s.fy : s.sy,
                          r: reduced ? s.r : 0.4,
                          opacity: reduced ? 1 : 0,
                        }}
                        animate={{ cx: s.fx, cy: s.fy, r: s.r, opacity: 1 }}
                        transition={
                          reduced
                            ? { duration: 0 }
                            : { delay: s.delay, duration: 1.1, ease: [0.22, 1, 0.36, 1] }
                        }
                      />
                    ))}
                  </g>
                </svg>
              </div>

              {/* Мәтін картасы (шыны) */}
              <div
                className="relative z-10 mx-[25px] mb-6 mt-2 w-[calc(100%-50px)] rounded-[28px] px-6 py-5 text-center"
                style={{
                  border: '1px solid rgba(240,199,94,0.28)',
                  background: 'linear-gradient(180deg, rgba(255,255,255,0.07), rgba(255,255,255,0.025))',
                }}
              >
                <h2 className="font-serif text-[29px] font-medium italic leading-[1.2] text-[#FBF3DC]">
                  Сен — менің ең асыл жұлдызымсың
                </h2>
                <p className="mt-2 text-[13px] leading-snug text-[#BDAE86]">
                  Өмірімнің бір бөлшегі.
                </p>
              </div>
            </div>

            {/* Жабу түймесі (экспортқа кірмейді) */}
            <button
              onClick={onClose}
              className="absolute right-[18px] z-20 flex h-11 w-11 items-center justify-center rounded-full border border-[#F0C75E]/40 bg-[#0C0A07]/60 text-[#F0C75E] transition active:scale-95"
              style={{ top: 'max(52px, calc(env(safe-area-inset-top, 0px) + 18px))' }}
              aria-label="Жабу"
            >
              <X className="h-5 w-5" />
            </button>

            {/* Төменгі әрекеттер */}
            <div className="relative z-10 w-full shrink-0 px-[25px] pb-[max(20px,env(safe-area-inset-bottom,0px))]" style={{ background: BG }}>
              <button
                onClick={handleSave}
                disabled={saving}
                className="flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-[28px] px-4 text-[16px] font-bold text-[#1A1307] transition active:scale-[0.99] disabled:opacity-80"
                style={{
                  background: 'linear-gradient(115deg, #F2CB62 0%, #E8BF55 55%, #D9AD45 100%)',
                  boxShadow: '0 10px 30px rgba(240,199,94,0.28)',
                }}
              >
                {saving ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : saved ? <Check className="h-[18px] w-[18px]" /> : <Download className="h-[18px] w-[18px]" />}
                <span>{saving ? 'Сақталып жатыр…' : saved ? 'Карта сақталды' : 'Картаны сақтау'}</span>
              </button>

              {onOpenProfile ? (
                <button
                  onClick={() => {
                    onClose();
                    onOpenProfile();
                  }}
                  className="mx-auto mt-2 flex min-h-[44px] items-center justify-center px-2 text-[13px] font-medium text-[#C9B98A] underline decoration-[#C9B98A]/50 underline-offset-[6px] transition hover:text-[#F0C75E]"
                >
                  Профильде қайта көру
                </button>
              ) : (
                <p className="mt-3 text-center text-[12px] text-[#C9B98A]">Бұл экранды профильден қайта көре аласыз</p>
              )}

              {progress && (
                <button
                  onClick={scrollToCapsules}
                  className="mx-auto flex min-h-[44px] items-center gap-1.5 px-3 text-[12px] font-semibold tracking-[0.08em] text-[#F0C75E]"
                >
                  Сенің хатың <ChevronDown className="h-4 w-4" />
                </button>
              )}

              {notice && (
                <p role="alert" className="pb-1 text-center text-[12px] text-rose-300">
                  {notice}
                </p>
              )}
            </div>
           </div>

            {/* Екінші «бет»: «Қос капсула» — Картаны сақтау / Профильден қайта көру түймелерінің астында */}
            {progress && (
              <div ref={capsuleRef} className="relative px-4 pb-[max(32px,env(safe-area-inset-bottom,0px))] pt-10" style={{ background: BG }}>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-40"
                  style={{ background: 'radial-gradient(ellipse 60% 100% at 50% 0%, rgba(240,199,94,0.10), transparent 75%)' }}
                />
                <DoubleCapsuleCards user={user} progress={progress} showHeader />
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
