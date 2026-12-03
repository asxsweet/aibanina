import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Loader2, Sparkles, Trophy, X } from 'lucide-react';
import type { DailyContent, DailyMessage, DailyQuestionAnswer, DailyReply, Photo, UserProgress } from '../types';
import { fetchAllReplies } from '../utils/extrasUtils';
import { fetchMyAnswers } from '../utils/dailyQuestionApi';
import { fetchScores, type ScoreRow } from '../utils/featureApi';
import { fetchPhotos } from '../utils/photoUtils';
import {
  buildChronicleDays,
  buildChronicleStats,
  pickBestWords,
  type ChronicleDay,
} from '../utils/chronicleData';
import { captureNodeToPng, downloadDataUrl } from '../utils/captureUtils';
import { Passport100Page, PASSPORT_H, PASSPORT_W } from './Passport100Page';

interface Chronicle100ModalProps {
  isOpen: boolean;
  onClose: () => void;
  progress: UserProgress;
  /** Ағымдағы пайдаланушы id — рекордтарды сүзу үшін. */
  userId: string | null;
  getMessageForDay: (day: number) => DailyMessage;
  getContentForDay: (day: number) => DailyContent;
}

const BG = '#0C0A07';
const GOLD = '#F0C75E';

interface Remote {
  replies: DailyReply[];
  answers: DailyQuestionAnswer[];
  photos: Photo[];
  scores: ScoreRow[];
}

const EMPTY_REMOTE: Remote = { replies: [], answers: [], photos: [], scores: [] };

// Паспортты экранға сыйдыру: 540 px бетті контейнер еніне масштабтаймыз.
function useFitScale(designWidth: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.65);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setScale(Math.min(1, el.clientWidth / designWidth));
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  });
  return { ref, scale };
}

// ---------------------------------------------------------------- карталар

const DayChip: React.FC<{ day: number; className?: string }> = ({ day, className = '' }) => (
  <span
    className={`absolute -top-[13px] left-3 z-10 rounded-full px-2.5 text-[10px] font-bold tracking-[0.14em] text-[#FBF3DC] ${className}`}
    style={{ border: '1px solid rgba(240,199,94,0.55)', background: '#15110A', lineHeight: '20px' }}
  >
    КҮН {day}
  </span>
);

// Кремді блокнот (exportUtils-тегі стиль: FFFBFA, жолақты қағаз, қызғылт жиек).
const LetterCard: React.FC<{ item: ChronicleDay }> = ({ item }) => {
  const isQuestion = item.kind === 'question';
  return (
    <div
      className="relative overflow-hidden rounded-[22px]"
      style={{ background: '#FFFBFA', border: '2px solid #3A2E17', fontFamily: "'Caveat', cursive" }}
    >
      <div
        className="relative py-3 pl-[34px] pr-3"
        style={{ background: 'repeating-linear-gradient(#FEFEFE, #FEFEFE 21px, #E8DDE6 22px)' }}
      >
        <div className="absolute bottom-0 left-[24px] top-0 w-[2px]" style={{ background: '#F2A9C0' }} />
        {isQuestion && <div className="mb-1 text-[11px] font-bold tracking-[0.1em] text-[#B4437A]" style={{ fontFamily: 'Manrope, sans-serif' }}>СҰРАҚ</div>}
        {!isQuestion && item.title && (
          <div className="text-[18px] font-bold leading-[22px] text-[#B4437A]">{item.title}</div>
        )}
        {item.text ? (
          <div className="text-[17px] leading-[22px] text-[#3A2A33]">{isQuestion ? item.text : `«${item.text}»`}</div>
        ) : (
          <div className="text-[16px] leading-[22px] text-[#8B7A66]">Бұл күннің хаты әзірге бос.</div>
        )}
        {item.hint && <div className="mt-1 text-[16px] leading-[20px] text-[#D9497A]">{item.hint}</div>}
      </div>
    </div>
  );
};

const Bubble: React.FC<{ emoji: string; text: string }> = ({ emoji, text }) => (
  <div
    className="relative flex items-start gap-2 rounded-[24px] p-2.5"
    style={{ border: '1px solid rgba(240,199,94,0.32)', background: 'linear-gradient(180deg, #26211A, #1B1710)' }}
  >
    <span
      className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[18px]"
      style={{ border: '1.5px solid rgba(240,199,94,0.55)', background: 'rgba(58,47,21,0.6)' }}
    >
      {emoji}
    </span>
    <span className="min-w-0 break-words pt-0.5 text-[18px] leading-[20px] text-[#F6E9C4]" style={{ fontFamily: "'Caveat', cursive" }}>
      {text}
    </span>
  </div>
);

const RecordChip: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div
    className="flex items-center gap-2 rounded-[26px] py-2 pl-2 pr-3"
    style={{ border: '1px solid rgba(240,199,94,0.4)', background: 'linear-gradient(180deg, #211C10, #17130B)' }}
  >
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full" style={{ background: 'linear-gradient(135deg, #F2CB62, #D9AD45)' }}>
      <Trophy className="h-[18px] w-[18px] text-[#2A1F08]" />
    </span>
    <span className="flex min-w-0 flex-col">
      <span className="truncate text-[11px] font-medium leading-tight text-[#B9AB84]">{label}</span>
      <span className="truncate font-serif text-[22px] font-semibold leading-none text-[#F6E9C4]">{value}</span>
    </span>
  </div>
);

const PhotoCard: React.FC<{ photos: Photo[] }> = ({ photos }) => {
  const first = photos[0];
  return (
    <div
      className="relative overflow-hidden rounded-[20px]"
      style={{ border: '1.5px solid rgba(240,199,94,0.35)', background: '#1B1710', aspectRatio: '5 / 4' }}
    >
      {first.mediaType === 'video' ? (
        <video src={first.dataUrl} muted playsInline preload="metadata" className="h-full w-full object-cover" />
      ) : (
        <img src={first.dataUrl} alt={first.caption || 'Фото'} loading="lazy" decoding="async" className="h-full w-full object-cover" />
      )}
      {(first.caption || photos.length > 1) && (
        <div
          className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 px-2.5 pb-1.5 pt-6 text-[#FBF3DC]"
          style={{ background: 'linear-gradient(180deg, transparent, rgba(12,10,7,0.78))' }}
        >
          <span className="min-w-0 truncate text-[15px] leading-none" style={{ fontFamily: "'Caveat', cursive" }}>
            {first.caption}
          </span>
          {photos.length > 1 && <span className="shrink-0 text-[10px] font-bold">+{photos.length - 1}</span>}
        </div>
      )}
    </div>
  );
};

// Жіптегі түйін: 4 бұрышты жарқыраған жұлдыз.
const ThreadStar: React.FC = () => (
  <span className="relative flex h-6 w-6 items-center justify-center">
    <span className="absolute inset-0 rounded-full" style={{ background: 'radial-gradient(circle, rgba(240,199,94,0.4), transparent 70%)' }} />
    <svg viewBox="0 0 24 24" className="relative h-[18px] w-[18px]" aria-hidden="true">
      <path d="M12 0.5 L14.3 9.7 L23.5 12 L14.3 14.3 L12 23.5 L9.7 14.3 L0.5 12 L9.7 9.7 Z" fill="#F6D77A" />
    </svg>
  </span>
);

const Connector: React.FC<{ side: 'left' | 'right' }> = ({ side }) => (
  <span
    aria-hidden="true"
    className="absolute top-1/2 h-px w-[10px]"
    style={{ [side === 'left' ? 'right' : 'left']: -10, background: 'rgba(240,199,94,0.45)' }}
  />
);

const Row: React.FC<{ left?: React.ReactNode; right?: React.ReactNode; reduced: boolean }> = ({ left, right, reduced }) => (
  <motion.div
    initial={reduced ? false : { opacity: 0 }}
    whileInView={{ opacity: 1 }}
    viewport={{ once: true, margin: '0px 0px -8% 0px' }}
    transition={{ duration: 0.35 }}
    className="grid items-center"
    style={{ gridTemplateColumns: 'minmax(0,1fr) 20px minmax(0,1fr)' }}
  >
    <div className="relative min-w-0 py-2">{left && (<>{left}<Connector side="left" /></>)}</div>
    <div className="flex justify-center"><ThreadStar /></div>
    <div className="relative min-w-0 py-2">{right && (<>{right}<Connector side="right" /></>)}</div>
  </motion.div>
);

const DayEntry: React.FC<{ item: ChronicleDay; reduced: boolean }> = React.memo(({ item, reduced }) => {
  const rightTop: React.ReactNode[] = [];
  if (item.answer?.answer) rightTop.push(<Bubble key="a" emoji="💌" text={item.answer.answer} />);
  if (item.reply && (item.reply.mood || item.reply.text)) {
    rightTop.push(<Bubble key="r" emoji={item.reply.mood || '💬'} text={item.reply.text || 'Реакция қалдырды'} />);
  }
  const hasBottom = item.photos.length > 0 || item.records.length > 0;

  return (
    <div className="pt-3">
      <Row
        reduced={reduced}
        left={
          <div className="relative pt-[2px]">
            <DayChip day={item.day} />
            <LetterCard item={item} />
          </div>
        }
        right={rightTop.length ? <div className="flex flex-col gap-2">{rightTop}</div> : undefined}
      />
      {hasBottom && (
        <Row
          reduced={reduced}
          left={item.photos.length ? <PhotoCard photos={item.photos} /> : undefined}
          right={
            item.records.length ? (
              <div className="flex flex-col gap-2">
                {item.records.map((r) => (
                  <RecordChip key={r.gameId} label={r.label} value={r.value} />
                ))}
              </div>
            ) : undefined
          }
        />
      )}
    </div>
  );
});
DayEntry.displayName = 'DayEntry';

// ---------------------------------------------------------------- модалка

export const Chronicle100Modal: React.FC<Chronicle100ModalProps> = ({
  isOpen,
  onClose,
  progress,
  userId,
  getMessageForDay,
  getContentForDay,
}) => {
  const exportRef = useRef<HTMLDivElement>(null);
  const savedTimerRef = useRef<number | null>(null);
  const [reduced] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
  const [remote, setRemote] = useState<Remote>(EMPTY_REMOTE);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  const [making, setMaking] = useState(false);
  const [done, setDone] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { ref: fitRef, scale } = useFitScale(PASSPORT_W);

  // Деректерді әр ашуда жаңартамыз; әр көз өз алдына: біреуі құласа, қалғаны көрінеді.
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoading(true);
    setFailed([]);
    setNotice(null);
    setDone(false);
    (async () => {
      const [r, a, p, s] = await Promise.allSettled([
        fetchAllReplies(),
        fetchMyAnswers(),
        fetchPhotos(),
        fetchScores(),
      ]);
      if (cancelled) return;
      const miss: string[] = [];
      const next: Remote = { replies: [], answers: [], photos: [], scores: [] };
      if (r.status === 'fulfilled') next.replies = r.value; else miss.push('жауаптар');
      if (a.status === 'fulfilled') next.answers = a.value; else miss.push('сұрақ жауаптары');
      if (p.status === 'fulfilled') next.photos = p.value; else miss.push('фотолар');
      if (s.status === 'fulfilled' && s.value) next.scores = s.value.scores || []; else miss.push('ойын рекордтары');
      setRemote(next);
      setFailed(miss);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  useEffect(
    () => () => {
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    },
    []
  );

  const sources = useMemo(
    () => ({ progress, getMessageForDay, getContentForDay, ...remote }),
    [progress, getMessageForDay, getContentForDay, remote]
  );
  const days = useMemo(() => (isOpen ? buildChronicleDays(sources, userId) : []), [isOpen, sources, userId]);
  const stats = useMemo(() => buildChronicleStats(days, sources, userId), [days, sources, userId]);
  const quotes = useMemo(() => pickBestWords(days), [days]);

  const handleMake = useCallback(async () => {
    const node = exportRef.current;
    if (!node || making || !days.length) return;
    setMaking(true);
    setNotice(null);
    try {
      const dataUrl = await captureNodeToPng(node, { backgroundColor: BG, scale: 2 });
      downloadDataUrl(dataUrl, '100-kun-pasporty.png');
      setDone(true);
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = window.setTimeout(() => setDone(false), 2400);
    } catch {
      setNotice('Паспортты жасау мүмкін болмады. Қайтадан байқап көр.');
    } finally {
      setMaking(false);
    }
  }, [days.length, making]);

  const pill: Array<[string, string]> = [
    [String(stats.days), 'күн'],
    [String(stats.letters), 'хат'],
    [String(stats.answers), 'жауап'],
    [String(stats.photos), 'фото'],
  ];

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="chronicle-100"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduced ? 0 : 0.25 }}
          className="fixed inset-0 z-[85] text-[#FBF3DC]"
          style={{ background: BG }}
          role="dialog"
          aria-modal="true"
          aria-label="100 күн жылнамасы"
        >
          <div className="relative mx-auto h-full w-full max-w-[430px]">
            <div className="no-scrollbar h-full overflow-y-auto overflow-x-hidden px-3" style={{ paddingBottom: 130 }}>
              {/* Атау */}
              <header className="relative pb-3 text-center" style={{ paddingTop: 'max(52px, calc(env(safe-area-inset-top, 0px) + 20px))' }}>
                <h1 className="font-serif text-[38px] font-medium italic leading-none text-[#F0C75E]" style={{ textShadow: '0 0 22px rgba(240,199,94,0.25)' }}>
                  100 күн жылнамасы
                </h1>
                <div
                  className="mx-auto mt-4 inline-flex items-center justify-center gap-2 rounded-full px-4 py-[5px] text-[14px]"
                  style={{ border: '1px solid rgba(240,199,94,0.38)', background: '#17130B' }}
                >
                  {pill.map(([n, w], i) => (
                    <React.Fragment key={w}>
                      {i > 0 && <span className="text-[#F0C75E]/60">•</span>}
                      <span>
                        <b className="font-bold text-[#F0C75E]">{n}</b>{' '}
                        <span className="font-medium text-[#EFE3BC]">{w}</span>
                      </span>
                    </React.Fragment>
                  ))}
                </div>
                {loading && (
                  <p className="mt-3 flex items-center justify-center gap-2 text-[12px] text-[#BDAE86]" role="status">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Жылнама жүктеліп жатыр…
                  </p>
                )}
                {!loading && failed.length > 0 && (
                  <p className="mx-auto mt-3 max-w-[320px] rounded-2xl border border-rose-300/30 bg-rose-300/10 px-3 py-2 text-[12px] leading-snug text-rose-200" role="status">
                    Кейбір деректер жүктелмеді ({failed.join(', ')}). Хаттар көрсетіліп тұр — кейінірек қайта ашып көр.
                  </p>
                )}
              </header>

              {/* Уақыт шкаласы */}
              {days.length === 0 ? (
                <div className="mx-auto mt-10 max-w-[300px] rounded-[24px] p-6 text-center" style={{ border: '1px solid rgba(240,199,94,0.3)', background: '#17130B' }}>
                  <Sparkles className="mx-auto mb-3 h-6 w-6 text-[#F0C75E]" />
                  <p className="font-serif text-[22px] italic text-[#F6E9C4]">Жылнама әзірге бос</p>
                  <p className="mt-2 text-[13px] leading-snug text-[#BDAE86]">Алғашқы жұлдызды алғаннан кейін мұнда бірінші күн пайда болады.</p>
                </div>
              ) : (
                <div className="relative mt-3">
                  {/* Алтын жіп */}
                  <div
                    aria-hidden="true"
                    className="absolute bottom-0 top-0 w-[3px] -translate-x-1/2 rounded-full"
                    style={{
                      left: '50%',
                      background: 'linear-gradient(180deg, transparent 0%, rgba(240,199,94,0.55) 6%, rgba(240,199,94,0.55) 94%, transparent 100%)',
                      boxShadow: '0 0 10px rgba(240,199,94,0.35)',
                    }}
                  />
                  <div
                    aria-hidden="true"
                    className="absolute bottom-0 top-0 w-[8px] -translate-x-1/2"
                    style={{
                      left: '50%',
                      backgroundImage: 'radial-gradient(circle, rgba(246,215,122,0.85) 1.6px, transparent 2.2px)',
                      backgroundSize: '8px 38px',
                      backgroundPosition: 'center 12px',
                      opacity: 0.8,
                    }}
                  />
                  <div className="relative">
                    {days.map((d) => (
                      <DayEntry key={d.day} item={d} reduced={reduced} />
                    ))}
                  </div>
                </div>
              )}

              {/* Лента аяғындағы бір беттік паспорт */}
              {days.length > 0 && (
                <section className="mt-10" aria-label="100 күн паспорты">
                  <div
                    ref={fitRef}
                    className="relative mx-auto w-full overflow-hidden rounded-[6px]"
                    style={{ height: PASSPORT_H * scale, boxShadow: '0 0 40px rgba(240,199,94,0.15)' }}
                  >
                    <div style={{ width: PASSPORT_W, height: PASSPORT_H, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
                      <Passport100Page stats={stats} quotes={quotes} />
                    </div>
                  </div>
                </section>
              )}
            </div>

            {/* Жабу */}
            <button
              onClick={onClose}
              className="absolute right-3 z-20 flex h-11 w-11 items-center justify-center rounded-full border border-[#F0C75E]/40 bg-[#0C0A07]/70 text-[#F0C75E] transition active:scale-95"
              style={{ top: 'max(48px, calc(env(safe-area-inset-top, 0px) + 16px))' }}
              aria-label="Жабу"
            >
              <X className="h-5 w-5" />
            </button>

            {/* Негізгі CTA */}
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-6 pt-12"
              style={{
                paddingBottom: 'max(24px, env(safe-area-inset-bottom, 0px))',
                background: `linear-gradient(180deg, transparent 0%, ${BG} 55%)`,
              }}
            >
              <button
                onClick={handleMake}
                disabled={making || days.length === 0}
                className="pointer-events-auto flex min-h-[56px] w-full items-center justify-center gap-3 rounded-[30px] px-4 text-[18px] font-bold text-[#1A1307] transition active:scale-[0.99] disabled:opacity-60"
                style={{
                  background: 'linear-gradient(115deg, #F2CB62 0%, #E8BF55 55%, #D9AD45 100%)',
                  boxShadow: '0 10px 30px rgba(240,199,94,0.28)',
                }}
              >
                {making ? <Loader2 className="h-5 w-5 animate-spin" /> : done ? <Check className="h-5 w-5" /> : <Sparkles className="h-5 w-5" />}
                <span>{making ? 'Паспорт жасалып жатыр…' : done ? 'Паспорт сақталды' : 'Паспортты жасау'}</span>
              </button>
              {notice && (
                <p role="alert" className="pointer-events-auto mt-2 text-center text-[12px] text-rose-300">
                  {notice}
                </p>
              )}
            </div>

            {/* Экспортқа арналған масштабсыз көшірме (экраннан тыс) */}
            {days.length > 0 && (
              <div aria-hidden="true" style={{ position: 'fixed', left: -10000, top: 0, width: PASSPORT_W, height: PASSPORT_H, pointerEvents: 'none' }}>
                <div ref={exportRef} style={{ width: PASSPORT_W, height: PASSPORT_H }}>
                  <Passport100Page stats={stats} quotes={quotes} />
                </div>
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
