import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronUp, Loader2, Lock, Mail, MailOpen, PenLine, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import type { TimeCapsule, UserProgress } from '../types';
import type { AppUser } from '../utils/authUtils';
import { createCapsule, deleteCapsule, fetchCapsules } from '../utils/extrasUtils';
import { daysUntil, formatDateKz, getAlmatyToday, getStableAnniversaryDates } from '../utils/anniversaryDates';

// «Қос капсула — бір күнде екі сыйлық»: (1) әкімшінің 100-күн хаты, (2) 200-күнге
// өзіне жазылатын хат. 100-күн экранында да, TimeCapsuleModal-дың үстінде де осы
// компонент тұрады, сондықтан логика бір жерде.

const GOLD = '#F0C75E';
const CORAL = '#E58E6B';
const CREAM = '#FBF3DC';
const SELF_MAX = 1000;
const SEEN_KEY_PREFIX = 'nashe_sozvezdie_capsule100_seen_';
// 100-күн капсуласына әкімші салатын дайын хат.
const DEFAULT_100_TITLE = '100 күн';
const DEFAULT_100_TEXT = '100 — бұл жай ғана сан, ал менің саған деген сезімдеріме сан жетпес';

interface DoubleCapsuleCardsProps {
  user: AppUser | null;
  progress: UserProgress;
  /** Үстіндегі белгі + «Екі капсула — бір күнде екі сыйлық» тақырыбы (100-күн экранында). */
  showHeader?: boolean;
  /** Әкімшіге «100 күн хатын салу» түймесін көрсету (TimeCapsuleModal ішінде). */
  allowAdminCompose?: boolean;
}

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

function usePrefersReducedMotion() {
  const [reduced] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
  return reduced;
}

// 4 бұрышты жарқыл
const Spark: React.FC<{ size?: number; color?: string; className?: string; style?: React.CSSProperties }> = ({
  size = 12,
  color = '#FFF6D2',
  className,
  style,
}) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={style} aria-hidden="true">
    <path d="M12 0 L14 10 L24 12 L14 14 L12 24 L10 14 L0 12 L10 10 Z" fill={color} />
  </svg>
);

// ------------------------------------------------------------------ конверт

export type Phase = 'closed' | 'cracking' | 'opening' | 'open';

const BURST = (() => {
  const rnd = mulberry32(2000);
  return Array.from({ length: 14 }, (_, i) => ({
    id: i,
    x: Math.round((rnd() - 0.5) * 230),
    y: Math.round(-30 - rnd() * 110),
    size: Math.round(6 + rnd() * 9),
    delay: Math.round((0.1 + rnd() * 0.6) * 100) / 100,
  }));
})();

export const Envelope: React.FC<{ phase: Phase; preview: string; reduced: boolean; compact?: boolean }> = ({
  phase, preview, reduced, compact = false,
}) => {
  const opened = phase === 'opening' || phase === 'open';
  const d = (s: number) => (reduced ? 0 : s);
  const [typed, setTyped] = useState(preview);

  // Хаттың алдын ала үзіндісі «теріліп» шығады (видеодағыдай)
  useEffect(() => {
    if (reduced || phase !== 'opening') {
      setTyped(phase === 'open' || reduced ? preview : '');
      return;
    }
    setTyped('');
    let i = 0;
    let interval: number | undefined;
    const start = window.setTimeout(() => {
      interval = window.setInterval(() => {
        i += 1;
        setTyped(preview.slice(0, i));
        if (i >= preview.length && interval) window.clearInterval(interval);
      }, 38);
    }, 1100);
    return () => {
      window.clearTimeout(start);
      if (interval) window.clearInterval(interval);
    };
  }, [phase, preview, reduced]);

  return (
    <div className="relative mx-auto h-[170px] w-[210px]" aria-hidden="true">
      {/* жарқылдар: ашылғанда шашырайды, кейін бәсең жұлдыз болып қалады */}
      {phase !== 'closed' &&
        BURST.map((b) => (
          <motion.span
            key={b.id}
            className="absolute left-1/2 top-[40px]"
            initial={reduced ? { opacity: 0.35, x: b.x, y: b.y, scale: 0.8 } : { opacity: 0, x: 0, y: 0, scale: 0.3 }}
            animate={{ opacity: [0, 1, 0.35], x: b.x, y: b.y, scale: [0.3, 1, 0.8] }}
            transition={{ duration: d(1.4), delay: d(phase === 'cracking' ? 0 : b.delay), times: [0, 0.4, 1] }}
          >
            <Spark size={b.size} />
          </motion.span>
        ))}

      <svg viewBox="0 0 210 170" className="absolute inset-0 h-full w-full overflow-visible">
        <defs>
          <linearGradient id="env-body" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#D2A33C" />
            <stop offset="1" stopColor="#C4952E" />
          </linearGradient>
          <linearGradient id="env-bottom" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#E9C25C" />
            <stop offset="1" stopColor="#E0B54A" />
          </linearGradient>
          <linearGradient id="env-flap" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#FBE29A" />
            <stop offset="1" stopColor="#E9BF55" />
          </linearGradient>
          <linearGradient id="seal" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#C23B5C" />
            <stop offset="1" stopColor="#8E2340" />
          </linearGradient>
        </defs>
        {/* ішкі арқа */}
        <rect x="0" y="71" width="210" height="97" rx="10" fill="#A97A22" />
        {/* ашық қақпақ (хаттың артында) */}
        <motion.g
          style={{ transformOrigin: '105px 71px', transformBox: 'view-box' as React.CSSProperties['transformBox'] }}
          initial={{ scaleY: opened ? 1 : 0 }}
          animate={{ scaleY: opened ? 1 : 0 }}
          transition={{ duration: d(0.3), delay: d(opened ? 0.25 : 0) }}
        >
          <polygon points="0,71 105,12 210,71" fill="url(#env-flap)" />
          <polygon points="22,71 105,25 188,71" fill="#D9AC45" opacity="0.55" />
        </motion.g>
      </svg>

      {/* хат қағазы: қақпақ ашылғанда жоғары көтеріледі */}
      <motion.div
        className="absolute left-[20px] top-[30px] z-[1] w-[170px] overflow-hidden rounded-[4px]"
        style={{
          height: 90,
          background: 'repeating-linear-gradient(#FBF3DC, #FBF3DC 21px, #E9C9CF 22px)',
          boxShadow: '0 2px 10px rgba(0,0,0,0.35)',
        }}
        initial={{ y: opened ? 0 : 64, opacity: opened ? 1 : 0 }}
        animate={{ y: opened ? 0 : 64, opacity: opened ? 1 : 0 }}
        transition={{ duration: d(0.9), delay: d(opened ? 0.5 : 0), ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="absolute bottom-0 left-[9px] top-0 w-px bg-[#F2A9C0]" />
        <p
          className="px-[16px] pt-[4px] text-[#3A2A33]"
          style={{
            fontFamily: "'Caveat', cursive",
            // Ұзын хаттар конверт қағазына сыйып, соңғы сөзі кесілмеуі үшін
            fontSize: compact ? 13 : 16,
            lineHeight: compact ? '17px' : '22px',
          }}
        >
          {typed}
        </p>
      </motion.div>

      <svg viewBox="0 0 210 170" className="pointer-events-none absolute inset-0 z-[2] h-full w-full overflow-visible">
        {/* алдыңғы жағы: екі бүйір + төменгі V */}
        <polygon points="0,71 105,122 0,168" fill="#CDA03A" />
        <polygon points="210,71 105,122 210,168" fill="#CDA03A" />
        <path d="M0,168 L105,104 L210,168 Z" fill="url(#env-bottom)" />
        <rect x="0" y="71" width="210" height="97" rx="10" fill="none" stroke="rgba(255,240,190,0.18)" />
        {/* жабық қақпақ: ашылғанда жалпаяды */}
        <motion.polygon
          points="0,71 210,71 105,130"
          fill="url(#env-body)"
          stroke="rgba(255,236,170,0.35)"
          style={{ transformOrigin: '105px 71px', transformBox: 'view-box' as React.CSSProperties['transformBox'] }}
          initial={{ scaleY: opened ? 0 : 1 }}
          animate={{ scaleY: opened ? 0 : 1 }}
          transition={{ duration: d(0.25) }}
        />
        {/* мөр: жарылып, екі бөлікке бөлінеді */}
        <motion.g
          initial={false}
          animate={{ x: opened ? -13 : phase === 'cracking' ? -5 : -1, y: opened ? 4 : 0, rotate: opened ? -12 : phase === 'cracking' ? -8 : 0 }}
          style={{ transformOrigin: '98px 122px', transformBox: 'view-box' as React.CSSProperties['transformBox'] }}
          transition={{ duration: d(0.5) }}
        >
          <path d="M101,108 C88,106 82,118 86,128 C90,136 100,137 104,132 C106,124 104,114 101,108 Z" fill="url(#seal)" />
          <path d="M90,114 C92,111 96,110 98,111" stroke="#E7869B" strokeWidth="1.4" fill="none" strokeLinecap="round" opacity="0.7" />
        </motion.g>
        <motion.g
          initial={false}
          animate={{ x: opened ? 13 : phase === 'cracking' ? 5 : 1, y: opened ? 8 : 0, rotate: opened ? 14 : phase === 'cracking' ? 8 : 0 }}
          style={{ transformOrigin: '112px 122px', transformBox: 'view-box' as React.CSSProperties['transformBox'] }}
          transition={{ duration: d(0.5) }}
        >
          <path d="M107,108 C120,106 128,116 124,127 C120,136 110,137 106,132 C104,124 105,114 107,108 Z" fill="url(#seal)" />
          <path d="M116,114 C119,115 121,118 121,121" stroke="#E7869B" strokeWidth="1.4" fill="none" strokeLinecap="round" opacity="0.7" />
        </motion.g>
        {/* жарықшақ */}
        <motion.path
          d="M105,106 L101,114 L107,120 L102,128 L105,136"
          stroke="#2A1208"
          strokeWidth="1.3"
          fill="none"
          strokeLinecap="round"
          initial={false}
          animate={{ opacity: phase === 'closed' ? 0 : 1 }}
          transition={{ duration: d(0.2) }}
        />
      </svg>
    </div>
  );
};

// ------------------------------------------------------------------ 1-карта

interface Letter100Props {
  cap: TimeCapsule | undefined;
  today: string;
  day100: string;
  openedId: string | null;
  onToggleOpen: (id: string | null) => void;
  canCompose: boolean;
  onCompose: (title: string, text: string, date: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  disabled: boolean;
  reduced: boolean;
}

const Letter100Card: React.FC<Letter100Props> = ({
  cap, today, day100, openedId, onToggleOpen, canCompose, onCompose, onDelete, disabled, reduced,
}) => {
  const unlocked = !!cap && cap.unlockDate <= today && !!cap.text;
  const unlockDate = cap?.unlockDate || day100;
  const seenKey = cap ? `${SEEN_KEY_PREFIX}${cap.id}` : '';
  const alreadySeen = useMemo(() => {
    if (!seenKey) return false;
    try { return localStorage.getItem(seenKey) === '1'; } catch { return false; }
  }, [seenKey]);

  const [phase, setPhase] = useState<Phase>(() => (unlocked && (alreadySeen || reduced) ? 'open' : 'closed'));
  const cardRef = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);
  const [composeOpen, setComposeOpen] = useState(false);
  // 100-күн капсуласының дайын мәтіні: әкімші «Хатты салу» деп қана басады.
  const [title, setTitle] = useState(DEFAULT_100_TITLE);
  const [text, setText] = useState(DEFAULT_100_TEXT);
  const [date, setDate] = useState(day100);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => setDate(day100), [day100]);

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };
  useEffect(() => clearTimers, []);

  // Ашылу тізбегі: мөр жарылады → қақпақ ашылады → хат көтеріледі → «Оқу».
  const play = useCallback(() => {
    if (phase !== 'closed') return;
    clearTimers();
    setPhase('cracking');
    timers.current.push(window.setTimeout(() => setPhase('opening'), 700));
    timers.current.push(
      window.setTimeout(() => {
        setPhase('open');
        try { if (seenKey) localStorage.setItem(seenKey, '1'); } catch { /* ештеңе */ }
      }, 700 + 3600)
    );
  }, [phase, seenKey]);

  // Хат ашылуға дайын болса — карта экранда көрінгенде өзі ойнайды (бір рет).
  useEffect(() => {
    if (!unlocked) { setPhase('closed'); return; }
    if (phase !== 'closed') return;
    if (alreadySeen || reduced) { setPhase('open'); return; }
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') { play(); return; }
    let timer: number | undefined;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.5)) {
          io.disconnect();
          timer = window.setTimeout(play, 1200);
        }
      },
      { threshold: [0.5] }
    );
    io.observe(el);
    return () => { io.disconnect(); if (timer) window.clearTimeout(timer); };
  }, [unlocked, phase, alreadySeen, reduced, play]);

  const isOpenPhase = phase === 'open';
  const isReading = !!cap && openedId === cap.id && unlocked;
  // Хаттың бүтін жолы конвертте теріледі (видеодағыдай); үзілмеуі үшін
  // ұзын мәтінге кішірейтілген қарпі қолданылады.
  const preview = unlocked && cap ? cap.text : '';

  const submit = async () => {
    if (!title.trim() || !text.trim() || !date) return;
    setBusy(true);
    setFormError(null);
    try {
      await onCompose(title.trim(), text.trim(), date);
      setComposeOpen(false);
      setText(DEFAULT_100_TEXT);
    } catch {
      setFormError('Хатты сақтау мүмкін болмады.');
    } finally {
      setBusy(false);
    }
  };

  const pillBase = 'inline-flex min-h-[30px] items-center gap-2 rounded-full px-3.5 text-[11px] font-bold tracking-[0.16em]';

  return (
    <div
      ref={cardRef}
      className="relative overflow-hidden rounded-[34px] px-4 pb-5 pt-4"
      style={{
        border: `1px solid rgba(240,199,94,${unlocked && isOpenPhase ? 0.6 : 0.38})`,
        background: '#17120A',
        boxShadow: unlocked && isOpenPhase ? '0 0 40px rgba(240,199,94,0.16)' : 'none',
      }}
    >
      {/* жұмсақ жарық: хат ашылғанда қосылады */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ background: 'radial-gradient(ellipse 80% 70% at 50% 25%, rgba(240,199,94,0.30), transparent 75%)' }}
        initial={false}
        animate={{ opacity: phase === 'opening' || phase === 'open' ? 1 : phase === 'cracking' ? 0.5 : 0.18 }}
        transition={{ duration: reduced ? 0 : 1.2 }}
      />

      <div className="relative flex items-center justify-between gap-2">
        {unlocked && (phase === 'opening' || phase === 'open') ? (
          <motion.span
            initial={reduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            className={pillBase}
            style={{ background: '#E9BF55', color: '#2A1F08', boxShadow: '0 0 18px rgba(240,199,94,0.35)' }}
          >
            <MailOpen className="h-4 w-4" /> 100-КҮН АШЫЛДЫ
          </motion.span>
        ) : (
          <span
            className={pillBase}
            style={{ border: '1px solid rgba(240,199,94,0.4)', background: 'rgba(240,199,94,0.06)', color: 'rgba(251,243,220,0.78)' }}
          >
            {unlocked ? <Mail className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
            {unlocked ? '100-КҮНГЕ ДАЙЫН' : 'ҚҰЛЫПТАЛҒАН ХАТ'}
          </span>
        )}
        {unlocked && isOpenPhase && (
          <motion.button
            type="button"
            initial={reduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            onClick={() => cap && onToggleOpen(isReading ? null : cap.id)}
            className="inline-flex min-h-[44px] items-center gap-1 px-1 text-[15px] font-semibold underline decoration-[#F0C75E]/60 underline-offset-4"
            style={{ color: GOLD }}
          >
            {isReading ? 'Жабу' : 'Оқу'} {isReading ? <ChevronUp className="h-4 w-4" /> : <span aria-hidden="true">→</span>}
          </motion.button>
        )}
      </div>

      <div className="relative mt-1">
        <button
          type="button"
          onClick={play}
          disabled={!unlocked || phase !== 'closed'}
          aria-label={unlocked ? 'Конвертті ашу' : 'Құлыпталған конверт'}
          className="block w-full disabled:cursor-default"
        >
          <Envelope phase={phase} preview={preview} reduced={reduced} compact={preview.length > 56} />
        </button>
        {unlocked && phase === 'open' && (
          <>
            <Spark size={16} className="absolute left-[8%] top-[34%]" />
            <Spark size={11} className="absolute right-[8%] top-[44%]" />
          </>
        )}
      </div>

      {/* Құлыпталған күй: ашылу датасы, мәтін ешқашан көрсетілмейді */}
      {!unlocked && (
        <div className="relative mt-2 text-center">
          <p className="text-[14px]" style={{ color: CREAM }}>
            {cap ? 'Бұл хат сол күні ашылады' : 'Хат әлі салынбаған'}
          </p>
          <p className="mt-0.5 text-[13px] text-[#BDAE86]">Ашылу күні: {formatDateKz(unlockDate)}</p>
        </div>
      )}

      {/* Хат карта ішінде ашылады (openedId логикасы) */}
      <AnimatePresence initial={false}>
        {isReading && cap && (
          <motion.div
            key="letter"
            initial={reduced ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="relative overflow-hidden"
          >
            <div
              className="relative mt-3 rounded-[18px] py-3 pl-[34px] pr-3"
              style={{ background: 'repeating-linear-gradient(#FBF3DC, #FBF3DC 25px, #EBCFD2 26px)', fontFamily: "'Caveat', cursive" }}
            >
              <div className="absolute bottom-0 left-[22px] top-0 w-[2px] bg-[#F2A9C0]" />
              <div className="break-words text-[20px] font-bold leading-[26px] text-[#B4437A]">{cap.title}</div>
              <div className="whitespace-pre-wrap break-words text-[19px] leading-[26px] text-[#3A2A33]">{cap.text}</div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Әкімші: 100 күн хатын салу / өшіру */}
      {canCompose && (
        <div className="relative mt-3 border-t border-[#F0C75E]/15 pt-3">
          {!cap && !composeOpen && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => setComposeOpen(true)}
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#F0C75E]/45 text-[13px] font-semibold text-[#F0C75E] transition hover:bg-[#F0C75E]/5 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" /> 100 күн хатын салу
            </button>
          )}
          {!cap && composeOpen && (
            <div className="flex flex-col gap-2">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value.slice(0, 80))}
                placeholder="Хат тақырыбы"
                className="min-h-[44px] w-full rounded-xl border border-[#F0C75E]/25 bg-black/30 px-3 text-[13px] text-[#FBF3DC] outline-none placeholder:text-[#8C8266] focus:border-[#F0C75E]/60"
              />
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value.slice(0, 1000))}
                placeholder="Хат мәтіні…"
                rows={4}
                className="w-full resize-none rounded-xl border border-[#F0C75E]/25 bg-black/30 px-3 py-2 text-[13px] text-[#FBF3DC] outline-none placeholder:text-[#8C8266] focus:border-[#F0C75E]/60"
              />
              <label className="text-[11px] text-[#BDAE86]">
                Ашылу күні (есептелген 100-күн, өзгертуге болады)
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#F0C75E]/25 bg-black/30 px-3 text-[13px] text-[#FBF3DC] outline-none focus:border-[#F0C75E]/60"
                />
              </label>
              {formError && <p role="alert" className="text-[12px] text-rose-300">{formError}</p>}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setComposeOpen(false)}
                  disabled={busy}
                  className="min-h-[44px] flex-1 rounded-xl bg-white/5 text-[13px] font-semibold text-[#BDAE86] disabled:opacity-50"
                >
                  Бас тарту
                </button>
                <button
                  type="button"
                  onClick={submit}
                  disabled={busy || !title.trim() || !text.trim() || !date}
                  className="min-h-[44px] flex-1 rounded-xl text-[13px] font-bold text-[#1A1307] disabled:opacity-40"
                  style={{ background: 'linear-gradient(115deg, #F2CB62, #D9AD45)' }}
                >
                  {busy ? 'Сақталуда…' : 'Хатты салу'}
                </button>
              </div>
            </div>
          )}
          {cap && (
            <div className="flex items-center justify-between gap-2 text-[12px] text-[#BDAE86]">
              <span className="min-w-0 truncate">100-күн хаты салынған · {formatDateKz(cap.unlockDate)}</span>
              <button
                type="button"
                onClick={async () => {
                  if (!confirmDelete) { setConfirmDelete(true); return; }
                  setConfirmDelete(false);
                  await onDelete(cap.id);
                }}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1 px-2 text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" /> {confirmDelete ? 'Растау' : 'Өшіру'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ------------------------------------------------------------------ 2-карта

interface Letter200Props {
  cap: TimeCapsule | undefined;
  today: string;
  start: string;
  day200: string;
  canWrite: boolean; // false: API жүктелмеді — қайталанбас үшін форма жабық
  onSave: (text: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  openedId: string | null;
  onToggleOpen: (id: string | null) => void;
  reduced: boolean;
}

const Letter200Card: React.FC<Letter200Props> = ({
  cap, today, start, day200, canWrite, onSave, onDelete, openedId, onToggleOpen, reduced,
}) => {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const left = daysUntil(day200, today);
  // Бастау күнінен 200-ге дейінгі прогресс: 100-күні — дәл 50%
  const elapsed = Math.max(0, Math.min(200, 200 - left));
  const pct = Math.round((elapsed / 200) * 100);
  const unlocked = !!cap && cap.unlockDate <= today && !!cap.text;
  const isReading = !!cap && openedId === cap.id && unlocked;
  void start;

  const submit = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(text.trim());
      setText('');
    } catch {
      setError('Хатты сақтау мүмкін болмады. Қайтадан байқап көр.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div
        className="relative overflow-hidden rounded-[34px] px-4 pb-4 pt-4"
        style={{ border: '1px solid rgba(240,199,94,0.2)', background: '#151310' }}
      >
        <span
          className="inline-flex min-h-[30px] items-center gap-2 rounded-full px-3.5 text-[11px] font-bold tracking-[0.16em]"
          style={{ border: '1px solid rgba(240,199,94,0.3)', color: 'rgba(251,243,220,0.7)', background: 'rgba(255,255,255,0.03)' }}
        >
          {unlocked ? <MailOpen className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
          {unlocked ? '200-КҮНГЕ ХАТ АШЫЛДЫ' : '200-КҮНГЕ ҚҰЛЫПТАЛҒАН'}
        </span>

        <div className="mt-3 flex items-center gap-4">
          {/* құлыпты конверт */}
          <div
            className="relative h-[80px] w-[122px] shrink-0 overflow-hidden rounded-[10px]"
            style={{ background: 'linear-gradient(180deg, #BDB28F, #A99F80)', border: '1px solid rgba(240,199,94,0.35)', opacity: unlocked ? 1 : 0.92 }}
            aria-hidden="true"
          >
            <svg viewBox="0 0 122 80" className="absolute inset-0 h-full w-full">
              <path d="M0,0 L61,44 L122,0" fill="none" stroke="rgba(60,48,20,0.25)" strokeWidth="1.2" />
              <path d="M0,80 L48,38 M122,80 L74,38" stroke="rgba(60,48,20,0.2)" strokeWidth="1.2" />
            </svg>
            <span
              className="absolute left-1/2 top-1/2 flex h-[30px] w-[30px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full"
              style={{ background: 'linear-gradient(135deg, #F2CB62, #D9AD45)', boxShadow: '0 4px 12px rgba(0,0,0,0.35)' }}
            >
              {unlocked ? <MailOpen className="h-4 w-4 text-[#2A1F08]" /> : <Lock className="h-4 w-4 text-[#2A1F08]" />}
            </span>
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[15px] font-medium" style={{ color: CREAM }}>
                {left > 0 ? `${left} күн қалды` : 'Бүгін ашылады'}
              </span>
              <span className="text-[12px] text-[#BDAE86]">{pct}%</span>
            </div>
            <div className="relative mt-3 h-[5px] rounded-full bg-[#3A311B]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <div className="h-full rounded-full" style={{ width: `${pct}%`, background: 'linear-gradient(90deg, #B8892B, #F0C75E)' }} />
              <span
                className="absolute top-1/2 h-[14px] w-[14px] -translate-x-1/2 -translate-y-1/2 rounded-full"
                style={{ left: `${pct}%`, background: '#EBDCA6', boxShadow: '0 0 12px rgba(240,199,94,0.75)' }}
              />
            </div>
            <div className="mt-2 flex justify-between text-[10.5px] font-semibold tracking-[0.12em] text-[#8C8266]">
              <span>100-КҮН</span>
              <span>200-КҮН</span>
            </div>
          </div>
        </div>

        {/* Хат сақталған: форма жоқ, тек құлыпты күй */}
        {cap && (
          <div className="mt-4 rounded-2xl px-4 py-3" style={{ border: '1px dashed rgba(240,199,94,0.3)', background: 'rgba(255,255,255,0.025)' }}>
            {unlocked ? (
              <>
                <button
                  type="button"
                  onClick={() => onToggleOpen(isReading ? null : cap.id)}
                  className="flex min-h-[44px] w-full items-center justify-between text-[14px] font-semibold"
                  style={{ color: GOLD }}
                >
                  <span>Өзіңе жазған хат ашылды</span>
                  <span>{isReading ? 'Жабу' : 'Оқу →'}</span>
                </button>
                {isReading && (
                  <p className="mt-1 whitespace-pre-wrap break-words text-[19px] leading-[25px]" style={{ fontFamily: "'Caveat', cursive", color: CREAM }}>
                    {cap.text}
                  </p>
                )}
              </>
            ) : (
              <p className="flex items-center gap-2 text-[14px]" style={{ color: CREAM }}>
                <Lock className="h-4 w-4 shrink-0" style={{ color: CORAL }} />
                Хат сақталды · 200-күні ашылады
              </p>
            )}
            <p className="mt-1 text-[12px] text-[#BDAE86]">Ашылу күні: {formatDateKz(cap.unlockDate)}</p>
            {!unlocked && (
              <button
                type="button"
                onClick={async () => {
                  if (!confirmDelete) { setConfirmDelete(true); return; }
                  setConfirmDelete(false);
                  await onDelete(cap.id);
                }}
                className="mt-1 inline-flex min-h-[44px] items-center gap-1 text-[12px] text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" /> {confirmDelete ? 'Растау: хат өшіріледі' : 'Хатты өшіру'}
              </button>
            )}
          </div>
        )}

        {/* Хат жоқ: жазу формасы */}
        {!cap && canWrite && (
          <div
            className="relative mt-4 rounded-2xl"
            style={{ border: '1.5px dashed rgba(240,199,94,0.35)', background: '#1B1A16' }}
          >
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value.slice(0, SELF_MAX))}
              placeholder="Өзіңе хат жаз…"
              rows={3}
              aria-label="200-күнге хат"
              className="min-h-[88px] w-full resize-none rounded-2xl bg-transparent px-4 pb-7 pt-3 text-[#FBF3DC] outline-none placeholder:text-white/35"
              style={{ fontFamily: "'Caveat', cursive", fontSize: 21, lineHeight: '26px' }}
            />
            <span className="pointer-events-none absolute bottom-2 left-4 text-[10.5px] text-[#8C8266]">
              {text.length}/{SELF_MAX}
            </span>
            <PenLine className="pointer-events-none absolute bottom-3 right-4 h-5 w-5 text-[#8C8266]" />
          </div>
        )}
        {!cap && !canWrite && (
          <p className="mt-4 rounded-2xl border border-dashed border-[#F0C75E]/25 px-4 py-3 text-[13px] text-[#BDAE86]">
            Хатты қазір сақтау мүмкін емес — байланыс қалпына келгенде қайта ашып көр.
          </p>
        )}
      </div>

      {!cap && canWrite && (
        <div className="mt-4">
          <button
            type="button"
            onClick={submit}
            disabled={busy || !text.trim()}
            className="flex min-h-[56px] w-full items-center justify-center gap-3 rounded-[30px] px-4 text-[17px] font-bold text-[#1A1307] transition active:scale-[0.99] disabled:opacity-60"
            style={{ background: 'linear-gradient(115deg, #F2CB62 0%, #E8BF55 55%, #D9AD45 100%)', boxShadow: reduced ? 'none' : '0 10px 30px rgba(240,199,94,0.28)' }}
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Save className="h-5 w-5" />}
            <span>{busy ? 'Сақталуда…' : 'Хатты сақтау'}</span>
          </button>
          {error && <p role="alert" className="mt-2 text-center text-[12px] text-rose-300">{error}</p>}
          <p className="mt-3 text-center text-[13px] leading-snug text-[#BDAE86]">
            Бұл хат 200-күні өзіңе келеді. Қазіргі көңіл күйіңді либо сезіміңді жаз.
          </p>
        </div>
      )}
    </div>
  );
};

// ------------------------------------------------------------------ жиынтық

export const DoubleCapsuleCards: React.FC<DoubleCapsuleCardsProps> = ({
  user,
  progress,
  showHeader = false,
  allowAdminCompose = false,
}) => {
  const reduced = usePrefersReducedMotion();
  const [capsules, setCapsules] = useState<TimeCapsule[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [openedId, setOpenedId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const userId = user?.id || '';
  const today = getAlmatyToday();
  // Даталар бір рет есептеліп, localStorage-та тұрақты тұрады
  const dates = useMemo(
    () => getStableAnniversaryDates(userId || 'guest', progress),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userId, progress.playedDates, progress.lastPlayedDate, progress.daysPlayed, progress.anniversary100Date, progress.futureLetter200Date]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      setCapsules(await fetchCapsules());
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Бірнеше болса — ең жаңасы
  const adminCap = useMemo(
    () => capsules.filter((c) => c.kind === 'admin100').sort((a, b) => b.createdAt - a.createdAt)[0],
    [capsules]
  );
  const selfCap = useMemo(
    () => capsules.find((c) => c.kind === 'self200' && c.ownerId === userId),
    [capsules, userId]
  );

  const handleCompose = async (title: string, text: string, date: string) => {
    const created = await createCapsule(title, text, date, {
      kind: 'admin100',
      ownerId: userId,
      unlockDay: 100,
      createdFor: dates.start,
    });
    setCapsules((prev) => [...prev, created]);
  };

  const handleSaveSelf = async (text: string) => {
    setActionError(null);
    // Қайта сақтаудың алдын алу: алдымен серверден тексереміз
    let fresh: TimeCapsule[];
    try {
      fresh = await fetchCapsules();
    } catch {
      throw new Error('load');
    }
    if (fresh.some((c) => c.kind === 'self200' && c.ownerId === userId)) {
      setCapsules(fresh);
      return;
    }
    try {
      const created = await createCapsule('Хат өзіме · 200-күн', text, dates.day200, {
        kind: 'self200',
        ownerId: userId,
        unlockDay: 200,
        createdFor: dates.start,
      });
      setCapsules([...fresh, created]);
    } catch (err) {
      if ((err as { status?: number }).status === 409) {
        void load();
        return;
      }
      throw err;
    }
  };

  const handleDelete = async (id: string) => {
    const prev = capsules;
    setCapsules((cur) => cur.filter((c) => c.id !== id));
    setActionError(null);
    try {
      await deleteCapsule(id);
    } catch {
      setCapsules(prev);
      setActionError('Өшіру мүмкін болмады.');
    }
  };

  return (
    <section aria-label="Қос капсула" className="relative">
      {showHeader && (
        <header className="mb-6 text-center">
          <span
            className="mx-auto flex h-[44px] w-[44px] items-center justify-center rounded-full"
            style={{ border: '1.5px solid rgba(240,199,94,0.55)', background: 'rgba(240,199,94,0.07)', boxShadow: '0 0 24px rgba(240,199,94,0.18)' }}
          >
            <Mail className="h-5 w-5" style={{ color: GOLD }} />
          </span>
          <h2 className="mt-5 font-serif text-[33px] italic leading-[1.15]" style={{ color: CREAM }}>
            Екі капсула 
            <br />
            <span style={{ color: GOLD }}>екі сыйлық</span>
          </h2>
          <p className="mt-3 text-[15px] text-[#BDAE86]">Бірі ашылды, бірі 200-күнге жабылды.</p>
        </header>
      )}

      {loading && (
        <p className="mb-3 flex items-center justify-center gap-2 text-[12px] text-[#BDAE86]" role="status">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Хаттар жүктеліп жатыр…
        </p>
      )}
      {loadFailed && (
        <div role="alert" className="mb-3 flex items-center justify-between gap-2 rounded-2xl border border-rose-300/30 bg-rose-300/10 px-3 py-2 text-[12px] text-rose-200">
          <span>Хаттарды жүктеу мүмкін болмады</span>
          <button type="button" onClick={() => void load()} className="inline-flex min-h-[44px] items-center gap-1 px-2 font-semibold">
            <RefreshCw className="h-3.5 w-3.5" /> Қайта
          </button>
        </div>
      )}
      {actionError && <p role="alert" className="mb-3 text-center text-[12px] text-rose-300">{actionError}</p>}

      <Letter100Card
        cap={adminCap}
        today={today}
        day100={dates.day100}
        openedId={openedId}
        onToggleOpen={setOpenedId}
        canCompose={allowAdminCompose}
        onCompose={handleCompose}
        onDelete={handleDelete}
        disabled={loading || loadFailed}
        reduced={reduced}
      />

      {/* Екі картаны байланыстыратын жұқа алтын уақыт сызығы */}
      <div className="relative flex h-[26px] items-center justify-center" aria-hidden="true">
        <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2" style={{ background: 'linear-gradient(180deg, rgba(240,199,94,0.7), rgba(240,199,94,0.3))' }} />
        <span className="relative h-3 w-3 rotate-45" style={{ background: GOLD, boxShadow: '0 0 14px rgba(240,199,94,0.8)' }} />
      </div>

      <Letter200Card
        cap={selfCap}
        today={today}
        start={dates.start}
        day200={dates.day200}
        canWrite={!loading && !loadFailed}
        onSave={handleSaveSelf}
        onDelete={handleDelete}
        openedId={openedId}
        onToggleOpen={setOpenedId}
        reduced={reduced}
      />
    </section>
  );
};
