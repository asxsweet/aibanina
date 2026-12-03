import express from 'express';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import cron from 'node-cron';
import { authGate, canAccessUser } from './server/auth';
import { registerFeatureRoutes } from './server/features';
import { registerDailyContentRoutes, DailyContentModel, DailyContentType } from './server/dailyContent';
import { APP_TIMEZONE, getDateStringInTimezone, isValidDateStr } from './server/time';

dotenv.config();

const app = express();
// Render sits behind a proxy; this makes req.ip the real client (rate limiting).
app.set('trust proxy', 1);

// Render injects PORT automatically at runtime. 3001 is only used for local dev.
const PORT = Number(process.env.PORT) || 3001;

// 20mb covers a resized photo or a short (10-15s) compressed video upload.
app.use(express.json({ limit: '20mb' }));

// --- CORS ---------------------------------------------------------------
// Allow the deployed frontend (Vercel) plus local dev origins to call this
// API. Set CORS_ORIGIN in the Render dashboard to your Vercel URL, e.g.
// https://nashe-sozvezdie.vercel.app — comma-separate multiple origins if
// you have a preview + production URL. Falls back to "*" (any origin) if
// CORS_ORIGIN isn't set, so the app still works out of the box, but for
// production it's best to lock this down to your real frontend URL.
const allowedOrigins = (process.env.CORS_ORIGIN || '*')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (allowedOrigins.includes('*')) {
    res.header('Access-Control-Allow-Origin', '*');
  } else if (origin && allowedOrigins.includes(origin)) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Vary', 'Origin');
  }
  res.header('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-App-Email, X-App-Role, X-App-Name');
  res.header('X-Content-Type-Options', 'nosniff');
  res.header('Referrer-Policy', 'no-referrer');
  res.header('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

// --- Auth -----------------------------------------------------------------
// Compatibility identity for the original browser-local account system.
app.use('/api', authGate);

interface IUserProgress {
  userId: string;
  name: string | null;
  daysPlayed: number;
  lastPlayedDate: string | null;
  lastPlayTimestamp: number;
  streak: number;
  unlockedDays: number[];
  soundEnabled: boolean;
  theme: string;
  difficulty: string;
  // --- streak / reward extras ---
  seenMilestones: number[];
  earnedThemes: string[];
  shields: number;
  shieldDates: string[];
  playedDates: string[];
  bestStreak: number;
  stardust: number;
  stardustDate: string | null;
  stardustToday: number;
  revealedDays: number[];
  progressVersion: number;
  savedAt: number;
  // Set ONLY by admin edits/resets. A device whose copy has an older value
  // adopts the server copy even if it has more stars (so a reset really sticks).
  adminEditedAt: number;
  updatedAt: Date;
}

// Theme ids the app knows. Anything else is stored as 'day'.
const ALLOWED_THEMES = [
  'day', 'night', 'dawn', 'mint', 'velvet', 'autumn', 'winter', 'treasure', 'aurora', 'galaxy', 'gold',
  'sakura', 'ocean', 'lavender', 'sunset', 'retro', 'neon', 'clouds', 'kazakh',
  'arabian',
];

const intIn = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.floor(v))) : fallback;

const dateList = (v: unknown, max: number): string[] =>
  Array.isArray(v) ? Array.from(new Set(v.filter(isValidDateStr))).sort().slice(-max) : [];

const intList = (v: unknown, max: number, maxVal: number): number[] =>
  Array.isArray(v)
    ? Array.from(new Set(v.filter((n) => Number.isInteger(n) && n >= 0 && n <= maxVal))).slice(-max)
    : [];

// MongoDB Schema
const UserProgressSchema = new mongoose.Schema<IUserProgress>({
  userId: { type: String, required: true, unique: true },
  // The account's chosen display name, shown in the admin panel instead of
  // the raw userId (account email). Optional: older records or guests
  // without a name fall back to userId wherever this is displayed.
  name: { type: String, default: null },
  daysPlayed: { type: Number, default: 0 },
  // Calendar day (YYYY-MM-DD) in the PLAYER's local timezone. This is the
  // source of truth for streak logic — never derive it from lastPlayTimestamp
  // via toISOString(), since that reinterprets the moment in UTC and shifts
  // the calendar day by one for any timezone ahead of or behind UTC.
  lastPlayedDate: { type: String, default: null },
  lastPlayTimestamp: { type: Number, default: 0 },
  streak: { type: Number, default: 0 },
  unlockedDays: { type: [Number], default: [] },
  soundEnabled: { type: Boolean, default: true },
  theme: { type: String, default: 'day' },
  difficulty: { type: String, default: 'medium' },
  seenMilestones: { type: [Number], default: [] },
  earnedThemes: { type: [String], default: [] },
  shields: { type: Number, default: 0 },
  shieldDates: { type: [String], default: [] },
  playedDates: { type: [String], default: [] },
  bestStreak: { type: Number, default: 0 },
  stardust: { type: Number, default: 0 },
  stardustDate: { type: String, default: null },
  stardustToday: { type: Number, default: 0 },
  revealedDays: { type: [Number], default: [] },
  progressVersion: { type: Number, default: 0 },
  savedAt: { type: Number, default: 0 },
  adminEditedAt: { type: Number, default: 0 },
  updatedAt: { type: Date, default: Date.now },
});

const UserProgressModel =
  (mongoose.models.UserProgress as mongoose.Model<IUserProgress>) ||
  mongoose.model<IUserProgress>('UserProgress', UserProgressSchema);

// MongoDB connection helper
async function connectToMongo() {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    console.log('ℹ️ MONGODB_URI не заполнена в .env. Сервер работает в автономном режиме с fallback.');
    return;
  }

  try {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(mongoUri);
      console.log('✅ Успешное подключение к базе данных MongoDB!');
    }
  } catch (err) {
    console.error('❌ Ошибка подключения к MongoDB:', err);
  }
}

// --- API Routes -----------------------------------------------------------

// Root — handy for a quick "is it alive" check when opening the Render URL directly
app.get('/', (req, res) => {
  res.json({
    service: 'nashe-sozvezdie-api',
    status: 'ok',
    mongoConnected: mongoose.connection.readyState === 1,
  });
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    mongoConnected: mongoose.connection.readyState === 1,
    timestamp: new Date().toISOString(),
  });
});

// GET /api/progress/:userId
app.get('/api/progress/:userId', async (req, res) => {
  const { userId } = req.params;
  if (!canAccessUser(req, userId)) {
    return res.status(403).json({ error: 'Бұл прогреске қолжетімділік жоқ.' });
  }

  if (mongoose.connection.readyState !== 1) {
    await connectToMongo();
  }

  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      error: 'MongoDB database not connected',
      mongoConnected: false,
    });
  }

  try {
    const doc = await UserProgressModel.findOne({ userId });
    if (!doc) {
      return res.status(404).json({ message: 'User progress not found' });
    }

    // Prefer the stored calendar-day string. Only derive from the UTC
    // timestamp as a last-resort fallback for old records saved before this
    // field existed — that derivation is timezone-lossy, so it's never used
    // once a real lastPlayedDate is on the doc.
    const lastPlayedDate = doc.lastPlayedDate
      ?? (doc.lastPlayTimestamp ? new Date(doc.lastPlayTimestamp).toISOString().split('T')[0] : null);

    // Stars earned before the calendar existed have no stored dates, but the
    // append-only day log knows when each one was really earned — rebuild
    // the calendar from it (in the app's timezone) until real dates exist.
    let playedDates: string[] = doc.playedDates ?? [];
    if (playedDates.length === 0) {
      const logs = await DayCompletionLogModel.find({ userId }).lean();
      playedDates = dateList(
        logs.map((l) => getDateStringInTimezone(APP_TIMEZONE, new Date(l.completedAt))),
        800
      );
    }

    return res.json({
      daysPlayed: doc.daysPlayed,
      name: doc.name ?? null,
      lastPlayedDate,
      lastPlayTimestamp: doc.lastPlayTimestamp,
      streak: doc.streak,
      unlockedDays: doc.unlockedDays,
      soundEnabled: doc.soundEnabled,
      theme: doc.theme,
      difficulty: doc.difficulty,
      seenMilestones: doc.seenMilestones ?? [],
      earnedThemes: doc.earnedThemes ?? [],
      shields: doc.shields ?? 0,
      shieldDates: doc.shieldDates ?? [],
      playedDates,
      bestStreak: doc.bestStreak ?? 0,
      stardust: doc.stardust ?? 0,
      stardustDate: doc.stardustDate ?? null,
      stardustToday: doc.stardustToday ?? 0,
      revealedDays: doc.revealedDays ?? [],
      progressVersion: doc.progressVersion ?? 0,
      savedAt: doc.savedAt ?? 0,
      adminEditedAt: doc.adminEditedAt ?? 0,
    });
  } catch (err) {
    console.error('Error reading progress from MongoDB:', err);
    return res.status(500).json({ error: 'Failed to fetch progress' });
  }
});

// POST /api/progress
app.post('/api/progress', async (req, res) => {
  const { userId, progress } = req.body;

  if (!userId || !progress || typeof userId !== 'string') {
    return res.status(400).json({ error: 'userId and progress are required' });
  }
  if (!canAccessUser(req, userId)) {
    return res.status(403).json({ error: 'Бұл прогреске қолжетімділік жоқ.' });
  }

  if (mongoose.connection.readyState !== 1) {
    await connectToMongo();
  }

  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      error: 'MongoDB database not connected',
      mongoConnected: false,
    });
  }

  // lastPlayedDate (YYYY-MM-DD) is the player's local calendar day and is
  // trusted as-is — it's the only value streak comparisons should ever use.
  // lastPlayTimestamp is kept only as an informational "last synced at"
  // moment; it must never be round-tripped back into a calendar day (see
  // GET /api/progress/:userId), since that conversion is timezone-lossy.
  const lastPlayedDate = progress.lastPlayedDate ?? null;
  const lastPlayTimestamp = progress.lastPlayTimestamp ?? Date.now();

  const incomingDays = intIn(progress.daysPlayed, 0, 100000, 0);

  try {
    // A stale device (cleared cache, old tab, fresh login) must never wipe
    // newer progress that is already on the server. Only an explicit
    // `reset: true` (the Settings reset button) may lower daysPlayed.
    if (progress.reset !== true) {
      const existing = await UserProgressModel.findOne({ userId }).lean();
      if (existing && incomingDays < (existing.daysPlayed ?? 0)) {
        return res.status(409).json({
          success: false,
          error: 'stale_progress',
          message: 'Серверде жаңарақ прогресс бар, сондықтан жазу өткізілмеді.',
        });
      }
    }

    const updated = await UserProgressModel.findOneAndUpdate(
      { userId },
      {
        userId,
        name: typeof progress.name === 'string' ? progress.name.slice(0, 40) : null,
        daysPlayed: incomingDays,
        lastPlayedDate: isValidDateStr(lastPlayedDate) ? lastPlayedDate : null,
        lastPlayTimestamp: intIn(lastPlayTimestamp, 0, 8.64e15, Date.now()),
        streak: intIn(progress.streak, 0, 100000, 0),
        unlockedDays: intList(progress.unlockedDays, 2000, 100000),
        soundEnabled: progress.soundEnabled !== false,
        theme: ALLOWED_THEMES.includes(progress.theme) ? progress.theme : 'day',
        difficulty: ['easy', 'medium', 'hard'].includes(progress.difficulty) ? progress.difficulty : 'medium',
        seenMilestones: intList(progress.seenMilestones, 60, 100000),
        earnedThemes: Array.isArray(progress.earnedThemes)
          ? Array.from(new Set(progress.earnedThemes.filter((t: unknown) => typeof t === 'string' && ALLOWED_THEMES.includes(t))))
          : [],
        shields: intIn(progress.shields, 0, 5, 0),
        shieldDates: dateList(progress.shieldDates, 200),
        playedDates: dateList(progress.playedDates, 800),
        bestStreak: intIn(progress.bestStreak, 0, 100000, 0),
        stardust: intIn(progress.stardust, 0, 1000000, 0),
        stardustDate: isValidDateStr(progress.stardustDate) ? progress.stardustDate : null,
        stardustToday: intIn(progress.stardustToday, 0, 100000, 0),
        revealedDays: intList(progress.revealedDays, 400, 100000),
        progressVersion: intIn(progress.progressVersion, 0, 1000, 0),
        savedAt: intIn(progress.savedAt, 0, 8.64e15, Date.now()),
        updatedAt: new Date(),
      },
      { upsert: true, new: true }
    );

    return res.json({ success: true, mongoConnected: true, data: updated });
  } catch (err) {
    console.error('Error saving progress to MongoDB:', err);
    return res.status(500).json({ error: 'Failed to save progress to MongoDB' });
  }
});

// --- Gallery (shared photo album) -----------------------------------------

interface IPhoto {
  id: string;
  dataUrl: string;
  mediaType: 'photo' | 'video';
  caption: string;
  uploadedBy: string;
  uploadedAt: number;
  isFavorite: boolean;
  reactions: string[];
  linkedDay: number | null;
}

const PhotoSchema = new mongoose.Schema<IPhoto>({
  id: { type: String, required: true, unique: true },
  dataUrl: { type: String, required: true },
  mediaType: { type: String, enum: ['photo', 'video'], default: 'photo' },
  caption: { type: String, default: '' },
  uploadedBy: { type: String, default: '' },
  uploadedAt: { type: Number, default: () => Date.now() },
  isFavorite: { type: Boolean, default: false },
  reactions: { type: [String], default: [] },
  linkedDay: { type: Number, default: null },
});

const PhotoModel =
  (mongoose.models.Photo as mongoose.Model<IPhoto>) ||
  mongoose.model<IPhoto>('Photo', PhotoSchema);

// GET /api/photos — list the whole shared gallery, newest first
app.get('/api/photos', async (req, res) => {
  if (mongoose.connection.readyState !== 1) {
    await connectToMongo();
  }
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ error: 'MongoDB database not connected', mongoConnected: false });
  }

  try {
    const photos = await PhotoModel.find({}).sort({ uploadedAt: -1 }).lean();
    return res.json({ photos });
  } catch (err) {
    console.error('Error fetching photos:', err);
    return res.status(500).json({ error: 'Failed to fetch photos' });
  }
});

// POST /api/photos — add a new photo (or short video) to the shared gallery
app.post('/api/photos', async (req, res) => {
  const { dataUrl, caption, uploadedBy, mediaType } = req.body;

  if (!dataUrl) {
    return res.status(400).json({ error: 'dataUrl is required' });
  }

  if (mongoose.connection.readyState !== 1) {
    await connectToMongo();
  }
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ error: 'MongoDB database not connected', mongoConnected: false });
  }

  try {
    const photo: IPhoto = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      dataUrl,
      mediaType: mediaType === 'video' ? 'video' : 'photo',
      caption: typeof caption === 'string' ? caption.slice(0, 300) : '',
      uploadedBy: typeof uploadedBy === 'string' ? uploadedBy.slice(0, 60) : '',
      uploadedAt: Date.now(),
      isFavorite: false,
      reactions: [],
      linkedDay: null,
    };
    await PhotoModel.create(photo);
    return res.json({ success: true, photo });
  } catch (err) {
    console.error('Error saving photo:', err);
    return res.status(500).json({ error: 'Failed to save photo' });
  }
});

// PATCH /api/photos/:id — toggle favorite, edit caption, set reactions, or link to a constellation day
app.patch('/api/photos/:id', async (req, res) => {
  const { id } = req.params;
  const { isFavorite, caption, reactions, linkedDay } = req.body;

  if (mongoose.connection.readyState !== 1) {
    await connectToMongo();
  }
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ error: 'MongoDB database not connected', mongoConnected: false });
  }

  const update: Partial<IPhoto> = {};
  if (typeof isFavorite === 'boolean') update.isFavorite = isFavorite;
  if (typeof caption === 'string') update.caption = caption.slice(0, 300);
  if (Array.isArray(reactions)) update.reactions = reactions.filter((r) => typeof r === 'string').slice(0, 12);
  if (linkedDay === null || typeof linkedDay === 'number') update.linkedDay = linkedDay;

  try {
    const updated = await PhotoModel.findOneAndUpdate({ id }, update, { new: true });
    if (!updated) {
      return res.status(404).json({ error: 'Photo not found' });
    }
    return res.json({ success: true, photo: updated });
  } catch (err) {
    console.error('Error updating photo:', err);
    return res.status(500).json({ error: 'Failed to update photo' });
  }
});

// DELETE /api/photos/:id
app.delete('/api/photos/:id', async (req, res) => {
  const { id } = req.params;

  if (!id) {
    return res.status(400).json({ error: 'Photo id is required' });
  }

  if (mongoose.connection.readyState !== 1) {
    await connectToMongo();
  }
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ error: 'MongoDB database not connected', mongoConnected: false });
  }

  try {
    const result = await PhotoModel.deleteOne({ id });
    if (!result || result.deletedCount === 0) {
      return res.status(404).json({ error: 'Photo not found' });
    }
    return res.json({ success: true, id });
  } catch (err) {
    console.error('Error deleting photo:', err);
    return res.status(500).json({ error: 'Failed to delete photo' });
  }
});

// --- Daily two-way replies --------------------------------------------------
//
// Lets the partner leave a short mood emoji and/or a few words back on any
// day's star, so the daily ritual isn't purely one-directional. Keyed by
// dayNumber only (just like message overrides) since this is a two-person app.

interface IDailyReply {
  dayNumber: number;
  mood?: string;
  text?: string;
  updatedAt: Date;
}

const DailyReplySchema = new mongoose.Schema<IDailyReply>({
  dayNumber: { type: Number, required: true, unique: true },
  mood: { type: String },
  text: { type: String },
  updatedAt: { type: Date, default: Date.now },
});

const DailyReplyModel =
  (mongoose.models.DailyReply as mongoose.Model<IDailyReply>) ||
  mongoose.model<IDailyReply>('DailyReply', DailyReplySchema);

// GET /api/replies — every day's mood/text reply at once, for the admin
// panel (the single-day GET /api/replies/:day below stays for the reply box).
app.get('/api/replies', async (req, res) => {
  if (!(await ensureMongo(res))) return;
  try {
    const docs = await DailyReplyModel.find({}).sort({ dayNumber: 1 }).lean();
    return res.json({
      replies: docs.map((d) => ({
        dayNumber: d.dayNumber,
        mood: d.mood,
        text: d.text,
        updatedAt: d.updatedAt.getTime(),
      })),
    });
  } catch (err) {
    console.error('Error fetching all replies:', err);
    return res.status(500).json({ error: 'Failed to fetch replies' });
  }
});

// GET /api/replies/:day — fetch the reply left on a specific day, if any
app.get('/api/replies/:day', async (req, res) => {
  const dayNumber = parseInt(req.params.day, 10);
  if (!dayNumber || dayNumber < 1) {
    return res.status(400).json({ error: 'Invalid day number' });
  }
  if (!(await ensureMongo(res))) return;
  try {
    const doc = await DailyReplyModel.findOne({ dayNumber }).lean();
    if (!doc) return res.status(404).json({ message: 'No reply yet' });
    return res.json({
      reply: {
        dayNumber: doc.dayNumber,
        mood: doc.mood,
        text: doc.text,
        updatedAt: doc.updatedAt.getTime(),
      },
    });
  } catch (err) {
    console.error('Error fetching reply:', err);
    return res.status(500).json({ error: 'Failed to fetch reply' });
  }
});

// PUT /api/replies/:day — create or update the reply for a specific day
app.put('/api/replies/:day', async (req, res) => {
  const dayNumber = parseInt(req.params.day, 10);
  if (!dayNumber || dayNumber < 1) {
    return res.status(400).json({ error: 'Invalid day number' });
  }
  if (!(await ensureMongo(res))) return;

  const { mood, text } = req.body;
  const update: Partial<IDailyReply> = { updatedAt: new Date() };
  if (typeof mood === 'string') update.mood = mood.slice(0, 8);
  if (typeof text === 'string') update.text = text.slice(0, 300);

  try {
    const updated = await DailyReplyModel.findOneAndUpdate(
      { dayNumber },
      { dayNumber, ...update },
      { upsert: true, new: true }
    );
    return res.json({
      success: true,
      reply: {
        dayNumber: updated.dayNumber,
        mood: updated.mood,
        text: updated.text,
        updatedAt: updated.updatedAt.getTime(),
      },
    });
  } catch (err) {
    console.error('Error saving reply:', err);
    return res.status(500).json({ error: 'Failed to save reply' });
  }
});

// --- Time capsules (letters locked until a future date) ---------------------

interface ITimeCapsule {
  id: string;
  title: string;
  text: string;
  unlockDate: string; // YYYY-MM-DD
  createdAt: number;
  // «Қос капсула» (100/200-күн) өрістері — барлығы optional, ескі жазулар бұзылмайды
  kind?: 'admin100' | 'self200';
  ownerId?: string; // self200: хат иесі; admin100: автор (әкімші)
  unlockDay?: number; // 100 немесе 200 (0 — жай капсула)
  createdFor?: string; // YYYY-MM-DD — санақтың бастапқы күні
}

const CAPSULE_KINDS = ['admin100', 'self200'] as const;

const TimeCapsuleSchema = new mongoose.Schema<ITimeCapsule>({
  id: { type: String, required: true, unique: true },
  title: { type: String, required: true },
  text: { type: String, required: true },
  unlockDate: { type: String, required: true },
  createdAt: { type: Number, default: () => Date.now() },
  kind: { type: String, enum: [...CAPSULE_KINDS] },
  ownerId: { type: String, default: '' },
  unlockDay: { type: Number, default: 0 },
  createdFor: { type: String, default: '' },
});

const TimeCapsuleModel =
  (mongoose.models.TimeCapsule as mongoose.Model<ITimeCapsule>) ||
  mongoose.model<ITimeCapsule>('TimeCapsule', TimeCapsuleSchema);

// GET /api/capsules — list every capsule (frontend hides the text of locked
// ones — the API returns everything since there's no session system here,
// consistent with the rest of the app's trust model)
app.get('/api/capsules', async (req, res) => {
  if (!(await ensureMongo(res))) return;
  try {
    const capsules = await TimeCapsuleModel.find({}).sort({ unlockDate: 1 }).lean();
    // Locked letters must stay secret: the partner's browser only gets the
    // unlock date, never the title/text, until that day has come.
    const today = getDateStringInTimezone();
    // Әкімші де 200-күнге жазылған жеке хатты (self200) сол күнге дейін көрмейді.
    if (req.auth?.role === 'admin') {
      const adminSafe = capsules.map((c) =>
        c.kind === 'self200' && c.unlockDate > today ? { ...c, title: '', text: '' } : c
      );
      return res.json({ capsules: adminSafe });
    }
    const safe = capsules.map((c) => (c.unlockDate > today ? { ...c, title: '', text: '' } : c));
    return res.json({ capsules: safe });
  } catch (err) {
    console.error('Error fetching capsules:', err);
    return res.status(500).json({ error: 'Failed to fetch capsules' });
  }
});

// POST /api/capsules — create a new locked letter
app.post('/api/capsules', async (req, res) => {
  const { title, text, unlockDate, kind, ownerId, unlockDay, createdFor } = req.body;
  if (typeof title !== 'string' || !title.trim() || typeof text !== 'string' || !text.trim() ||
      typeof unlockDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(unlockDate)) {
    return res.status(400).json({ error: 'title, text and a valid unlockDate (YYYY-MM-DD) are required' });
  }
  // kind — тек екі рұқсат етілген мән (немесе мүлде жоқ: жай капсула)
  const hasKind = kind !== undefined && kind !== null && kind !== '';
  if (hasKind && !(CAPSULE_KINDS as readonly string[]).includes(kind)) {
    return res.status(400).json({ error: "kind must be 'admin100' or 'self200'" });
  }
  // 100-күн хатын тек әкімші салады
  if (kind === 'admin100' && req.auth?.role !== 'admin') {
    return res.status(403).json({ error: 'Only the admin can create the 100-day letter' });
  }
  if (!(await ensureMongo(res))) return;

  try {
    const owner =
      typeof ownerId === 'string' && ownerId.trim()
        ? ownerId.trim().slice(0, 120)
        : hasKind
          ? req.auth?.email || ''
          : '';
    // Әр иесіне бір self200 және бір ғана admin100 — қайта сақтаудан қорғаныс
    if (kind === 'self200' && (await TimeCapsuleModel.exists({ kind: 'self200', ownerId: owner }))) {
      return res.status(409).json({ error: 'A 200-day letter already exists' });
    }
    if (kind === 'admin100' && (await TimeCapsuleModel.exists({ kind: 'admin100' }))) {
      return res.status(409).json({ error: 'A 100-day letter already exists' });
    }
    const id = 'capsule_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const created = await TimeCapsuleModel.create({
      id,
      title: title.trim().slice(0, 80),
      text: text.trim().slice(0, 1000),
      unlockDate,
      ...(hasKind ? { kind } : {}),
      ownerId: owner,
      unlockDay: unlockDay === 100 || unlockDay === 200 ? unlockDay : kind === 'admin100' ? 100 : kind === 'self200' ? 200 : 0,
      createdFor: isValidDateStr(createdFor) ? createdFor : '',
    });
    return res.json({ success: true, capsule: created });
  } catch (err) {
    console.error('Error creating capsule:', err);
    return res.status(500).json({ error: 'Failed to create capsule' });
  }
});

// DELETE /api/capsules/:id
app.delete('/api/capsules/:id', async (req, res) => {
  const { id } = req.params;
  if (!(await ensureMongo(res))) return;
  try {
    const result = await TimeCapsuleModel.deleteOne({ id });
    if (!result || result.deletedCount === 0) {
      return res.status(404).json({ error: 'Capsule not found' });
    }
    return res.json({ success: true, id });
  } catch (err) {
    console.error('Error deleting capsule:', err);
    return res.status(500).json({ error: 'Failed to delete capsule' });
  }
});

// --- Shared dreams / plans checklist -----------------------------------------

interface IDreamItem {
  id: string;
  text: string;
  isDone: boolean;
  createdBy: string;
  createdAt: number;
}

const DreamItemSchema = new mongoose.Schema<IDreamItem>({
  id: { type: String, required: true, unique: true },
  text: { type: String, required: true },
  isDone: { type: Boolean, default: false },
  createdBy: { type: String, default: '' },
  createdAt: { type: Number, default: () => Date.now() },
});

const DreamItemModel =
  (mongoose.models.DreamItem as mongoose.Model<IDreamItem>) ||
  mongoose.model<IDreamItem>('DreamItem', DreamItemSchema);

// GET /api/dreams — the whole shared checklist, oldest first
app.get('/api/dreams', async (req, res) => {
  if (!(await ensureMongo(res))) return;
  try {
    const dreams = await DreamItemModel.find({}).sort({ createdAt: 1 }).lean();
    return res.json({ dreams });
  } catch (err) {
    console.error('Error fetching dreams:', err);
    return res.status(500).json({ error: 'Failed to fetch dreams' });
  }
});

// POST /api/dreams — add a new shared dream/plan
app.post('/api/dreams', async (req, res) => {
  const { text, createdBy } = req.body;
  if (typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'text is required' });
  }
  if (!(await ensureMongo(res))) return;

  try {
    const id = 'dream_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const created = await DreamItemModel.create({
      id,
      text: text.trim().slice(0, 150),
      createdBy: typeof createdBy === 'string' ? createdBy.slice(0, 60) : '',
    });
    return res.json({ success: true, dream: created });
  } catch (err) {
    console.error('Error creating dream:', err);
    return res.status(500).json({ error: 'Failed to create dream' });
  }
});

// PUT /api/dreams/:id — toggle done / edit text
app.put('/api/dreams/:id', async (req, res) => {
  const { id } = req.params;
  const { isDone, text } = req.body;
  if (!(await ensureMongo(res))) return;

  const update: Partial<IDreamItem> = {};
  if (typeof isDone === 'boolean') update.isDone = isDone;
  if (typeof text === 'string' && text.trim()) update.text = text.trim().slice(0, 150);

  try {
    const updated = await DreamItemModel.findOneAndUpdate({ id }, update, { new: true });
    if (!updated) return res.status(404).json({ error: 'Dream not found' });
    return res.json({ success: true, dream: updated });
  } catch (err) {
    console.error('Error updating dream:', err);
    return res.status(500).json({ error: 'Failed to update dream' });
  }
});

// DELETE /api/dreams/:id
app.delete('/api/dreams/:id', async (req, res) => {
  const { id } = req.params;
  if (!(await ensureMongo(res))) return;
  try {
    const result = await DreamItemModel.deleteOne({ id });
    if (!result || result.deletedCount === 0) {
      return res.status(404).json({ error: 'Dream not found' });
    }
    return res.json({ success: true, id });
  } catch (err) {
    console.error('Error deleting dream:', err);
    return res.status(500).json({ error: 'Failed to delete dream' });
  }
});

// --- Date plan options ("where to go" list, fully admin-managed) -----------
//
// The admin adds/edits/deletes these from the admin panel; the partner
// picks one herself (alongside her own day/time choice) when she responds
// to an invite. Ordered by `order` so the admin's arrangement is stable.

interface IDatePlanOption {
  id: string;
  label: string;
  order: number;
  createdAt: number;
}

const DatePlanOptionSchema = new mongoose.Schema<IDatePlanOption>({
  id: { type: String, required: true, unique: true },
  label: { type: String, required: true },
  order: { type: Number, default: 0 },
  createdAt: { type: Number, default: () => Date.now() },
});

const DatePlanOptionModel =
  (mongoose.models.DatePlanOption as mongoose.Model<IDatePlanOption>) ||
  mongoose.model<IDatePlanOption>('DatePlanOption', DatePlanOptionSchema);

// A nice default list so the picker isn't empty the very first time either
// of them opens the app — only ever inserted once, the first time the list
// is fetched and the collection turns out to be empty. The admin is free to
// edit or delete every single one afterwards; this never re-seeds once any
// option (default or custom) exists.
const DEFAULT_DATE_PLAN_OPTIONS = [
  '☕ Кофе', '🎬 Кино', '🍝 Кешкі ас', '🌳 Саябақта серуен', '🍹 Дринк', '🎁 Сюрприз',
];

// GET /api/date-plan-options — the full admin-managed "where to go" list,
// used both by the admin panel (to manage) and the partner's picker.
app.get('/api/date-plan-options', async (req, res) => {
  if (!(await ensureMongo(res))) return;
  try {
    let options = await DatePlanOptionModel.find({}).sort({ order: 1, createdAt: 1 }).lean();
    if (options.length === 0) {
      const seeded = await DatePlanOptionModel.insertMany(
        DEFAULT_DATE_PLAN_OPTIONS.map((label, i) => ({
          id: 'plan_' + Date.now().toString(36) + i,
          label,
          order: i,
        }))
      );
      options = seeded.map((doc) => doc.toObject());
    }
    return res.json({ options });
  } catch (err) {
    console.error('Error fetching date plan options:', err);
    return res.status(500).json({ error: 'Failed to fetch date plan options' });
  }
});

// POST /api/date-plan-options — admin adds a new destination option.
app.post('/api/date-plan-options', async (req, res) => {
  const { label } = req.body;
  if (typeof label !== 'string' || !label.trim()) {
    return res.status(400).json({ error: 'label is required' });
  }
  if (!(await ensureMongo(res))) return;
  try {
    const count = await DatePlanOptionModel.countDocuments({});
    const id = 'plan_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const created = await DatePlanOptionModel.create({ id, label: label.trim().slice(0, 60), order: count });
    return res.json({ success: true, option: created });
  } catch (err) {
    console.error('Error creating date plan option:', err);
    return res.status(500).json({ error: 'Failed to create date plan option' });
  }
});

// PUT /api/date-plan-options/:id — admin edits an option's label.
app.put('/api/date-plan-options/:id', async (req, res) => {
  const { id } = req.params;
  const { label } = req.body;
  if (typeof label !== 'string' || !label.trim()) {
    return res.status(400).json({ error: 'label is required' });
  }
  if (!(await ensureMongo(res))) return;
  try {
    const updated = await DatePlanOptionModel.findOneAndUpdate(
      { id },
      { label: label.trim().slice(0, 60) },
      { new: true }
    ).lean();
    if (!updated) return res.status(404).json({ error: 'Option not found' });
    return res.json({ success: true, option: updated });
  } catch (err) {
    console.error('Error updating date plan option:', err);
    return res.status(500).json({ error: 'Failed to update date plan option' });
  }
});

// DELETE /api/date-plan-options/:id — admin removes a destination option.
app.delete('/api/date-plan-options/:id', async (req, res) => {
  const { id } = req.params;
  if (!(await ensureMongo(res))) return;
  try {
    const result = await DatePlanOptionModel.deleteOne({ id });
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Option not found' });
    return res.json({ success: true, id });
  } catch (err) {
    console.error('Error deleting date plan option:', err);
    return res.status(500).json({ error: 'Failed to delete date plan option' });
  }
});

// --- Date invite ("will you go out with me?" flow) -------------------------
//
// IMPORTANT: the admin only ever manages the destination OPTIONS LIST above
// and an optional personal note when granting access from the admin panel.
// WHICH option, WHICH day and WHAT time are all deliberately left null at
// creation — the partner picks all three herself, right after she says yes,
// exactly like the reference video's flow (ask -> she picks place/day/time
// -> letter). Only the most recently created invite is ever considered
// "active" — sending a new one supersedes the last one without needing an
// explicit cancel/delete step.

interface IDateInvite {
  id: string;
  day: string | null;
  time: string | null;
  plan: string | null;
  planLabel: string | null;
  note: string;
  status: 'pending' | 'accepted';
  dodgeCount: number;
  createdAt: number;
  respondedAt: number | null;
}

const DateInviteSchema = new mongoose.Schema<IDateInvite>({
  id: { type: String, required: true, unique: true },
  day: { type: String, default: null },
  time: { type: String, default: null },
  plan: { type: String, default: null },
  planLabel: { type: String, default: null },
  note: { type: String, default: '' },
  status: { type: String, enum: ['pending', 'accepted'], default: 'pending' },
  dodgeCount: { type: Number, default: 0 },
  createdAt: { type: Number, default: () => Date.now() },
  respondedAt: { type: Number, default: null },
});

const DateInviteModel =
  (mongoose.models.DateInvite as mongoose.Model<IDateInvite>) ||
  mongoose.model<IDateInvite>('DateInvite', DateInviteSchema);

// GET /api/date-invite/active — the single most recent invite (any status),
// or null if the admin has never sent one. Older invites are just history;
// nothing ever explicitly deletes them, a newer one simply supersedes.
app.get('/api/date-invite/active', async (req, res) => {
  if (!(await ensureMongo(res))) return;
  try {
    const invite = await DateInviteModel.findOne({}).sort({ createdAt: -1 }).lean();
    return res.json({ invite: invite || null });
  } catch (err) {
    console.error('Error fetching active date invite:', err);
    return res.status(500).json({ error: 'Failed to fetch date invite' });
  }
});

// POST /api/date-invite — admin grants access with just an optional note;
// deliberately no plan/day/time yet — she chooses all three herself in her
// own respond step, from the admin-managed options list above. Doesn't
// require an admin check server-side (consistent with the rest of this
// app's trust model — there's no session system, the admin-only button is
// a frontend-only gate), but only the admin's UI ever calls this.
app.post('/api/date-invite', async (req, res) => {
  const { note } = req.body;
  if (!(await ensureMongo(res))) return;

  try {
    const id = 'invite_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const created = await DateInviteModel.create({
      id,
      day: null,
      time: null,
      plan: null,
      planLabel: null,
      note: typeof note === 'string' ? note.trim().slice(0, 400) : '',
      status: 'pending',
      dodgeCount: 0,
      respondedAt: null,
    });
    return res.json({ success: true, invite: created });
  } catch (err) {
    console.error('Error creating date invite:', err);
    return res.status(500).json({ error: 'Failed to create date invite' });
  }
});

// POST /api/date-invite/:id/respond — the partner says yes AND submits the
// place/day/time she picked in the same call (she only calls this once
// she's finished the whole "ask -> pick place/day/time" flow, mirroring the
// video where the letter only appears after both steps). Only ever moves
// 'pending' -> 'accepted'; there's no decline endpoint by design — the "No"
// button only dodges, it never actually submits (see plan doc).
app.post('/api/date-invite/:id/respond', async (req, res) => {
  const { id } = req.params;
  const { day, time, plan, planLabel, dodgeCount } = req.body;
  if (
    typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    typeof time !== 'string' || !/^\d{2}:\d{2}$/.test(time) ||
    typeof plan !== 'string' || !plan.trim() ||
    typeof planLabel !== 'string' || !planLabel.trim()
  ) {
    return res.status(400).json({ error: 'day, time, plan and planLabel are required' });
  }
  if (!(await ensureMongo(res))) return;

  try {
    const updated = await DateInviteModel.findOneAndUpdate(
      { id, status: 'pending' },
      {
        day,
        time,
        plan: plan.trim(),
        planLabel: planLabel.trim(),
        status: 'accepted',
        respondedAt: Date.now(),
        dodgeCount: typeof dodgeCount === 'number' && dodgeCount >= 0 ? Math.floor(dodgeCount) : 0,
      },
      { new: true }
    );
    if (!updated) return res.status(404).json({ error: 'Pending invite not found' });
    return res.json({ success: true, invite: updated });
  } catch (err) {
    console.error('Error responding to date invite:', err);
    return res.status(500).json({ error: 'Failed to respond to date invite' });
  }
});

// PUT /api/date-invite/active — admin edits the still-pending invite's note
// (e.g. changed her mind about what to say) without having to retract and
// resend a brand-new one.
app.put('/api/date-invite/active', async (req, res) => {
  const { note } = req.body;
  if (typeof note !== 'string') {
    return res.status(400).json({ error: 'note is required' });
  }
  if (!(await ensureMongo(res))) return;

  try {
    const latest = await DateInviteModel.findOne({}).sort({ createdAt: -1 });
    if (!latest || latest.status !== 'pending') {
      return res.status(404).json({ error: 'No pending invite to edit' });
    }
    latest.note = note.trim().slice(0, 400);
    await latest.save();
    return res.json({ success: true, invite: latest });
  } catch (err) {
    console.error('Error editing date invite:', err);
    return res.status(500).json({ error: 'Failed to edit date invite' });
  }
});

// DELETE /api/date-invite/active — the admin retracts the current invite
// (right button in the dashboard's "Свидание" tab): the section goes back
// to its locked state as if nothing had been sent yet.
app.delete('/api/date-invite/active', async (req, res) => {
  if (!(await ensureMongo(res))) return;
  try {
    const latest = await DateInviteModel.findOne({}).sort({ createdAt: -1 });
    if (!latest) return res.json({ success: true, deleted: false });
    await DateInviteModel.deleteOne({ _id: latest._id });
    return res.json({ success: true, deleted: true });
  } catch (err) {
    console.error('Error deleting date invite:', err);
    return res.status(500).json({ error: 'Failed to delete date invite' });
  }
});

// --- "Біздің тарихымыз" story (scrollytelling + the big question) ---------
//
// A fixed sequence of 9 content slots (intro atmosphere, 7 numbered story
// beats, and the post-yes finale) — admin edits the title/text/photo of
// each from the admin panel, but never adds/removes slots (the shape of
// the story is fixed, only its words are). Opened manually from the
// hamburger menu ("Біздің тарихымыз"), not gated behind login.

interface IStoryStage {
  key: string;
  order: number;
  title: string;
  text: string;
  photoUrl: string | null;
}

const StoryStageSchema = new mongoose.Schema<IStoryStage>({
  key: { type: String, required: true, unique: true },
  order: { type: Number, required: true },
  title: { type: String, default: '' },
  text: { type: String, default: '' },
  photoUrl: { type: String, default: null },
});

const StoryStageModel =
  (mongoose.models.StoryStage as mongoose.Model<IStoryStage>) ||
  mongoose.model<IStoryStage>('StoryStage', StoryStageSchema);

// Default Kazakh content, seeded once the first time the stage list is
// fetched and turns out empty — matches the original commissioned script.
// The admin can edit (never add/remove) every single one afterwards.
const DEFAULT_STORY_STAGES: { key: string; title: string; text: string }[] = [
  {
    key: 'intro',
    title: 'Кейде бір адамның өміріңе қалай кіріп кеткенін байқамай қаласың...',
    text: 'Ал кейін ол адамның сен үшін қаншалықты маңызды болып кеткенін түсінесің.',
  },
  {
    key: 'met',
    title: 'Сені кездестірдім',
    text: 'Кейде адамның өміріне бір адам кіріп келеді де, бастапқыда оның қаншалықты маңызды болатынын түсінбей қаласың...',
  },
  {
    key: 'knew',
    title: 'Сені тани бастадым',
    text: 'Сені тани бастаған сайын, сенімен сөйлесудің маған ерекше ұнайтынын түсіндім.',
  },
  {
    key: 'used_to',
    title: 'Саған үйреніп кеттім',
    text: 'Бір кезде сенің хабарламаңды күтетін болыппын. Күнімнің кішкентай болса да бір бөлігі сенсіз өтпейтіндей болды.',
  },
  {
    key: 'waited',
    title: 'Сені күте бастадым',
    text: 'Кейде телефонға қарап, сенен хабарлама келгенін күтетінімді өзім де байқамай қалдым.',
  },
  {
    key: 'thought',
    title: 'Сені ойлай бастадым',
    text: 'Өзім байқамай сені жиі ойлайтын болып кеттім. Бір нәрсе көрсем — саған айтқым келеді. Бір жерге барсам — сенімен бірге болғаныңды қалар едім.',
  },
  {
    key: 'realized',
    title: 'Сені ұнататынымды түсіндім',
    text: 'Бірақ бір күні...\n\nМен бір нәрсені түсіндім.\n\nМен сені ұнатамын. ❤️\n\nБұл сезімді өзімде ұстап жүре бергім келмеді.',
  },
  {
    key: 'question',
    title: 'Енді бір ғана сұрағым бар...',
    text: 'Осының бәрін не үшін айтып жатқанымды білесің бе?..\n\nӨйткені саған бір ғана сұрағым бар.',
  },
  {
    key: 'final',
    title: 'Біздің тарихымыз енді басталды. ❤️',
    text: 'Бұл мен үшін өте ерекше сәт. ❤️\n\nРақмет, мені бақытты еткені үшін.\n\nКеше — жай ғана естелік.\nБүгін — біздің алғашқы қадамымыз.\nАл ертең — өзіміз жазатын тарих. ❤️',
  },
];

// GET /api/story/stages — all 9 slots, sorted, seeding the defaults above
// only the first time the collection is found empty.
app.get('/api/story/stages', async (req, res) => {
  if (!(await ensureMongo(res))) return;
  try {
    let stages = await StoryStageModel.find({}).sort({ order: 1 }).lean();
    if (stages.length === 0) {
      const seeded = await StoryStageModel.insertMany(
        DEFAULT_STORY_STAGES.map((s, i) => ({ ...s, order: i, photoUrl: null }))
      );
      stages = seeded.map((doc) => doc.toObject());
    }
    return res.json({ stages });
  } catch (err) {
    console.error('Error fetching story stages:', err);
    return res.status(500).json({ error: 'Failed to fetch story stages' });
  }
});

// PUT /api/story/stages/:key — admin edits one slot's title/text/photo.
// Never creates a new slot (404 if the key isn't one of the fixed 9) —
// the story's shape is fixed, only its words and photo are editable.
app.put('/api/story/stages/:key', async (req, res) => {
  const { key } = req.params;
  const { title, text, photoUrl } = req.body;

  const update: Record<string, unknown> = {};
  if (typeof title === 'string') update.title = title.slice(0, 200);
  if (typeof text === 'string') update.text = text.slice(0, 2000);
  if (photoUrl === null || typeof photoUrl === 'string') update.photoUrl = photoUrl;
  if (Object.keys(update).length === 0) {
    return res.status(400).json({ error: 'No valid fields to update' });
  }
  if (!(await ensureMongo(res))) return;

  try {
    const updated = await StoryStageModel.findOneAndUpdate({ key }, update, { new: true }).lean();
    if (!updated) return res.status(404).json({ error: 'Stage not found' });
    return res.json({ success: true, stage: updated });
  } catch (err) {
    console.error('Error updating story stage:', err);
    return res.status(500).json({ error: 'Failed to update story stage' });
  }
});

// The shared "has she already said yes" record — a singleton, same
// approach as DateInvite but there's only ever one of these total.
interface IStoryStatus {
  singletonId: string;
  answered: boolean;
  answeredAt: number | null;
  dodgeCount: number;
  musicUrl: string | null;
}

const StoryStatusSchema = new mongoose.Schema<IStoryStatus>({
  singletonId: { type: String, required: true, unique: true, default: 'story_status' },
  answered: { type: Boolean, default: false },
  answeredAt: { type: Number, default: null },
  dodgeCount: { type: Number, default: 0 },
  musicUrl: { type: String, default: null },
});

const StoryStatusModel =
  (mongoose.models.StoryStatus as mongoose.Model<IStoryStatus>) ||
  mongoose.model<IStoryStatus>('StoryStatus', StoryStatusSchema);

async function getOrCreateStoryStatus() {
  let status = await StoryStatusModel.findOne({ singletonId: 'story_status' });
  if (!status) {
    status = await StoryStatusModel.create({ singletonId: 'story_status' });
  }
  return status;
}

// GET /api/story/status
app.get('/api/story/status', async (req, res) => {
  if (!(await ensureMongo(res))) return;
  try {
    const status = await getOrCreateStoryStatus();
    return res.json({ status });
  } catch (err) {
    console.error('Error fetching story status:', err);
    return res.status(500).json({ error: 'Failed to fetch story status' });
  }
});

// POST /api/story/answer — she said yes. One-way (no "un-answer" from her
// side); only the admin can reset it back (see PUT below), e.g. to replay
// the moment together on an anniversary.
app.post('/api/story/answer', async (req, res) => {
  const { dodgeCount } = req.body;
  if (!(await ensureMongo(res))) return;
  try {
    const status = await getOrCreateStoryStatus();
    status.answered = true;
    status.answeredAt = Date.now();
    status.dodgeCount = typeof dodgeCount === 'number' && dodgeCount >= 0 ? Math.floor(dodgeCount) : 0;
    await status.save();
    return res.json({ success: true, status });
  } catch (err) {
    console.error('Error answering story:', err);
    return res.status(500).json({ error: 'Failed to save answer' });
  }
});

// PUT /api/story/status — admin-only actions: reset `answered` back to
// false (to replay the question), and/or set the background music.
app.put('/api/story/status', async (req, res) => {
  const { answered, musicUrl } = req.body;
  if (!(await ensureMongo(res))) return;
  try {
    const status = await getOrCreateStoryStatus();
    if (typeof answered === 'boolean') {
      status.answered = answered;
      if (!answered) {
        status.answeredAt = null;
        status.dodgeCount = 0;
      }
    }
    if (musicUrl === null || typeof musicUrl === 'string') status.musicUrl = musicUrl;
    await status.save();
    return res.json({ success: true, status });
  } catch (err) {
    console.error('Error updating story status:', err);
    return res.status(500).json({ error: 'Failed to update story status' });
  }
});

// --- Day completion log (when each star was actually earned) ---------------
//
// UserProgress only ever stores the current snapshot, so there's no way to
// see when day 3 specifically was unlocked once day 10 has been reached.
// This append-only log fixes that: one row per (userId, dayNumber), written
// once and never overwritten, so the admin can see the real history.

interface IDayCompletionLog {
  userId: string;
  dayNumber: number;
  completedAt: number;
}

const DayCompletionLogSchema = new mongoose.Schema<IDayCompletionLog>({
  userId: { type: String, required: true },
  dayNumber: { type: Number, required: true },
  completedAt: { type: Number, required: true },
});
DayCompletionLogSchema.index({ userId: 1, dayNumber: 1 }, { unique: true });

const DayCompletionLogModel =
  (mongoose.models.DayCompletionLog as mongoose.Model<IDayCompletionLog>) ||
  mongoose.model<IDayCompletionLog>('DayCompletionLog', DayCompletionLogSchema);

// POST /api/day-log — called once, right when a new day's star is earned.
// Upserts with $setOnInsert so a retry (e.g. a flaky connection) can never
// overwrite the true original timestamp.
app.post('/api/day-log', async (req, res) => {
  const { userId, dayNumber } = req.body;
  if (typeof userId !== 'string' || !userId.trim() || typeof dayNumber !== 'number' || dayNumber < 1) {
    return res.status(400).json({ error: 'userId and dayNumber are required' });
  }
  if (!canAccessUser(req, userId)) {
    return res.status(403).json({ error: 'Бұл деректерге қолжетімділік жоқ.' });
  }
  if (!(await ensureMongo(res))) return;

  try {
    const doc = await DayCompletionLogModel.findOneAndUpdate(
      { userId, dayNumber },
      { $setOnInsert: { completedAt: Date.now() } },
      { upsert: true, new: true }
    );
    return res.json({ success: true, log: doc });
  } catch (err) {
    console.error('Error logging day completion:', err);
    return res.status(500).json({ error: 'Failed to log day completion' });
  }
});

// GET /api/admin/day-logs — every (userId, dayNumber, completedAt) row, for
// the admin panel's partner-progress view.
app.get('/api/admin/day-logs', async (req, res) => {
  if (!(await ensureMongo(res))) return;
  try {
    const logs = await DayCompletionLogModel.find({}).sort({ dayNumber: 1 }).lean();
    return res.json({ logs });
  } catch (err) {
    console.error('Error fetching day logs:', err);
    return res.status(500).json({ error: 'Failed to fetch day logs' });
  }
});

// GET /api/admin/users-progress — every registered player's current
// snapshot (day, streak, theme, last played), so the admin can see who's
// playing and how far along they are without guessing a userId.
app.get('/api/admin/users-progress', async (req, res) => {
  if (!(await ensureMongo(res))) return;
  try {
    const docs = await UserProgressModel.find({}).lean();
    const users = docs.map((doc) => ({
      userId: doc.userId,
      name: doc.name ?? null,
      daysPlayed: doc.daysPlayed,
      streak: doc.streak,
      unlockedDays: doc.unlockedDays,
      lastPlayedDate: doc.lastPlayedDate
        ?? (doc.lastPlayTimestamp ? new Date(doc.lastPlayTimestamp).toISOString().split('T')[0] : null),
      lastPlayTimestamp: doc.lastPlayTimestamp,
      theme: doc.theme,
      bestStreak: doc.bestStreak ?? 0,
      shields: doc.shields ?? 0,
      stardust: doc.stardust ?? 0,
    }));
    return res.json({ users });
  } catch (err) {
    console.error('Error fetching users progress:', err);
    return res.status(500).json({ error: 'Failed to fetch users progress' });
  }
});

// PUT /api/admin/users-progress/:userId — the dashboard's editable
// "Серіктес" tab: lets the admin directly correct streak/daysPlayed/
// lastPlayedDate/unlockedDays for any account (e.g. after manually
// verifying a bug, or catching them up if something desynced).
app.put('/api/admin/users-progress/:userId', async (req, res) => {
  const { userId } = req.params;
  const { daysPlayed, streak, lastPlayedDate, unlockedDays, shields, stardust, bestStreak } = req.body;
  if (!(await ensureMongo(res))) return;

  const update: Record<string, unknown> = {};
  if (typeof daysPlayed === 'number' && daysPlayed >= 0) update.daysPlayed = Math.floor(daysPlayed);
  if (typeof streak === 'number' && streak >= 0) update.streak = Math.floor(streak);
  if (lastPlayedDate === null || (typeof lastPlayedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(lastPlayedDate))) {
    update.lastPlayedDate = lastPlayedDate;
  }
  if (Array.isArray(unlockedDays) && unlockedDays.every((d) => typeof d === 'number')) {
    update.unlockedDays = unlockedDays;
  }
  if (typeof shields === 'number' && shields >= 0) update.shields = Math.min(5, Math.floor(shields));
  if (typeof stardust === 'number' && stardust >= 0) update.stardust = Math.min(1000000, Math.floor(stardust));
  if (typeof bestStreak === 'number' && bestStreak >= 0) update.bestStreak = Math.floor(bestStreak);
  if (Object.keys(update).length === 0) {
    return res.status(400).json({ error: 'No valid fields to update' });
  }
  // Marks this as an admin change so her device adopts it on the next sync.
  update.adminEditedAt = Date.now();
  update.savedAt = update.adminEditedAt;

  try {
    const updated = await UserProgressModel.findOneAndUpdate({ userId }, update, { new: true }).lean();
    if (!updated) return res.status(404).json({ error: 'User not found' });
    return res.json({ success: true, user: updated });
  } catch (err) {
    console.error('Error updating user progress:', err);
    return res.status(500).json({ error: 'Failed to update user progress' });
  }
});

// POST /api/admin/users-progress/:userId/reset — full wipe of an account's
// game progress (streak, days played, unlocked days, last-played date) back
// to a brand-new state. Theme stays as-is — resetting progress shouldn't
// take away a theme she already unlocked/chose.
app.post('/api/admin/users-progress/:userId/reset', async (req, res) => {
  const { userId } = req.params;
  if (!(await ensureMongo(res))) return;
  try {
    const updated = await UserProgressModel.findOneAndUpdate(
      { userId },
      {
        daysPlayed: 0,
        streak: 0,
        lastPlayedDate: null,
        lastPlayTimestamp: 0,
        unlockedDays: [],
        bestStreak: 0,
        shields: 0,
        shieldDates: [],
        playedDates: [],
        stardust: 0,
        stardustDate: null,
        stardustToday: 0,
        revealedDays: [],
        adminEditedAt: Date.now(),
        savedAt: Date.now(),
      },
      { new: true }
    ).lean();
    if (!updated) return res.status(404).json({ error: 'User not found' });
    return res.json({ success: true, user: updated });
  } catch (err) {
    console.error('Error resetting user progress:', err);
    return res.status(500).json({ error: 'Failed to reset user progress' });
  }
});

// --- Admin: content & schedule overrides ----------------------------------
//
// The 30 daily messages and the game rotation live as static defaults in the
// frontend (src/data/constants.ts, src/components/GameHub.tsx). These
// override collections let the admin change what actually shows on a given
// day without touching code — an override document exists only for days
// the admin has customized; everything else keeps using the built-in
// default. This mirrors how the rest of the API works and needs no schema
// migration if the admin never touches a given day.
//
// The original local account role is forwarded with API requests so
// the admin interface and partner-specific data continue to work.
// these handlers, so they never see an unauthenticated request.

// The daily message/content override model now lives in
// ./server/dailyContent.ts together with the whole "letter or question"
// daily-content system. TypeScript aliases for the legacy handlers below.
const MessageOverrideModel = DailyContentModel;
type IMessageOverride = {
  dayNumber: number;
  contentType?: DailyContentType;
  title?: string;
  text?: string;
  hint?: string;
  voiceUrl?: string;
  questionId?: string;
  question?: string;
  questionHint?: string;
  questionCategory?: string;
};

interface IGameSchedule {
  dayNumber: number;
  gameId: string;
}

const GameScheduleSchema = new mongoose.Schema<IGameSchedule>({
  dayNumber: { type: Number, required: true, unique: true },
  gameId: { type: String, required: true },
});

const GameScheduleModel =
  (mongoose.models.GameSchedule as mongoose.Model<IGameSchedule>) ||
  mongoose.model<IGameSchedule>('GameSchedule', GameScheduleSchema);

async function ensureMongo(res: express.Response): Promise<boolean> {
  if (mongoose.connection.readyState !== 1) {
    await connectToMongo();
  }
  if (mongoose.connection.readyState !== 1) {
    res.status(503).json({ error: 'MongoDB database not connected', mongoConnected: false });
    return false;
  }
  return true;
}

// GET /api/admin/messages — all custom day overrides
app.get('/api/admin/messages', async (req, res) => {
  if (!(await ensureMongo(res))) return;
  try {
    const all = await MessageOverrideModel.find({}).sort({ dayNumber: 1 }).lean();
    if (req.auth?.role === 'admin') return res.json({ overrides: all });

    // The partner's app needs the text of every star she has opened plus the
    // upcoming one(s) — but never the surprises written for later days.
    // (+2 leaves room for a claim that hasn't reached the server yet.)
    const progressDoc = await UserProgressModel.findOne({ userId: req.auth?.email }).lean();
    const maxDay = (progressDoc?.daysPlayed ?? 0) + 2;
    return res.json({ overrides: all.filter((o) => o.dayNumber <= maxDay) });
  } catch (err) {
    console.error('Error fetching message overrides:', err);
    return res.status(500).json({ error: 'Failed to fetch message overrides' });
  }
});

// PUT /api/admin/messages/:day — create or update a day's custom content.
// `contentType` switches the day between the classic letter and an
// "about me" question; letter-only fields and question-only fields are
// kept out of each other's way (the client renders only the relevant set).
app.put('/api/admin/messages/:day', async (req, res) => {
  const dayNumber = parseInt(req.params.day, 10);
  if (!dayNumber || dayNumber < 1) {
    return res.status(400).json({ error: 'Invalid day number' });
  }
  if (!(await ensureMongo(res))) return;

  const { title, text, hint, voiceUrl, contentType } = req.body;
  const update: Partial<IMessageOverride> & Record<string, unknown> = {};
  if (contentType === 'question' || contentType === 'letter') update.contentType = contentType;
  if (typeof title === 'string') update.title = title.slice(0, 120);
  if (typeof text === 'string') update.text = text.slice(0, 1000);
  if (typeof hint === 'string') update.hint = hint.slice(0, 200);
  if (typeof voiceUrl === 'string') update.voiceUrl = voiceUrl.slice(0, 300);

  if (update.contentType === 'question') {
    const question = req.body?.question;
    if (typeof question !== 'string' || !question.trim()) {
      return res.status(400).json({ error: 'Сұрақ мәтіні бос болмауы керек.' });
    }
    const category = typeof req.body?.questionCategory === 'string' ? req.body.questionCategory : '';
    if (category && !['favorites', 'memory', 'relationship', 'future', 'fun'].includes(category)) {
      return res.status(400).json({ error: 'Сұрақ категориясы дұрыс емес.' });
    }
    update.question = question.slice(0, 1000);
    update.questionId =
      (typeof req.body?.questionId === 'string' && req.body.questionId.trim().slice(0, 80)) ||
      `day-${dayNumber}-question`;
    update.questionHint = typeof req.body?.questionHint === 'string' ? req.body.questionHint.slice(0, 300) : '';
    if (category) update.questionCategory = category;
  }

  try {
    const updated = await MessageOverrideModel.findOneAndUpdate(
      { dayNumber },
      { dayNumber, ...update },
      { upsert: true, new: true }
    );
    return res.json({ success: true, override: updated });
  } catch (err) {
    console.error('Error saving message override:', err);
    return res.status(500).json({ error: 'Failed to save message override' });
  }
});

// DELETE /api/admin/messages/:day — revert a day back to its built-in default
app.delete('/api/admin/messages/:day', async (req, res) => {
  const dayNumber = parseInt(req.params.day, 10);
  if (!(await ensureMongo(res))) return;
  try {
    await MessageOverrideModel.deleteOne({ dayNumber });
    return res.json({ success: true });
  } catch (err) {
    console.error('Error deleting message override:', err);
    return res.status(500).json({ error: 'Failed to delete message override' });
  }
});

// GET /api/admin/game-schedule — all custom day → game assignments
app.get('/api/admin/game-schedule', async (req, res) => {
  if (!(await ensureMongo(res))) return;
  try {
    const schedule = await GameScheduleModel.find({}).sort({ dayNumber: 1 }).lean();
    return res.json({ schedule });
  } catch (err) {
    console.error('Error fetching game schedule:', err);
    return res.status(500).json({ error: 'Failed to fetch game schedule' });
  }
});

// PUT /api/admin/game-schedule/:day — pin a specific game to a specific day
app.put('/api/admin/game-schedule/:day', async (req, res) => {
  const dayNumber = parseInt(req.params.day, 10);
  const { gameId } = req.body;
  const validGames = ['catch', 'memory', 'reaction', 'star-race', 'love-tower', 'match3'];
  if (!dayNumber || dayNumber < 1 || !validGames.includes(gameId)) {
    return res.status(400).json({ error: 'Invalid day number or gameId' });
  }
  if (!(await ensureMongo(res))) return;

  try {
    const updated = await GameScheduleModel.findOneAndUpdate(
      { dayNumber },
      { dayNumber, gameId },
      { upsert: true, new: true }
    );
    return res.json({ success: true, schedule: updated });
  } catch (err) {
    console.error('Error saving game schedule:', err);
    return res.status(500).json({ error: 'Failed to save game schedule' });
  }
});

// DELETE /api/admin/game-schedule/:day — revert back to the automatic rotation
app.delete('/api/admin/game-schedule/:day', async (req, res) => {
  const dayNumber = parseInt(req.params.day, 10);
  if (!(await ensureMongo(res))) return;
  try {
    await GameScheduleModel.deleteOne({ dayNumber });
    return res.json({ success: true });
  } catch (err) {
    console.error('Error deleting game schedule entry:', err);
    return res.status(500).json({ error: 'Failed to delete game schedule entry' });
  }
});

// GET /api/admin/stats — gallery + content overview for the admin dashboard
app.get('/api/admin/stats', async (req, res) => {
  if (!(await ensureMongo(res))) return;
  try {
    const photos = await PhotoModel.find({}).lean();
    const byUploader: Record<string, number> = {};
    let favorites = 0;
    let videos = 0;
    let reactionsTotal = 0;
    let linkedToStars = 0;
    for (const p of photos) {
      const name = p.uploadedBy || 'Белгісіз';
      byUploader[name] = (byUploader[name] || 0) + 1;
      if (p.isFavorite) favorites += 1;
      if (p.mediaType === 'video') videos += 1;
      reactionsTotal += (p.reactions || []).length;
      if (p.linkedDay) linkedToStars += 1;
    }

    const messageOverridesCount = await MessageOverrideModel.countDocuments({});
    const gameScheduleCount = await GameScheduleModel.countDocuments({});
    const questionDaysCount = await MessageOverrideModel.countDocuments({ contentType: 'question' });

    return res.json({
      totalPhotos: photos.length,
      totalVideos: videos,
      totalFavorites: favorites,
      totalReactions: reactionsTotal,
      totalLinkedToStars: linkedToStars,
      photosByUploader: byUploader,
      customizedDays: messageOverridesCount,
      scheduledDays: gameScheduleCount,
      questionDays: questionDaysCount,
    });
  } catch (err) {
    console.error('Error computing admin stats:', err);
    return res.status(500).json({ error: 'Failed to compute stats' });
  }
});

// --- Telegram reminders ----------------------------------------------------
//
// The daily star resets at local midnight, but nobody's staring at the app
// waiting for that — so instead the server itself pings Telegram: once right
// when the new star becomes available, and again in the evening ONLY if
// that day's star still hasn't been claimed. Both are entirely optional —
// if the bot isn't configured, this quietly does nothing.
//
// Setup (one-time):
//   1. Message @BotFather on Telegram -> /newbot -> copy the token it gives you.
//   2. Have the person who should get reminders send /start to your new bot.
//   3. Open https://api.telegram.org/bot<TOKEN>/getUpdates in a browser —
//      the reply contains her numeric "chat":{"id": ...} — that's TELEGRAM_CHAT_ID.
//   4. Put all four values below into your .env (see .env.example).
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || '';
// Which player's progress the evening check-up watches — her account email
// (the same value used as UserProgress.userId).
const TELEGRAM_WATCH_USER_EMAIL = process.env.TELEGRAM_WATCH_USER_EMAIL || '';

// Optional second chat: HIS Telegram, so he gets a ping when she claims her
// star, sends a wish, etc. (Start the bot from his account and use that chat id.)
const TELEGRAM_ADMIN_CHAT_ID = process.env.TELEGRAM_ADMIN_CHAT_ID || '';

async function sendTelegramMessage(text: string, chatId: string = TELEGRAM_CHAT_ID): Promise<void> {
  if (!TELEGRAM_BOT_TOKEN || !chatId) return;
  try {
    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
    if (!res.ok) {
      console.error('Telegram API қатесі:', res.status, await res.text());
    }
  } catch (err) {
    console.error('Telegram хабарлама жіберу сәтсіз аяқталды:', err);
  }
}


function setupTelegramReminders(): void {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
    console.log('ℹ️ TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID орнатылмаған — Telegram еске салғыштар өшірулі.');
    return;
  }

  // 00:05 — the new day's star just became available.
  cron.schedule(
    '5 0 * * *',
    () => {
      sendTelegramMessage('⭐ Жаңа жұлдызың дайын болды! Кел, оны алуға асық.');
    },
    { timezone: APP_TIMEZONE }
  );

  // 20:00 — a gentle nudge, but only if today's star is still unclaimed.
  cron.schedule(
    '0 20 * * *',
    async () => {
      if (!TELEGRAM_WATCH_USER_EMAIL) return;
      if (mongoose.connection.readyState !== 1) return;
      try {
        const progress = await UserProgressModel.findOne({ userId: TELEGRAM_WATCH_USER_EMAIL }).lean();
        const today = getDateStringInTimezone(APP_TIMEZONE);
        if (!progress || progress.lastPlayedDate !== today) {
          sendTelegramMessage('💫 Бүгін әлі жұлдызыңды алған жоқсың — ұмытып кетпе!');
        }
      } catch (err) {
        console.error('Telegram еске салғышты тексеру қатесі:', err);
      }
    },
    { timezone: APP_TIMEZONE }
  );

  console.log(`✅ Telegram еске салғыштар қосылды (${APP_TIMEZONE} уақыты бойынша).`);
}

async function notifyAdmin(text: string): Promise<void> {
  await sendTelegramMessage(text, TELEGRAM_ADMIN_CHAT_ID);
}

registerFeatureRoutes(app, { connect: connectToMongo, notifyAdmin });

// Daily content (letter / question per day) + question answers.
registerDailyContentRoutes(app, {
  connect: connectToMongo,
  notifyAdmin,
  partnerMaxDay: async (email) => {
    try {
      const doc = await UserProgressModel.findOne({ userId: email }).lean();
      return (doc?.daysPlayed ?? 0) + 2;
    } catch {
      return 0;
    }
  },
});

async function start() {
  await connectToMongo();
  setupTelegramReminders();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 API-сервер (backend) запущен на http://localhost:${PORT}`);
  });
}

start();
