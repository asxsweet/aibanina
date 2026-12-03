import type { UserProgress } from '../types';

// «Қос капсула» даталары. Клиент жағындағы Asia/Almaty логикасы:
// dayIndex / indexToDate / addDaysStr — server/time.ts-пен бірдей нәтиже береді
// (таза календарлық есеп, жергілікті уақыт белдеуіне тәуелсіз).

export const ALMATY_TIMEZONE = 'Asia/Almaty';
const DATES_KEY_PREFIX = 'nashe_sozvezdie_anniversary_dates_';

export function getAlmatyToday(at: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ALMATY_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function isValidDateStr(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function dayIndex(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

export function indexToDate(index: number): string {
  const dt = new Date(index * 86400000);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysStr(date: string, n: number): string {
  return indexToDate(dayIndex(date) + n);
}

// 2026-03-07 -> 07.03.2026
export function formatDateKz(date: string): string {
  if (!isValidDateStr(date)) return date;
  const [y, m, d] = date.split('-');
  return `${d}.${m}.${y}`;
}

export function daysUntil(date: string, today: string = getAlmatyToday()): number {
  return Math.max(0, dayIndex(date) - dayIndex(today));
}

export interface AnniversaryDates {
  start: string; // 1-ші күн
  day100: string; // start + 99
  day200: string; // start + 199
}

// start: playedDates ішіндегі ең ерте күн → lastPlayedDate - (daysPlayed - 1) → бүгін.
// reliable=false — бастау күні бүгінге «құлап» тұр, оны сақтамаймыз.
export function computeAnniversaryDates(
  progress: Pick<UserProgress, 'playedDates' | 'lastPlayedDate' | 'daysPlayed'>,
  today: string = getAlmatyToday()
): { dates: AnniversaryDates; reliable: boolean } {
  const played = (progress.playedDates || []).filter(isValidDateStr).sort();
  let start: string | null = null;
  if (played.length) {
    start = played[0];
  } else if (isValidDateStr(progress.lastPlayedDate) && (progress.daysPlayed || 0) > 0) {
    start = addDaysStr(progress.lastPlayedDate, -((progress.daysPlayed || 1) - 1));
  }
  const reliable = !!start;
  const base = start || today;
  return { dates: { start: base, day100: addDaysStr(base, 99), day200: addDaysStr(base, 199) }, reliable };
}

// Даталарды БІР РЕТ есептеп, localStorage-та тұрақты сақтаймыз — әйтпесе
// playedDates өскен сайын дата өзгеріп, хаттар «қашып» кетер еді.
export function getStableAnniversaryDates(
  userId: string,
  progress: Pick<UserProgress, 'playedDates' | 'lastPlayedDate' | 'daysPlayed' | 'anniversary100Date' | 'futureLetter200Date'>
): AnniversaryDates {
  // Прогресте нақты дата жазылған болса — соны сенеміз.
  if (isValidDateStr(progress.anniversary100Date) && isValidDateStr(progress.futureLetter200Date)) {
    return {
      start: addDaysStr(progress.anniversary100Date, -99),
      day100: progress.anniversary100Date,
      day200: progress.futureLetter200Date,
    };
  }
  const key = `${DATES_KEY_PREFIX}${userId}`;
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<AnniversaryDates>;
      if (isValidDateStr(saved.day100) && isValidDateStr(saved.day200)) {
        return {
          start: isValidDateStr(saved.start) ? saved.start : addDaysStr(saved.day100, -99),
          day100: saved.day100,
          day200: saved.day200,
        };
      }
    }
  } catch {
    // localStorage жоқ/бүлінген — төменде қайта есептейміз
  }
  const { dates, reliable } = computeAnniversaryDates(progress);
  if (reliable) {
    try {
      localStorage.setItem(key, JSON.stringify(dates));
    } catch {
      // сақтай алмасақ та, есептеу детерминированный
    }
  }
  return dates;
}
