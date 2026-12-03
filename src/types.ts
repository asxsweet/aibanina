import type { ThemeName } from './data/themes';

export interface DailyMessage {
  id: number;
  dayNumber: number;
  title?: string;
  text?: string;
  hint?: string;
  voiceUrl?: string; // optional mp3 for the weekly voice-message days (every 7th day)
  // Question variant: when `question` is non-empty this built-in day opens
  // the "Бүгінгі сұрақ" modal instead of the letter — no admin override
  // needed. Letter fields (title/text/hint) may be left out on those days;
  // an admin override for the same day always wins over the built-in one.
  question?: string;
  questionId?: string;
  questionHint?: string;
  questionCategory?: QuestionCategory;
}

// What opens after the daily game: either the classic daily letter or an
// "about me" question. Days whose stored data predates `contentType` are
// always treated as letters (backward compatibility — nothing is lost).
export type DailyContentType = 'letter' | 'question';

export type QuestionCategory =
  | 'favorites'
  | 'memory'
  | 'relationship'
  | 'future'
  | 'fun';

// Unified daily content. Only the fields relevant to `contentType` are used.
export interface DailyContent {
  dayNumber: number;
  contentType: DailyContentType;

  // Letter fields
  title?: string;
  text?: string;
  hint?: string;
  voiceUrl?: string;

  // Question fields
  questionId?: string;
  question?: string;
  questionHint?: string;
  questionCategory?: QuestionCategory;
}

// One saved answer to a daily question (the partner's own answer).
export interface DailyQuestionAnswer {
  id: string;
  userId: string;
  userName: string;
  dayNumber: number;
  date: string; // YYYY-MM-DD
  questionId: string;
  question: string; // snapshot of the question, survives later question edits
  answer: string;
  createdAt: number;
  updatedAt: number;
}

export interface UserProgress {
  lastPlayedDate: string | null; // YYYY-MM-DD
  rewardDate: string | null; // date when the daily star was awarded
  streak: number;
  daysPlayed: number;
  unlockedDays: number[]; // Array of day indices unlocked (e.g. [1, 2, 3])
  isBonusPlay?: boolean;
  soundEnabled: boolean;
  theme?: ThemeName;
  difficulty?: 'easy' | 'medium' | 'hard';
  seenMilestones?: number[]; // streak milestones (see MILESTONE_BONUSES) whose bonus-unlock popup has already been shown

  // --- Streak & reward extras (all optional so old saved progress still loads) ---
  earnedThemes?: ThemeName[]; // themes unlocked for good (survive a streak reset)
  bestStreak?: number; // longest streak ever reached
  shields?: number; // "star shields" in stock — each one covers a missed day
  shieldDates?: string[]; // YYYY-MM-DD days a shield saved the streak
  playedDates?: string[]; // YYYY-MM-DD every day a daily star was claimed (calendar)
  stardust?: number; // soft currency earned from bonus games
  stardustDate?: string | null; // day the bonus-earning counter below belongs to
  stardustToday?: number; // stardust earned from bonus games on stardustDate (daily cap)
  revealedDays?: number[]; // day numbers whose "tomorrow" teaser was unlocked with stardust
  progressVersion?: number; // 2 = streak/theme ladder v2 (see migrateProgress)
  savedAt?: number; // ms timestamp of the last save — used to pick the fresher copy across devices
  adminEditedAt?: number; // set by admin edits/resets; a device with an older value adopts the server copy
  // Қос капсула: бір рет есептелген 100/200-күн даталары (YYYY-MM-DD), optional
  anniversary100Date?: string;
  futureLetter200Date?: string;
}

// A short two-way reply the partner can leave on a given day's star —
// a mood emoji and/or a few words back, so the daily ritual isn't
// one-directional.
export interface DailyReply {
  dayNumber: number;
  mood?: string; // a single emoji
  text?: string;
  updatedAt: number; // timestamp (ms)
}

// A letter locked until a specific future date — a "time capsule" the
// admin writes now that only becomes readable once unlockDate arrives.
export interface TimeCapsule {
  id: string;
  title: string;
  text: string;
  unlockDate: string; // YYYY-MM-DD
  createdAt: number; // timestamp (ms)
  // «Қос капсула» (100/200-күн) — optional, ескі капсулалар (kind жоқ) бұрынғыдай
  kind?: 'admin100' | 'self200';
  ownerId?: string; // пайдаланушы id/email
  unlockDay?: number; // 100 немесе 200
  createdFor?: string; // YYYY-MM-DD — санақтың бастапқы күні
}

// One entry in the shared "dreams / plans to do together" checklist.
export interface DreamItem {
  id: string;
  text: string;
  isDone: boolean;
  createdBy: string; // display name of whoever added it
  createdAt: number; // timestamp (ms)
}

// A single "where to go" option in the admin-managed list — admin can add,
// edit, and delete these from the admin panel; the partner picks one of
// them herself, alongside her own day/time choice (see DateInvite below).
export interface DatePlanOption {
  id: string;
  label: string; // emoji + text, e.g. '☕ Кофе' — admin writes this freely
}

// A "will you go out with me?" invite the admin sends from the admin
// panel. IMPORTANT: admin only ever manages the destination OPTIONS LIST
// (see DatePlanOption) and an optional personal note in advance — WHERE
// (which option), WHEN (day) and WHAT TIME are all deliberately left for
// the partner to choose herself, right after she says yes, exactly like
// the reference video's flow (ask -> she picks place/day/time -> letter).
// So plan/day/time all start out null and only get filled in by her single
// respond call at the end.
export interface DateInvite {
  id: string;
  day: string | null; // YYYY-MM-DD — null until she picks it
  time: string | null; // HH:MM — null until she picks it
  plan: string | null; // the DatePlanOption id she picked — null until then
  planLabel: string | null; // its label, copied at response time — null until then
  note: string; // admin's personal note, folded into the generated letter
  status: 'pending' | 'accepted';
  dodgeCount: number; // how many times "No" was dodged before she said yes
  createdAt: number;
  respondedAt: number | null;
}

// One stage of the "Біздің тарихымыз" scrollytelling story — admin-editable
// title/text (and an optional photo) for each of the 7 fixed stages shown
// in order. The stage `key` is a fixed slot id (not arbitrary), since the
// story's shape (7 specific beats) is fixed; only the words and photo are
// admin-editable.
export interface StoryStage {
  key: string; // fixed slot id, e.g. 'met', 'knew', 'used_to', ...
  order: number;
  title: string;
  text: string;
  photoUrl?: string;
}

// The single shared "has she already said yes" record — read by every
// visitor, written once when she answers. There's only ever one of these
// per site (not per-user), same as DateInvite.
export interface StoryStatus {
  answered: boolean;
  answeredAt: number | null;
  dodgeCount: number; // how many times "Ойланып көрейін..." was tapped
  musicUrl?: string;
}

// The site's main sections, navigated via the hamburger menu in Header.
export type AppTab = 'all' | 'game' | 'map' | 'gallery' | 'date' | 'story';

export interface StarNode {
  id: number;
  dayNumber: number;
  x: number;
  y: number;
  message: DailyMessage;
  unlocked: boolean;
  unlockedDate?: string;
}

export interface GameItem {
  id: string;
  x: number; // percentage 0-100
  y: number; // percentage 0-100
  speed: number;
  type: 'heart' | 'golden_star' | 'asteroid';
  size: number;
  rotation: number;
}

export interface Particle {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  alpha: number;
}

export interface Photo {
  id: string;
  dataUrl: string; // base64 image/video data (resized client-side before upload)
  mediaType: 'photo' | 'video';
  caption: string;
  uploadedBy: string; // display name of whoever added it
  uploadedAt: number; // timestamp (ms)
  isFavorite: boolean;
  reactions: string[]; // active emoji reactions, e.g. ['😍', '🥰']
  linkedDay: number | null; // constellation day number this photo is attached to
}
