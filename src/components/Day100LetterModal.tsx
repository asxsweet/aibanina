import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { MailOpen, Sparkles, X } from 'lucide-react';
import type { DailyMessage } from '../types';
import { Envelope } from './DoubleCapsuleCards';
import type { Phase } from './DoubleCapsuleCards';

interface Day100LetterModalProps {
  isOpen: boolean;
  message: DailyMessage | null;
  onClose: () => void;
}

const GOLD = '#F0C75E';
const CREAM = '#FBF3DC';

function usePrefersReducedMotion() {
  const [reduced] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
  return reduced;
}

// 100-күнгі күнделікті хат — видеодағы конверт анимациясымен ашылады.
// Бұл экран тек 100-күн хатына арналған; қалған күндер әдеттегі MessageCard-ты қолданады.
export const Day100LetterModal: React.FC<Day100LetterModalProps> = ({ isOpen, message, onClose }) => {
  const reduced = usePrefersReducedMotion();
  const [phase, setPhase] = useState<Phase>('closed');
  const [showFull, setShowFull] = useState(false);
  const timers = useRef<number[]>([]);

  const clearTimers = useCallback(() => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  }, []);

  // Ашылу тізбегі видеодағыдай: мөр жарылады → қақпақ ашылады → хат көтеріліп,
  // мәтін теріледі → «Оқу» түймесі шығады.
  useEffect(() => {
    if (!isOpen || !message) {
      clearTimers();
      setPhase('closed');
      setShowFull(false);
      return;
    }
    clearTimers();
    setShowFull(false);

    if (reduced) {
      setPhase('open');
      return clearTimers;
    }

    setPhase('cracking');
    timers.current.push(window.setTimeout(() => setPhase('opening'), 700));
    timers.current.push(window.setTimeout(() => setPhase('open'), 700 + 3600));

    return clearTimers;
  }, [isOpen, message, reduced, clearTimers]);

  // Escape жабады.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  // Ашық тұрғанда артқы беттің айналдырылуын тоқтатамыз.
  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isOpen]);

  const text = message?.text || '';
  // The day-100 note is short; type the whole line on the envelope exactly
  // like the reference video instead of truncating it.
  const preview = text;

  return (
    <AnimatePresence>
      {isOpen && message && (
        <motion.div
          key="day100-letter"
          role="dialog"
          aria-modal="true"
          aria-label="100-күн хаты"
          className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-black/80 px-4 py-8 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduced ? 0 : 0.3 }}
          onClick={onClose}
        >
          <motion.div
            className="relative w-full max-w-[430px] overflow-hidden rounded-[34px] px-5 pb-6 pt-5"
            style={{
              background: '#17120A',
              border: '1px solid rgba(240,199,94,0.55)',
              boxShadow: '0 0 60px rgba(240,199,94,0.18)',
            }}
            initial={reduced ? false : { opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? undefined : { opacity: 0, y: 18, scale: 0.98 }}
            transition={{ duration: reduced ? 0 : 0.45, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Жұмсақ алтын жарық: конверт ашылғанда күшейеді */}
            <motion.div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background: 'radial-gradient(ellipse 80% 70% at 50% 28%, rgba(240,199,94,0.30), transparent 75%)',
              }}
              initial={false}
              animate={{
                opacity: phase === 'opening' || phase === 'open' ? 1 : phase === 'cracking' ? 0.5 : 0.18,
              }}
              transition={{ duration: reduced ? 0 : 1.2 }}
            />

            <div className="relative flex items-center justify-between gap-2">
              <span
                className="inline-flex min-h-[30px] items-center gap-2 rounded-full px-3.5 text-[11px] font-bold tracking-[0.16em]"
                style={{ background: '#E9BF55', color: '#2A1F08', boxShadow: '0 0 18px rgba(240,199,94,0.35)' }}
              >
                <MailOpen className="h-4 w-4" />
                {phase === 'open' ? '100-КҮН ХАТЫ АШЫЛДЫ' : '100-КҮН ХАТЫ'}
              </span>
              <button
                type="button"
                onClick={onClose}
                aria-label="Жабу"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#BDAE86] transition hover:bg-white/5 hover:text-[#FBF3DC]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="relative mt-2 text-center text-[13px] leading-snug text-[#BDAE86]">
              {phase === 'open' ? 'Хат ашылды — оқып көр' : 'Хат ашылып жатыр…'}
            </p>

            <div className="relative mt-1 flex justify-center">
              <Envelope phase={phase} preview={preview} reduced={reduced} />
              {phase === 'open' && (
                <>
                  <Sparkles className="absolute left-[10%] top-[36%] h-4 w-4" style={{ color: GOLD }} />
                  <Sparkles className="absolute right-[10%] top-[48%] h-3 w-3" style={{ color: CREAM }} />
                </>
              )}
            </div>

            {phase === 'open' && !showFull && (
              <motion.button
                type="button"
                initial={reduced ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: reduced ? 0 : 0.35 }}
                onClick={() => setShowFull(true)}
                className="relative mt-4 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[28px] text-[17px] font-bold text-[#1A1307] transition active:scale-[0.99]"
                style={{
                  background: 'linear-gradient(115deg, #F2CB62 0%, #E8BF55 55%, #D9AD45 100%)',
                  boxShadow: reduced ? 'none' : '0 10px 30px rgba(240,199,94,0.28)',
                }}
              >
                <Sparkles className="h-5 w-5" /> Оқу
              </motion.button>
            )}

            <AnimatePresence initial={false}>
              {showFull && (
                <motion.div
                  key="full-letter"
                  initial={reduced ? false : { opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="relative overflow-hidden"
                >
                  <div
                    className="relative mt-4 rounded-[18px] py-3 pl-[34px] pr-4"
                    style={{
                      background: 'repeating-linear-gradient(#FBF3DC, #FBF3DC 25px, #EBCFD2 26px)',
                      fontFamily: "'Caveat', cursive",
                    }}
                  >
                    <div className="absolute bottom-0 left-[22px] top-0 w-[2px] bg-[#F2A9C0]" />
                    {message.title && (
                      <div className="break-words text-[22px] font-bold leading-[28px] text-[#B4437A]">
                        {message.title}
                      </div>
                    )}
                    <div className="whitespace-pre-wrap break-words text-[20px] leading-[27px] text-[#3A2A33]">
                      {message.text}
                    </div>
                    {message.hint && (
                      <div className="mt-2 break-words text-[17px] italic leading-[24px] text-[#8A5A6B]">
                        {message.hint}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={onClose}
                    className="mt-4 flex min-h-[48px] w-full items-center justify-center rounded-[26px] border border-[#F0C75E]/40 text-[15px] font-semibold text-[#F0C75E] transition hover:bg-[#F0C75E]/5"
                  >
                    Жабу
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
