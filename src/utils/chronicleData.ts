import type { DailyContent, DailyMessage, DailyQuestionAnswer, DailyReply, Photo, UserProgress } from '../types';
import type { ScoreRow } from './featureApi';
import { THEME_META } from '../data/themes';

// «100 күн жылнамасы» мен паспортына арналған таза функциялар.
// Бәрі детерминированный: кездейсоқ мән жоқ, сондықтан экран мен PNG бірдей.

export const CHRONICLE_MAX_DAYS = 100;

export interface ChronicleRecord {
  gameId: string;
  label: string;
  value: string;
}

export interface ChronicleDay {
  day: number;
  kind: 'letter' | 'question';
  title: string;
  text: string;
  hint: string;
  reply?: DailyReply;
  answer?: DailyQuestionAnswer;
  photos: Photo[];
  records: ChronicleRecord[];
}

export interface ChronicleQuote {
  day: number;
  text: string;
}

export interface ChronicleStats {
  days: number;
  letters: number;
  answers: number;
  reactions: number;
  games: number;
  photos: number;
  bestStreak: number;
  themeLabel: string;
  topScore: number | null;
}

export interface ChronicleSources {
  progress: UserProgress;
  getMessageForDay: (day: number) => DailyMessage;
  getContentForDay: (day: number) => DailyContent;
  replies: DailyReply[];
  answers: DailyQuestionAnswer[];
  photos: Photo[];
  scores: ScoreRow[];
}

export const GAME_NAMES: Record<string, string> = {
  catch: 'Жүрек аулау',
  memory: 'Жұбын тап',
  reaction: 'Дәл тап',
  'star-race': 'Жұлдызды жарыс',
  'love-tower': 'Махаббат мұнарасы',
  match3: 'Жұлдызды кристалдар',
};

function localDateString(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// 0:48 — макеттегі уақыт форматы.
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// 3 200 — мыңдықтар бос орынмен (макеттегідей).
export function formatThousands(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

export function getDayCount(progress: UserProgress): number {
  return Math.max(0, Math.min(CHRONICLE_MAX_DAYS, Math.floor(progress.daysPlayed || 0)));
}

// Рекорд қай күні қойылғанын updatedAt + playedDates арқылы табамыз
// (жаңа бэкенд жоқ: күн нөмірі = ойналған күндер тізіміндегі орны).
function buildRecordsByDay(scores: ScoreRow[], playedDates: string[], maxDay: number) {
  const sorted = Array.from(new Set(playedDates)).sort();
  const map = new Map<number, ChronicleRecord[]>();
  const rows = [...scores].sort((a, b) => a.updatedAt - b.updatedAt || a.gameId.localeCompare(b.gameId));
  for (const row of rows) {
    const idx = sorted.indexOf(localDateString(row.updatedAt));
    const day = idx + 1;
    if (idx < 0 || day > maxDay) continue;
    const value =
      row.metric === 'score'
        ? `${formatThousands(row.bestValue)} ұпай`
        : formatClock(row.bestMs);
    const list = map.get(day) || [];
    list.push({ gameId: row.gameId, label: GAME_NAMES[row.gameId] || 'Ойын', value });
    map.set(day, list);
  }
  return map;
}

export function buildChronicleDays(src: ChronicleSources, myId: string | null): ChronicleDay[] {
  const count = getDayCount(src.progress);
  const mine = myId ? src.scores.filter((s) => s.userId === myId) : src.scores;
  const recordsByDay = buildRecordsByDay(mine, src.progress.playedDates || [], count);
  const repliesByDay = new Map(src.replies.map((r) => [r.dayNumber, r]));
  const answersByDay = new Map(src.answers.map((a) => [a.dayNumber, a]));
  const photosByDay = new Map<number, Photo[]>();
  [...src.photos]
    .filter((p) => typeof p.linkedDay === 'number')
    .sort((a, b) => a.uploadedAt - b.uploadedAt)
    .forEach((p) => {
      const list = photosByDay.get(p.linkedDay as number) || [];
      list.push(p);
      photosByDay.set(p.linkedDay as number, list);
    });

  const days: ChronicleDay[] = [];
  for (let day = 1; day <= count; day++) {
    const content = src.getContentForDay(day);
    const isQuestion = content.contentType === 'question';
    const message = isQuestion ? null : src.getMessageForDay(day);
    days.push({
      day,
      kind: isQuestion ? 'question' : 'letter',
      title: isQuestion ? '' : message?.title || content.title || '',
      text: isQuestion ? content.question || '' : message?.text || content.text || '',
      hint: isQuestion ? content.questionHint || '' : message?.hint || content.hint || '',
      reply: repliesByDay.get(day),
      answer: answersByDay.get(day),
      photos: photosByDay.get(day) || [],
      records: (recordsByDay.get(day) || []).slice(0, 2),
    });
  }
  return days;
}

export function buildChronicleStats(
  days: ChronicleDay[],
  src: ChronicleSources,
  myId: string | null
): ChronicleStats {
  const mine = myId ? src.scores.filter((s) => s.userId === myId) : src.scores;
  const scoreValues = mine.filter((s) => s.metric === 'score' && s.bestValue > 0).map((s) => s.bestValue);
  const themeId = src.progress.theme || 'day';
  const inRange = (d: number) => d >= 1 && d <= days.length;
  return {
    days: days.length,
    letters: days.filter((d) => d.kind === 'letter').length,
    answers: new Set(src.answers.filter((a) => inRange(a.dayNumber)).map((a) => a.dayNumber)).size,
    reactions: src.replies.filter((r) => inRange(r.dayNumber) && !!r.mood).length,
    games: mine.reduce((sum, s) => sum + (s.plays || 0), 0),
    photos: src.photos.length,
    bestStreak: Math.max(src.progress.bestStreak || 0, src.progress.streak || 0),
    themeLabel: THEME_META[themeId]?.label || 'Жылы күн',
    topScore: scoreValues.length ? Math.max(...scoreValues) : null,
  };
}

// ---- «Ең жақсы сөздер»: хаттардан 3 үзінді, детерминированный таңдау ----

const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu;
const KEYWORDS = /сен|жүрег|жұлдыз|күлк|сүй|жаным|өмір/i;
const QUOTE_MIN = 18;
const QUOTE_MAX = 60;

function candidateChunks(text: string): string[] {
  const clean = text.replace(EMOJI_RE, '').replace(/\s+/g, ' ').trim();
  const out: string[] = [];
  clean
    .split(/(?<=[.!?…])\s+|\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .forEach((sentence) => {
      if (sentence.length <= QUOTE_MAX) {
        out.push(sentence);
        return;
      }
      // Ұзын сөйлемді үтір бойынша бөлеміз.
      sentence.split(/\s*[,;]\s*/).forEach((part) => {
        if (part.length >= QUOTE_MIN && part.length <= QUOTE_MAX) out.push(part);
      });
    });
  return out.filter((s) => s.length >= QUOTE_MIN && s.length <= QUOTE_MAX);
}

function quoteScore(s: string): number {
  const lengthFit = 1 - Math.abs(s.length - 46) / 46;
  // Кіші әріптен басталған үзінді — сөйлемнің ортасы, сондықтан жеңіл айып.
  const startsLower = s[0] !== s[0].toUpperCase() ? 0.6 : 0;
  return lengthFit + (KEYWORDS.test(s) ? 1 : 0) + (/[—-]/.test(s) ? 0.3 : 0) - startsLower;
}

export function pickBestWords(days: ChronicleDay[]): ChronicleQuote[] {
  const letters = days.filter((d) => d.kind === 'letter' && d.text);
  if (!letters.length) return [];
  // Күндерді үш тең бөлікке бөліп, әр бөліктен ең жақсы үзіндіні аламыз.
  const buckets = [0, 1, 2].map((i) =>
    letters.slice(Math.floor((letters.length * i) / 3), Math.floor((letters.length * (i + 1)) / 3))
  );
  const picked: ChronicleQuote[] = [];
  const used = new Set<string>();
  for (const bucket of buckets) {
    let best: { day: number; text: string; score: number } | null = null;
    for (const d of bucket) {
      for (const chunk of candidateChunks(d.text)) {
        if (used.has(chunk)) continue;
        const score = quoteScore(chunk);
        // тең болса — ерте күн жеңеді (тұрақты нәтиже)
        if (!best || score > best.score) best = { day: d.day, text: chunk, score };
      }
    }
    if (best) {
      used.add(best.text);
      const trimmed = best.text.replace(/[,;:\s]+$/, '');
      const text = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
      picked.push({ day: best.day, text: /[.!?…]$/.test(text) ? text : `${text}.` });
    }
  }
  return picked;
}
