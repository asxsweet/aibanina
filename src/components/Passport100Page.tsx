import React, { useMemo } from 'react';
import { Flame, Gamepad2, Heart, Image as ImageIcon, MailOpen, MessageCircleHeart, Palette, Sparkles, Trophy } from 'lucide-react';
import type { ChronicleQuote, ChronicleStats } from '../utils/chronicleData';
import { formatThousands } from '../utils/chronicleData';

// «100 күн паспорты» — 540x720 px тұрақты бет (макет: 1080x1440, PNG scale=2).
// Экранда да, экспортта да осы компонент: html2canvas-қа сай — filter/blur жоқ,
// градиент мәтін data-gold-text арқылы экспортта тұтас алтынға ауысады.

export const PASSPORT_W = 540;
export const PASSPORT_H = 720;

const GOLD = '#F0C75E';
const FRAME = '#D9B24E';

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

// Тәждің төбелері (540 координата торында) — макеттен алынған.
const CROWN: Array<[number, number]> = [[175, 135], [175, 86], [217, 113], [270, 60], [322, 113], [365, 86], [365, 135]];
const CROWN_BASE: Array<[number, number]> = [[175, 135], [365, 135]];
const CROWN_INNER: Array<[number, number]> = [[188, 118], [352, 118]];
const BRIGHT: Array<[number, number, number]> = [[175, 86, 5], [217, 113, 4], [270, 60, 6], [322, 113, 4], [365, 86, 5]];
const SPARKLES: Array<[number, number]> = [[270, 28], [235, 42], [305, 42]];

function dotsAlong(points: Array<[number, number]>, step: number) {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[i + 1];
    const len = Math.hypot(x2 - x1, y2 - y1);
    const n = Math.max(1, Math.round(len / step));
    for (let k = 0; k < n; k++) {
      out.push([x1 + ((x2 - x1) * k) / n, y1 + ((y2 - y1) * k) / n]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

const Cross: React.FC<{ x: number; y: number; size: number }> = ({ x, y, size }) => (
  <g stroke="#FFF1BE" strokeOpacity="0.85" strokeWidth="0.8" strokeLinecap="round">
    <line x1={x - size * 3.2} y1={y} x2={x + size * 3.2} y2={y} />
    <line x1={x} y1={y - size * 3.2} x2={x} y2={y + size * 3.2} />
  </g>
);

interface Passport100PageProps {
  stats: ChronicleStats;
  quotes: ChronicleQuote[];
}

export const Passport100Page: React.FC<Passport100PageProps> = ({ stats, quotes }) => {
  const dust = useMemo(() => {
    const rnd = mulberry32(88);
    return Array.from({ length: 40 }, (_, i) => ({
      id: i,
      x: Math.round(rnd() * 540),
      y: Math.round(rnd() * 720),
      r: Math.round((0.5 + rnd() * 0.9) * 10) / 10,
      o: Math.round((0.2 + rnd() * 0.45) * 100) / 100,
    }));
  }, []);

  const crownDots = useMemo(
    () => [...dotsAlong(CROWN, 6.5), ...dotsAlong(CROWN_BASE, 7), ...dotsAlong(CROWN_INNER, 11)],
    []
  );

  const cells: Array<{ label: string; value: string; Icon: React.ElementType; italic?: boolean }> = [
    { label: 'БІРГЕ КҮН', value: String(stats.days), Icon: Heart },
    { label: 'ОҚЫЛҒАН ХАТ', value: String(stats.letters), Icon: MailOpen },
    { label: 'ЖАУАП БЕРІЛГЕН СҰРАҚ', value: String(stats.answers), Icon: MessageCircleHeart },
    { label: 'ОЙНАЛҒАН ОЙЫН', value: String(stats.games), Icon: Gamepad2 },
    { label: 'САҚТАЛҒАН ФОТО', value: String(stats.photos), Icon: ImageIcon },
    { label: 'ҮЗДІК СТРИК', value: `${stats.bestStreak} күн`, Icon: Flame },
    { label: 'СҮЙІКТІ ТЕМА', value: stats.themeLabel, Icon: Palette, italic: true },
    { label: 'ЕҢ ЖОҒАРЫ ҰПАЙ', value: stats.topScore === null ? '—' : formatThousands(stats.topScore), Icon: Trophy },
  ];

  return (
    <div
      className="relative overflow-hidden text-[#FBF3DC]"
      style={{ width: PASSPORT_W, height: PASSPORT_H, background: '#0C0A07' }}
    >
      {/* Жарық: radial-gradient */}
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 52% 16% at 50% 14%, rgba(240,199,94,0.17), transparent 72%), radial-gradient(ellipse 60% 12% at 50% 27%, rgba(240,199,94,0.13), transparent 72%)',
        }}
      />

      {/* Фон жұлдыздары, жақтау, бұрыштар, тәж */}
      <svg className="absolute inset-0" width={PASSPORT_W} height={PASSPORT_H} viewBox={`0 0 ${PASSPORT_W} ${PASSPORT_H}`} aria-hidden="true">
        {dust.map((d) => (
          <circle key={d.id} cx={d.x} cy={d.y} r={d.r} fill={GOLD} opacity={d.o} />
        ))}
        <rect x="15" y="15" width="510" height="690" rx="3" fill="none" stroke={FRAME} strokeWidth="1.5" />
        <rect x="22" y="22" width="496" height="676" fill="none" stroke={GOLD} strokeOpacity="0.3" strokeWidth="1" />
        {[
          { x: 30, y: 30, sx: 1, sy: 1 },
          { x: 510, y: 30, sx: -1, sy: 1 },
          { x: 30, y: 690, sx: 1, sy: -1 },
          { x: 510, y: 690, sx: -1, sy: -1 },
        ].map((c, i) => (
          <g key={i} transform={`translate(${c.x} ${c.y}) scale(${c.sx} ${c.sy})`}>
            <path d="M 0 22 L 0 0 L 22 0" fill="none" stroke={FRAME} strokeWidth="1.2" />
            <circle cx="0" cy="0" r="2.6" fill={GOLD} />
            <rect x="8" y="8" width="5" height="5" fill="none" stroke={GOLD} strokeWidth="0.9" transform="rotate(45 10.5 10.5)" />
          </g>
        ))}

        <g>
          {crownDots.map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={1.5} fill="#F5CF6A" opacity={0.92} />
          ))}
          {BRIGHT.map(([x, y, r], i) => (
            <g key={i}>
              <circle cx={x} cy={y} r={r * 2.6} fill={GOLD} opacity="0.12" />
              <circle cx={x} cy={y} r={r} fill="#FFF1BE" />
              <Cross x={x} y={y} size={r * 0.9} />
            </g>
          ))}
          {SPARKLES.map(([x, y], i) => (
            <g key={i}>
              <circle cx={x} cy={y} r="2.6" fill="#FFF1BE" />
              <Cross x={x} y={y} size={1.6} />
            </g>
          ))}
        </g>
      </svg>

      {/* «100 КҮН» */}
      <div
        data-gold-text
        className="absolute left-0 right-0 text-center font-serif font-medium"
        style={{
          top: 150,
          height: 96,
          fontSize: 104,
          lineHeight: '96px',
          letterSpacing: '0.04em',
          color: GOLD,
          backgroundImage: 'linear-gradient(180deg, #FBE7A1 0%, #F0C75E 50%, #CFA23A 100%)',
          WebkitBackgroundClip: 'text',
          backgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
        }}
      >
        {stats.days} КҮН
      </div>

      {/* «Біздің паспорт» */}
      <div className="absolute flex items-center gap-4" style={{ top: 247, left: 127, width: 286, height: 36 }}>
        <span className="h-px flex-1" style={{ background: 'linear-gradient(90deg, transparent, rgba(240,199,94,0.55))' }} />
        <span className="font-serif text-[30px] font-medium italic leading-none text-[#F6E7B8]">Жеке куәлік</span>
        <span className="h-px flex-1" style={{ background: 'linear-gradient(270deg, transparent, rgba(240,199,94,0.55))' }} />
      </div>

      {/* Статистика торы: 2 баған x 4 қатар */}
      <div
        className="absolute grid grid-cols-2"
        style={{ top: 298, left: 48, width: 444, borderTop: '1px solid rgba(217,178,78,0.7)' }}
      >
        {cells.map(({ label, value, Icon, italic }, i) => (
          <div
            key={label}
            className="flex items-center gap-[10px] pl-[3px]"
            style={{
              height: 45,
              borderBottom: i < 6 ? '1px solid rgba(217,178,78,0.35)' : '1px solid rgba(217,178,78,0.6)',
              borderRight: i % 2 === 0 ? '1px solid rgba(217,178,78,0.35)' : 'none',
              paddingLeft: i % 2 === 0 ? 3 : 18,
            }}
          >
            <span
              className="flex shrink-0 items-center justify-center rounded-full"
              style={{ width: 28, height: 28, border: '1px solid rgba(240,199,94,0.55)', background: 'rgba(240,199,94,0.08)' }}
            >
              <Icon className="text-[#F0C75E]" style={{ width: 14, height: 14 }} strokeWidth={1.6} />
            </span>
            <span className="flex min-w-0 flex-col justify-center">
              <span className="whitespace-nowrap text-[8.5px] font-semibold uppercase leading-none tracking-[0.12em] text-[#C9B07A]">
                {label}
              </span>
              <span
                className={`mt-[3px] whitespace-nowrap font-serif leading-none ${
                  italic ? 'text-[17px] font-medium italic text-[#F0C75E]' : 'text-[22px] font-bold text-[#FBF3DC]'
                }`}
              >
                {value}
              </span>
            </span>
          </div>
        ))}
      </div>

      {/* «Ең жақсы сөздер» */}
      <div className="absolute flex items-center gap-3" style={{ top: 486, left: 48, width: 444, height: 30 }}>
        <span className="h-px flex-1" style={{ background: 'linear-gradient(90deg, transparent, rgba(240,199,94,0.45))' }} />
        <span className="font-serif text-[26px] font-medium italic leading-none text-[#E8C568]">Ең жақсы сөздер</span>
        <span className="h-px flex-1" style={{ background: 'linear-gradient(270deg, transparent, rgba(240,199,94,0.45))' }} />
      </div>

      <div className="absolute flex flex-col gap-[6px]" style={{ top: 517, left: 48, width: 444 }}>
        {quotes.length === 0 && (
          <div
            className="flex items-center justify-center rounded-[18px] text-[14px] text-[#BDAE86]"
            style={{ height: 42, border: '1px solid rgba(240,199,94,0.25)' }}
          >
            Сөздер алғашқы хаттардан кейін пайда болады
          </div>
        )}
        {quotes.map((q) => (
          <div
            key={`${q.day}-${q.text}`}
            className="flex items-center justify-between gap-3 rounded-[18px] pl-[17px] pr-[10px]"
            style={{
              height: 42,
              border: '1px solid rgba(240,199,94,0.25)',
              background: 'linear-gradient(180deg, rgba(255,255,255,0.07), rgba(255,255,255,0.025))',
            }}
          >
            <span
              className="min-w-0 flex-1 text-[#F6E9C4]"
              style={{
                fontFamily: "'Caveat', cursive",
                fontWeight: 500,
                fontSize: q.text.length > 44 ? 17 : 21,
                lineHeight: q.text.length > 44 ? '17px' : '22px',
              }}
            >
              {q.text}
            </span>
            <span
              className="shrink-0 whitespace-nowrap rounded-full px-[10px] text-[9.5px] font-bold tracking-[0.12em] text-[#F0C75E]"
              style={{ border: '1px solid rgba(240,199,94,0.5)', background: 'rgba(12,10,7,0.7)', lineHeight: '22px' }}
            >
              КҮН {q.day}
            </span>
          </div>
        ))}
      </div>

      {/* Төменгі жол */}
      <div
        className="absolute left-0 right-0 flex items-center justify-center gap-3 text-[10px] font-semibold tracking-[0.22em] text-[#BDAE86]"
        style={{ top: 666, height: 18 }}
      >
        <Sparkles className="text-[#F0C75E]" style={{ width: 13, height: 13 }} strokeWidth={1.6} />
        <span className="whitespace-nowrap">БІЗДІҢ СОЗВЕЗДИЕ · {stats.days} КҮН</span>
        <Sparkles className="text-[#F0C75E]" style={{ width: 13, height: 13 }} strokeWidth={1.6} />
      </div>
    </div>
  );
};
