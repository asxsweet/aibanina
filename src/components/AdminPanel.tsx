import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X, ShieldCheck, BarChart3, BookOpen, Gamepad2, Loader2, Save, RotateCcw,
  Image as ImageIcon, Heart, Video as VideoIcon, Link2, Check, Users, Flame,
  CalendarCheck, AlertCircle, User, Clock, Volume2, RefreshCw, XCircle, CheckCircle2, HelpCircle,
  Send, Eye, LogOut, Sparkles, Mail, BookHeart, Music, Upload, Gift, MessageCircleHeart, Swords, Crown,
} from 'lucide-react';
import { DAILY_MESSAGES } from '../data/constants';
import { AdminExtras } from './AdminExtras';
import { fetchUsersProgress, fetchDayLogs, UserProgressSnapshot, DayLogEntry } from '../utils/trackingUtils';
import { fetchAllReplies } from '../utils/extrasUtils';
import {
  fetchActiveDateInvite, sendDateInvite, editDateInviteNote, cancelDateInvite,
  fetchDatePlanOptions, addDatePlanOption, editDatePlanOption, deleteDatePlanOption,
} from '../utils/dateInviteUtils';
import {
  fetchStoryStages, updateStoryStage, fetchStoryStatus, updateStoryStatus, readAudioFile,
} from '../utils/storyUtils';
import { resizeImage } from '../utils/photoUtils';
import { DailyReply, DateInvite, DatePlanOption, StoryStage, StoryStatus, UserProgress } from '../types';
import { getCurrentUser } from '../utils/authUtils';
import { getDefaultProgress } from '../utils/constellationUtils';
import { getAlmatyToday } from '../utils/anniversaryDates';
import {
  fetchDuelSetting, saveDuelSetting, clearDuelSetting, DuelPairSetting,
} from '../utils/featureApi';
import { checkAudioUrl, AudioCheckResult } from '../utils/audioUtils';
import { Gallery } from './Gallery';
import { DreamsModal } from './DreamsModal';
import { TimeCapsuleModal } from './TimeCapsuleModal';
import {
  fetchMessageOverrides, saveMessageOverride, deleteMessageOverride,
  fetchGameSchedule, saveGameScheduleDay, deleteGameScheduleDay,
  fetchAdminStats, applyMessageOverride,
  updateUserProgress, resetUserProgress,
  MessageOverride, AdminStats,
} from '../utils/adminUtils';
import {
  adminFetchAnswers, adminDeleteAnswer,
  AdminAnswerRow,
} from '../utils/dailyQuestionApi';
import { QUESTION_CATEGORY_LABELS, buildDailyContent } from '../utils/dailyContent';

const SEEN_ANSWERS_KEY = 'nashe_sozvezdie_seen_answers_v1';

interface AdminPanelProps {
  isOpen: boolean;
  onClose?: () => void;
  /** 'modal' (default): the old centered overlay dialog, closed via the X
   *  button — kept for potential reuse elsewhere. 'page': fills the whole
   *  screen as the admin's home view (see App.tsx) — no backdrop, no close
   *  button; instead a "Партнер көзімен қарау" button hands off to
   *  onPreview so the admin can see (and test) the real partner UI. */
  mode?: 'modal' | 'page';
  onPreview?: () => void;
  /** Opens the special day-100 daily letter (envelope animation) exactly as
   *  the partner sees it, without touching progress or the "seen" flag. */
  onPreviewDay100?: () => void;
  /** Replays the one-off 100-day celebration screen in partner view. */
  onPreviewAnniversary?: () => void;
  onLogout?: () => void;
}

const GAME_OPTIONS: { id: string; label: string }[] = [
  { id: 'catch', label: 'Жүрек аулау' },
  { id: 'memory', label: 'Тап жұп' },
  { id: 'reaction', label: 'Дәл тап' },
  { id: 'star-race', label: 'Жұлдызды жарыс' },
  { id: 'love-tower', label: 'Махаббат мұнарасы' },
  { id: 'match3', label: 'Жұлдызды кристалдар' },
];

const KK_MONTHS = [
  'қаңтар', 'ақпан', 'наурыз', 'сәуір', 'мамыр', 'маусым',
  'шілде', 'тамыз', 'қыркүйек', 'қазан', 'қараша', 'желтоқсан',
];

function formatDateTimeKk(timestamp: number): string {
  const d = new Date(timestamp);
  const hh = d.getHours().toString().padStart(2, '0');
  const mm = d.getMinutes().toString().padStart(2, '0');
  return `${d.getDate()} ${KK_MONTHS[d.getMonth()]}, ${hh}:${mm}`;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  isOpen, onClose, mode = 'modal', onPreview, onPreviewDay100, onPreviewAnniversary, onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<'stats' | 'content' | 'schedule' | 'partner' | 'audio' | 'invite' | 'checkup' | 'gallery' | 'extras' | 'story' | 'bonus' | 'qanswers' | 'day100'>('stats');

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState('');

  const [overrides, setOverrides] = useState<Record<number, MessageOverride>>({});
  const [contentLoading, setContentLoading] = useState(false);
  const [selectedDay, setSelectedDay] = useState(1);
  // Day pickers scroll in blocks of 30 (the built-in letter rotation), so
  // any day past 62 can still be assigned a content type.
  const [contentBlock, setContentBlock] = useState(0);
  const [formTitle, setFormTitle] = useState('');
  const [formText, setFormText] = useState('');
  const [formHint, setFormHint] = useState('');
  const [formVoiceUrl, setFormVoiceUrl] = useState('');
  const [contentSaving, setContentSaving] = useState(false);
  const [contentError, setContentError] = useState('');
  const [contentSaved, setContentSaved] = useState(false);
  // --- contentType: 'letter' | 'question' + question-only fields ---
  const [formContentType, setFormContentType] = useState<'letter' | 'question'>('letter');
  const [formQuestion, setFormQuestion] = useState('');
  const [formQuestionHint, setFormQuestionHint] = useState('');
  const [formQuestionCategory, setFormQuestionCategory] = useState<string>('relationship');
  const [typeSwitchTarget, setTypeSwitchTarget] = useState<'letter' | 'question' | null>(null);

  // --- Question answers ("Сұрақ жауаптары" tab) ---
  const [qaAnswers, setQaAnswers] = useState<AdminAnswerRow[]>([]);
  const [qaTotal, setQaTotal] = useState(0);
  const [qaPage, setQaPage] = useState(1);
  const [qaLoading, setQaLoading] = useState(false);
  const [qaError, setQaError] = useState('');
  const [qaDayInput, setQaDayInput] = useState('');
  const [qaUserInput, setQaUserInput] = useState('');
  const [qaDayFilter, setQaDayFilter] = useState('');
  const [qaUserFilter, setQaUserFilter] = useState('');
  const [qaExpandedId, setQaExpandedId] = useState<string | null>(null);
  const [qaDeletingId, setQaDeletingId] = useState<string | null>(null);
  const [qaBusyId, setQaBusyId] = useState<string | null>(null);
  const [seenAnswerIds, setSeenAnswerIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(SEEN_ANSWERS_KEY);
      return new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      return new Set<string>();
    }
  });

  const [schedule, setSchedule] = useState<Record<number, string>>({});
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleError, setScheduleError] = useState('');
  const [scheduleBusyDay, setScheduleBusyDay] = useState<number | null>(null);

  // --- Partner progress tracking ---
  const [usersProgress, setUsersProgress] = useState<UserProgressSnapshot[]>([]);
  const [dayLogs, setDayLogs] = useState<DayLogEntry[]>([]);
  const [allReplies, setAllReplies] = useState<DailyReply[]>([]);
// The selected partner's saved "Бүгінгі сұрақ" answers (question days).
const [partnerQuestionAnswers, setPartnerQuestionAnswers] = useState<AdminAnswerRow[]>([]);
  const [partnerLoading, setPartnerLoading] = useState(false);
  const [partnerError, setPartnerError] = useState('');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [dayOrder, setDayOrder] = useState<'latest' | 'oldest'>('latest');
  const [expandedDay, setExpandedDay] = useState<number | null>(null);

  // --- Audio (voice message) health check ---
  const [audioResults, setAudioResults] = useState<Record<number, AudioCheckResult>>({});
  const [audioChecking, setAudioChecking] = useState(false);
  const [audioCheckedAt, setAudioCheckedAt] = useState<number | null>(null);

  // Date invite ("will you go out with me?") — the currently active invite
  // (any status). The admin only ever manages the destination OPTIONS LIST
  // (below) and an optional note; WHICH option, WHICH day, WHAT time are
  // all her own choice, made after she says yes.
  const [activeInvite, setActiveInvite] = useState<DateInvite | null>(null);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteError, setInviteError] = useState('');
  const [inviteNote, setInviteNote] = useState('');
  const [inviteSending, setInviteSending] = useState(false);
  const [inviteSent, setInviteSent] = useState(false);
  const [inviteCancelling, setInviteCancelling] = useState(false);

  // "Where to go" options list — fully admin-managed (add/edit/delete);
  // she picks one of these herself when responding to an invite.
  const [planOptions, setPlanOptions] = useState<DatePlanOption[]>([]);
  const [planOptionsLoading, setPlanOptionsLoading] = useState(false);
  const [planOptionsError, setPlanOptionsError] = useState('');
  const [newPlanLabel, setNewPlanLabel] = useState('');
  const [addingPlan, setAddingPlan] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [editingPlanLabel, setEditingPlanLabel] = useState('');
  const [savingPlanEdit, setSavingPlanEdit] = useState(false);
  const [deletingPlanId, setDeletingPlanId] = useState<string | null>(null);

  // --- Жарыс жұбы (competition pair) ---------------------------------------
  // The admin picks the two accounts that race against each other in the
  // Жарыс section; the pair overrides the old "best other player" rival.
  const [duelPair, setDuelPair] = useState<DuelPairSetting>({ a: '', b: '' });
  const [duelSaving, setDuelSaving] = useState(false);
  const [duelNote, setDuelNote] = useState<string | null>(null);
  const [duelNoteError, setDuelNoteError] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    fetchDuelSetting().then((d) => {
      if (cancelled) return;
      setDuelPair({ a: d?.a || '', b: d?.b || '' });
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const handleDuelSave = async (clear = false) => {
    setDuelSaving(true);
    setDuelNote(null);
    const res = clear ? await clearDuelSetting() : await saveDuelSetting(duelPair.a, duelPair.b);
    if (res.ok) {
      setDuelNote(clear ? 'Жарыс жұбы жойылды — тағы да "ең жақсы қарсылас" режимі.' : 'Жарыс жұбы сақталды ✓');
      setDuelNoteError(false);
      if (clear) setDuelPair({ a: '', b: '' });
    } else {
      setDuelNote(res.error || 'Сақтау мүмкін болмады.');
      setDuelNoteError(true);
    }
    setDuelSaving(false);
  };

  // --- Editable "Серіктес" progress (streak / daysPlayed fix-up + reset) --
  const [editStreak, setEditStreak] = useState('');
  const [editDaysPlayed, setEditDaysPlayed] = useState('');
  const [progressSaving, setProgressSaving] = useState(false);
  const [progressSaved, setProgressSaved] = useState(false);
  const [progressError, setProgressError] = useState('');
  const [resetConfirming, setResetConfirming] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [expandedCheckupDay, setExpandedCheckupDay] = useState<number | null>(null);
  const [checkupOnlyIssues, setCheckupOnlyIssues] = useState(false);
  const [extrasSubTab, setExtrasSubTab] = useState<'dreams' | 'capsules'>('dreams');

  // "Біздің тарихымыз" story: the 9 fixed content slots + the shared
  // answered/music status singleton.
  const [storyStages, setStoryStages] = useState<StoryStage[]>([]);
  const [storyStatus, setStoryStatus] = useState<StoryStatus | null>(null);
  const [storyLoading, setStoryLoading] = useState(false);
  const [storyError, setStoryError] = useState('');
  const [expandedStoryKey, setExpandedStoryKey] = useState<string | null>(null);
  const [storyDraftTitle, setStoryDraftTitle] = useState('');
  const [storyDraftText, setStoryDraftText] = useState('');
  const [savingStoryKey, setSavingStoryKey] = useState<string | null>(null);
  const [uploadingPhotoKey, setUploadingPhotoKey] = useState<string | null>(null);
  const [uploadingMusic, setUploadingMusic] = useState(false);
  const [resettingStory, setResettingStory] = useState(false);
  const [resetStoryConfirming, setResetStoryConfirming] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    loadStats();
    loadContent();
    loadSchedule();
    loadPartnerData();
    loadInvite();
    loadPlanOptions();
    loadStory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const loadInvite = async () => {
    setInviteLoading(true);
    setInviteError('');
    try {
      const invite = await fetchActiveDateInvite();
      setActiveInvite(invite);
      if (invite && invite.status === 'pending') {
        setInviteNote(invite.note);
      }
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Қате шықты.');
    } finally {
      setInviteLoading(false);
    }
  };

  const loadPlanOptions = async () => {
    setPlanOptionsLoading(true);
    setPlanOptionsError('');
    try {
      setPlanOptions(await fetchDatePlanOptions());
    } catch (err) {
      setPlanOptionsError(err instanceof Error ? err.message : 'Қате шықты.');
    } finally {
      setPlanOptionsLoading(false);
    }
  };

  const handleAddPlanOption = async () => {
    if (!newPlanLabel.trim() || addingPlan) return;
    setAddingPlan(true);
    setPlanOptionsError('');
    try {
      const created = await addDatePlanOption(newPlanLabel.trim());
      setPlanOptions((prev) => [...prev, created]);
      setNewPlanLabel('');
    } catch (err) {
      setPlanOptionsError(err instanceof Error ? err.message : 'Қосу мүмкін болмады.');
    } finally {
      setAddingPlan(false);
    }
  };

  const handleStartEditPlanOption = (opt: DatePlanOption) => {
    setEditingPlanId(opt.id);
    setEditingPlanLabel(opt.label);
  };

  const handleSaveEditPlanOption = async () => {
    if (!editingPlanId || !editingPlanLabel.trim() || savingPlanEdit) return;
    setSavingPlanEdit(true);
    setPlanOptionsError('');
    try {
      const updated = await editDatePlanOption(editingPlanId, editingPlanLabel.trim());
      setPlanOptions((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setEditingPlanId(null);
      setEditingPlanLabel('');
    } catch (err) {
      setPlanOptionsError(err instanceof Error ? err.message : 'Сақтау мүмкін болмады.');
    } finally {
      setSavingPlanEdit(false);
    }
  };

  const handleDeletePlanOption = async (id: string) => {
    setDeletingPlanId(id);
    setPlanOptionsError('');
    try {
      await deleteDatePlanOption(id);
      setPlanOptions((prev) => prev.filter((p) => p.id !== id));
    } catch (err) {
      setPlanOptionsError(err instanceof Error ? err.message : 'Өшіру мүмкін болмады.');
    } finally {
      setDeletingPlanId(null);
    }
  };

  const loadStory = async () => {
    setStoryLoading(true);
    setStoryError('');
    try {
      const [stages, status] = await Promise.all([fetchStoryStages(), fetchStoryStatus()]);
      setStoryStages(stages);
      setStoryStatus(status);
    } catch (err) {
      setStoryError(err instanceof Error ? err.message : 'Қате шықты.');
    } finally {
      setStoryLoading(false);
    }
  };

  const handleStartEditStory = (stage: StoryStage) => {
    setExpandedStoryKey(stage.key);
    setStoryDraftTitle(stage.title);
    setStoryDraftText(stage.text);
  };

  const handleSaveStoryStage = async (key: string) => {
    setSavingStoryKey(key);
    setStoryError('');
    try {
      const updated = await updateStoryStage(key, { title: storyDraftTitle, text: storyDraftText });
      setStoryStages((prev) => prev.map((s) => (s.key === key ? updated : s)));
    } catch (err) {
      setStoryError(err instanceof Error ? err.message : 'Сақтау мүмкін болмады.');
    } finally {
      setSavingStoryKey(null);
    }
  };

  const handleStoryPhotoChange = async (key: string, file: File | null) => {
    if (!file) return;
    setUploadingPhotoKey(key);
    setStoryError('');
    try {
      const dataUrl = await resizeImage(file);
      const updated = await updateStoryStage(key, { photoUrl: dataUrl });
      setStoryStages((prev) => prev.map((s) => (s.key === key ? updated : s)));
    } catch (err) {
      setStoryError(err instanceof Error ? err.message : 'Фото жүктеу мүмкін болмады.');
    } finally {
      setUploadingPhotoKey(null);
    }
  };

  const handleRemoveStoryPhoto = async (key: string) => {
    setUploadingPhotoKey(key);
    setStoryError('');
    try {
      const updated = await updateStoryStage(key, { photoUrl: null });
      setStoryStages((prev) => prev.map((s) => (s.key === key ? updated : s)));
    } catch (err) {
      setStoryError(err instanceof Error ? err.message : 'Өшіру мүмкін болмады.');
    } finally {
      setUploadingPhotoKey(null);
    }
  };

  const handleMusicChange = async (file: File | null) => {
    if (!file) return;
    setUploadingMusic(true);
    setStoryError('');
    try {
      const dataUrl = await readAudioFile(file);
      const updated = await updateStoryStatus({ musicUrl: dataUrl });
      setStoryStatus(updated);
    } catch (err) {
      setStoryError(err instanceof Error ? err.message : 'Музыка жүктеу мүмкін болмады.');
    } finally {
      setUploadingMusic(false);
    }
  };

  const handleRemoveMusic = async () => {
    setUploadingMusic(true);
    setStoryError('');
    try {
      const updated = await updateStoryStatus({ musicUrl: null });
      setStoryStatus(updated);
    } catch (err) {
      setStoryError(err instanceof Error ? err.message : 'Өшіру мүмкін болмады.');
    } finally {
      setUploadingMusic(false);
    }
  };

  // Resets `answered` back to false so the question can be experienced
  // (and replayed) again — e.g. together, on an anniversary.
  const handleResetStoryAnswer = async () => {
    setResettingStory(true);
    setStoryError('');
    try {
      const updated = await updateStoryStatus({ answered: false });
      setStoryStatus(updated);
      setResetStoryConfirming(false);
    } catch (err) {
      setStoryError(err instanceof Error ? err.message : 'Нөлдеу мүмкін болмады.');
    } finally {
      setResettingStory(false);
    }
  };

  const handleSendInvite = async () => {
    setInviteSending(true);
    setInviteError('');
    setInviteSent(false);
    try {
      const created = await sendDateInvite(inviteNote);
      setActiveInvite(created);
      setInviteSent(true);
      setTimeout(() => setInviteSent(false), 3000);
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Жіберу мүмкін болмады.');
    } finally {
      setInviteSending(false);
    }
  };

  // Edits the still-pending invite's note in place — she hasn't seen or
  // responded to it in a way that would make this confusing, since the
  // parts she controls (place/day/time) aren't affected.
  const handleEditInvite = async () => {
    if (!activeInvite || activeInvite.status !== 'pending') return;
    setInviteSending(true);
    setInviteError('');
    setInviteSent(false);
    try {
      const updated = await editDateInviteNote(inviteNote);
      setActiveInvite(updated);
      setInviteSent(true);
      setTimeout(() => setInviteSent(false), 3000);
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Сақтау мүмкін болмады.');
    } finally {
      setInviteSending(false);
    }
  };

  const handleStartNewInvite = () => {
    setActiveInvite(null);
    setInviteNote('');
    setInviteError('');
  };

  const loadPartnerData = async () => {
    setPartnerLoading(true);
    setPartnerError('');
    try {
      const [users, logs, replies] = await Promise.all([
        fetchUsersProgress(),
        fetchDayLogs(),
        fetchAllReplies(),
      ]);
      setUsersProgress(users);
      setDayLogs(logs);
      setAllReplies(replies);
    } catch (err) {
      setPartnerError(err instanceof Error ? err.message : 'Қате шықты.');
    } finally {
      setPartnerLoading(false);
    }
  };

  const loadStats = async () => {
    setStatsLoading(true);
    setStatsError('');
    try {
      setStats(await fetchAdminStats());
    } catch (err) {
      setStatsError(err instanceof Error ? err.message : 'Қате шықты.');
    } finally {
      setStatsLoading(false);
    }
  };

  const loadContent = async () => {
    setContentLoading(true);
    try {
      const list = await fetchMessageOverrides();
      const map: Record<number, MessageOverride> = {};
      list.forEach((o) => { map[o.dayNumber] = o; });
      setOverrides(map);
    } catch (err) {
      // non-fatal — editor still works, just starts from defaults
    } finally {
      setContentLoading(false);
    }
  };

  const loadSchedule = async () => {
    setScheduleLoading(true);
    try {
      const list = await fetchGameSchedule();
      const map: Record<number, string> = {};
      list.forEach((s) => { map[s.dayNumber] = s.gameId; });
      setSchedule(map);
    } catch (err) {
      // non-fatal
    } finally {
      setScheduleLoading(false);
    }
  };

  useEffect(() => {
    const base = DAILY_MESSAGES[(selectedDay - 1) % DAILY_MESSAGES.length];
    const override = overrides[selectedDay];
    const effective = applyMessageOverride(base, override);
    setFormTitle(effective.title || '');
    setFormText(effective.text || '');
    setFormHint(effective.hint || '');
    setFormVoiceUrl(effective.voiceUrl || '');
    // A built-in question day (a `question` entry in constants.ts) shows up
    // as a question too, so the admin sees what she will actually get.
    if (override?.contentType === 'question') {
      setFormContentType('question');
      setFormQuestion(override.question || '');
      setFormQuestionHint(override.questionHint || '');
      setFormQuestionCategory(override.questionCategory || 'relationship');
    } else if (!override && typeof base.question === 'string' && base.question.trim()) {
      setFormContentType('question');
      setFormQuestion(base.question);
      setFormQuestionHint(base.questionHint || '');
      setFormQuestionCategory(base.questionCategory || 'relationship');
    } else {
      setFormContentType('letter');
      setFormQuestion(override?.question || '');
      setFormQuestionHint(override?.questionHint || '');
      setFormQuestionCategory(override?.questionCategory || 'relationship');
    }
    setTypeSwitchTarget(null);
    setContentError('');
    setContentSaved(false);
  }, [selectedDay, overrides]);

  const isCustomized = (day: number) => !!overrides[day];

  const handleSaveContent = async () => {
    if (formContentType === 'question' && !formQuestion.trim()) {
      setContentError('Сұрақ мәтіні бос болмауы керек.');
      return;
    }
    setContentSaving(true);
    setContentError('');
    try {
      // Letter fields and question fields are sent separately, so switching
      // a day's type never wipes the other type's saved text.
      const payload =
        formContentType === 'question'
          ? {
              contentType: 'question' as const,
              question: formQuestion.trim(),
              questionHint: formQuestionHint.trim(),
              questionCategory: formQuestionCategory,
            }
          : {
              contentType: 'letter' as const,
              title: formTitle,
              text: formText,
              hint: formHint,
              voiceUrl: formVoiceUrl,
            };
      const updated = await saveMessageOverride(selectedDay, payload);
      setOverrides((prev) => ({ ...prev, [selectedDay]: updated }));
      setTypeSwitchTarget(null);
      setContentSaved(true);
      setTimeout(() => setContentSaved(false), 1800);
    } catch (err) {
      setContentError(err instanceof Error ? err.message : 'Сақтау мүмкін болмады.');
    } finally {
      setContentSaving(false);
    }
  };

  const handleRevertContent = async () => {
    setContentSaving(true);
    setContentError('');
    try {
      await deleteMessageOverride(selectedDay);
      setOverrides((prev) => {
        const next = { ...prev };
        delete next[selectedDay];
        return next;
      });
    } catch (err) {
      setContentError(err instanceof Error ? err.message : 'Қайтару мүмкін болмады.');
    } finally {
      setContentSaving(false);
    }
  };

  const handleAssignGame = async (day: number, gameId: string) => {
    setScheduleBusyDay(day);
    setScheduleError('');
    try {
      await saveGameScheduleDay(day, gameId);
      setSchedule((prev) => ({ ...prev, [day]: gameId }));
    } catch (err) {
      setScheduleError(err instanceof Error ? err.message : 'Қате шықты.');
    } finally {
      setScheduleBusyDay(null);
    }
  };

  const handleRevertSchedule = async (day: number) => {
    setScheduleBusyDay(day);
    setScheduleError('');
    try {
      await deleteGameScheduleDay(day);
      setSchedule((prev) => {
        const next = { ...prev };
        delete next[day];
        return next;
      });
    } catch (err) {
      setScheduleError(err instanceof Error ? err.message : 'Қате шықты.');
    } finally {
      setScheduleBusyDay(null);
    }
  };

  // --- Question answers (admin) --------------------------------------------

  const persistedSeenIds = useRef(seenAnswerIds?.size ?? 0);
  persistedSeenIds.current = seenAnswerIds.size;

  const loadQuestionAnswers = async (page: number) => {
    setQaLoading(true);
    setQaError('');
    try {
      const data = await adminFetchAnswers({
        page,
        limit: 50,
        dayNumber: qaDayFilter ? Number(qaDayFilter) : null,
        userId: qaUserFilter,
      });
      setQaAnswers(data.answers);
      setQaTotal(data.total);
      if (data.page > page && page > 1) setQaPage(Math.max(1, Math.ceil(data.total / 50)));
    } catch (err) {
      setQaError(err instanceof Error ? err.message : 'Жауаптарды оқу мүмкін болмады.');
    } finally {
      setQaLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen || activeTab !== 'qanswers') return;
    loadQuestionAnswers(qaPage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, activeTab, qaPage, qaDayFilter, qaUserFilter]);

  const markAnswersSeen = (ids: string[]) => {
    if (ids.length === 0) return;
    setSeenAnswerIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      try {
        localStorage.setItem(SEEN_ANSWERS_KEY, JSON.stringify(Array.from(next).slice(-500)));
      } catch {
        // non-critical
      }
      return next;
    });
  };

  const handleApplyQaFilters = () => {
    setQaDayFilter(qaDayInput.trim());
    setQaUserFilter(qaUserInput.trim());
    setQaPage(1);
  };

  const handleDeleteAnswer = async (id: string) => {
    setQaBusyId(id);
    setQaError('');
    try {
      await adminDeleteAnswer(id);
      setQaAnswers((prev) => prev.filter((a) => a.id !== id));
      setQaTotal((t) => Math.max(0, t - 1));
      setQaDeletingId(null);
    } catch (err) {
      setQaError(err instanceof Error ? err.message : 'Жою мүмкін болмады.');
    } finally {
      setQaBusyId(null);
    }
  };

  const qaUnseen = useMemo(
    () => qaAnswers.filter((a) => !seenAnswerIds.has(a.id)).length,
    [qaAnswers, seenAnswerIds]
  );

  const uploaderEntries = useMemo(
    () =>
      stats
        ? (Object.entries(stats.photosByUploader) as [string, number][]).sort((a, b) => b[1] - a[1])
        : [],
    [stats]
  );

  // Everyone except the admin viewing this panel — in this two-person app
  // that's just the partner, but this stays correct even with more accounts.
  const partnerCandidates = useMemo(() => {
    const currentEmail = getCurrentUser()?.email;
    return usersProgress.filter((u) => u.userId !== currentEmail);
  }, [usersProgress]);

  useEffect(() => {
    if (selectedUserId || partnerCandidates.length === 0) return;
    setSelectedUserId(partnerCandidates[0].userId);
  }, [partnerCandidates, selectedUserId]);

  // «Қос капсула»: 100/200-күн даталары серіктестің күндерінен есептеледі
  // (dayLogs ішіндегі күндер → playedDates, әйтпесе lastPlayedDate - daysPlayed).
  const partnerProgressForCapsule = useMemo<UserProgress>(() => {
    const snap = partnerCandidates.find((u) => u.userId === selectedUserId) || partnerCandidates[0];
    if (!snap) return getDefaultProgress();
    const playedDates = Array.from(
      new Set(dayLogs.filter((l) => l.userId === snap.userId).map((l) => getAlmatyToday(new Date(l.completedAt))))
    ).sort();
    return {
      ...getDefaultProgress(),
      lastPlayedDate: snap.lastPlayedDate,
      daysPlayed: snap.daysPlayed,
      streak: snap.streak,
      playedDates,
    };
  }, [partnerCandidates, selectedUserId, dayLogs]);

  const selectedPartner = useMemo(
    () => partnerCandidates.find((u) => u.userId === selectedUserId) || null,
    [partnerCandidates, selectedUserId]
  );

  // Keep the streak/daysPlayed edit fields in sync whenever a different
  // partner is selected (or her data reloads) — otherwise switching between
  // partners would keep showing stale numbers in the inputs.
  useEffect(() => {
    setEditStreak(selectedPartner ? String(selectedPartner.streak) : '');
    setEditDaysPlayed(selectedPartner ? String(selectedPartner.daysPlayed) : '');
    setProgressError('');
    setResetConfirming(false);
  }, [selectedPartner?.userId, selectedPartner?.streak, selectedPartner?.daysPlayed]);

  const handleSaveProgress = async () => {
    if (!selectedPartner) return;
    const streakNum = parseInt(editStreak, 10);
    const daysNum = parseInt(editDaysPlayed, 10);
    if (Number.isNaN(streakNum) || streakNum < 0 || Number.isNaN(daysNum) || daysNum < 0) {
      setProgressError('Сандар дұрыс болуы керек (0 немесе одан көп).');
      return;
    }
    setProgressSaving(true);
    setProgressError('');
    setProgressSaved(false);
    try {
      await updateUserProgress(selectedPartner.userId, { streak: streakNum, daysPlayed: daysNum });
      setUsersProgress((prev) =>
        prev.map((u) => (u.userId === selectedPartner.userId ? { ...u, streak: streakNum, daysPlayed: daysNum } : u))
      );
      setProgressSaved(true);
      setTimeout(() => setProgressSaved(false), 2500);
    } catch (err) {
      setProgressError(err instanceof Error ? err.message : 'Сақтау мүмкін болмады.');
    } finally {
      setProgressSaving(false);
    }
  };

  const handleResetProgress = async () => {
    if (!selectedPartner) return;
    setResetting(true);
    setProgressError('');
    try {
      await resetUserProgress(selectedPartner.userId);
      setUsersProgress((prev) =>
        prev.map((u) =>
          u.userId === selectedPartner.userId
            ? { ...u, streak: 0, daysPlayed: 0, lastPlayedDate: null, unlockedDays: [] }
            : u
        )
      );
      setResetConfirming(false);
    } catch (err) {
      setProgressError(err instanceof Error ? err.message : 'Нөлдеу мүмкін болмады.');
    } finally {
      setResetting(false);
    }
  };

  const handleCancelInvite = async () => {
    setInviteCancelling(true);
    setInviteError('');
    try {
      await cancelDateInvite();
      setActiveInvite(null);
      setInviteNote('');
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Болдырмау мүмкін болмады.');
    } finally {
      setInviteCancelling(false);
    }
  };

  const dayLogLookup = useMemo(() => {
    const map: Record<number, number> = {};
    dayLogs
      .filter((l) => l.userId === selectedUserId)
      .forEach((l) => { map[l.dayNumber] = l.completedAt; });
    return map;
  }, [dayLogs, selectedUserId]);

  const replyLookup = useMemo(() => {
    const map: Record<number, DailyReply> = {};
    allReplies.forEach((r) => { map[r.dayNumber] = r; });
    return map;
  }, [allReplies]);

  // Latest question answer per day for the selected partner.
  const questionAnswerLookup = useMemo(() => {
    const map: Record<number, AdminAnswerRow> = {};
    [...partnerQuestionAnswers]
      .sort((a, b) => a.updatedAt - b.updatedAt)
      .forEach((a) => { map[a.dayNumber] = a; });
    return map;
  }, [partnerQuestionAnswers]);

  // Load the selected partner's question answers whenever the selection (or
  // the panel) changes.
  useEffect(() => {
    if (!isOpen || !selectedUserId) {
      setPartnerQuestionAnswers([]);
      return;
    }
    let cancelled = false;
    adminFetchAnswers({ userId: selectedUserId, limit: 200 })
      .then((page) => { if (!cancelled) setPartnerQuestionAnswers(page.answers); })
      .catch(() => { if (!cancelled) setPartnerQuestionAnswers([]); });
    return () => { cancelled = true; };
  }, [isOpen, selectedUserId]);

  // Every day (default or admin-overridden) that currently has a voice
  // message attached — this is the full list the audio check runs against.
  const voiceDays = useMemo(() => {
    return Array.from({ length: DAILY_MESSAGES.length }, (_, i) => i + 1)
      .map((day) => {
        const base = DAILY_MESSAGES[(day - 1) % DAILY_MESSAGES.length];
        const effective = applyMessageOverride(base, overrides[day]);
        return { day, voiceUrl: effective.voiceUrl || '' };
      })
      .filter((d) => !!d.voiceUrl);
  }, [overrides]);

  // "Тексеру" tab data: mirrors the EXACT lookup the live app uses — see
  // App.tsx / constellationUtils.ts's `(dayNumber - 1) % DAILY_MESSAGES.length`
  // — so what's flagged here is what would genuinely show (or fail to) for
  // her, not a guess based on the (unused-for-lookup) dayNumber field.
  const checkupRows = useMemo(() => {
    return Array.from({ length: DAILY_MESSAGES.length }, (_, i) => i + 1).map((day) => {
      const base = DAILY_MESSAGES[(day - 1) % DAILY_MESSAGES.length];
      const override = overrides[day];
      const effective = applyMessageOverride(base, override);
      const issues: string[] = [];
      // Question days (admin-set or built-in via constants.ts) don't need a
      // letter title/text — they render DailyQuestionModal instead.
      const isQuestionDay =
        override?.contentType === 'question' ||
        (!override && typeof base.question === 'string' && !!base.question.trim());
      if (!isQuestionDay) {
        if (!effective.title?.trim()) issues.push('Атауы бос');
        if (!effective.text?.trim()) issues.push('Мәтіні бос');
      }
      return {
        day,
        title: effective.title || '',
        text: effective.text || '',
        hint: effective.hint || '',
        voiceUrl: effective.voiceUrl || '',
        hasOverride: !!override,
        issues,
      };
    });
  }, [overrides]);

  const checkupIssueCount = useMemo(
    () => checkupRows.filter((r) => r.issues.length > 0).length,
    [checkupRows]
  );

  const visibleCheckupRows = useMemo(
    () => (checkupOnlyIssues ? checkupRows.filter((r) => r.issues.length > 0) : checkupRows),
    [checkupRows, checkupOnlyIssues]
  );

  const runAudioCheck = async () => {
    if (voiceDays.length === 0) return;
    setAudioChecking(true);
    // Mark everything "checking" up front so the UI shows progress rather
    // than stale results while requests are in flight.
    setAudioResults((prev) => {
      const next = { ...prev };
      voiceDays.forEach((d) => { next[d.day] = { status: 'checking' }; });
      return next;
    });

    await Promise.all(
      voiceDays.map(async (d) => {
        const result = await checkAudioUrl(d.voiceUrl);
        setAudioResults((prev) => ({ ...prev, [d.day]: result }));
      })
    );

    setAudioChecking(false);
    setAudioCheckedAt(Date.now());
  };

  useEffect(() => {
    if (!isOpen || activeTab !== 'audio') return;
    if (audioCheckedAt === null && !audioChecking) {
      runAudioCheck();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, activeTab]);

  const brokenAudioCount = useMemo(
    () =>
      (Object.values(audioResults) as AudioCheckResult[]).filter(
        (r) => r.status === 'missing' || r.status === 'error'
      ).length,
    [audioResults]
  );

  const partnerDayRows = useMemo(() => {
    if (!selectedPartner) return [];
    const days = Array.from({ length: selectedPartner.daysPlayed }, (_, i) => i + 1);
    const rows = days.map((day) => {
      // Unified day content — question days are NOT letters: they have a
      // question (and, once answered, a question answer) instead of a letter
      // text. Using the letter-only merge here used to render question days
      // as "«»".
      const content = buildDailyContent(day, overrides[day]);
      const isQuestion = content.contentType === 'question';
      // The day-log only exists for stars earned after this tracking feature
      // shipped. For the most recently earned day, the progress snapshot's
      // own lastPlayTimestamp already tells us exactly when — so that's used
      // as a fallback instead of ever showing "unknown" for today's star.
      const isLatestDay = day === selectedPartner.daysPlayed;
      const completedAt =
        dayLogLookup[day] || (isLatestDay ? selectedPartner.lastPlayTimestamp || null : null);
      return {
        day,
        // Question days get a stable label; letter days keep the subject line.
        title: isQuestion ? 'Бүгінгі сұрақ' : (content.title || ''),
        text: content.text || '',
        hint: content.hint,
        // question-day fields
        contentType: content.contentType,
        question: content.question || '',
        questionHint: content.questionHint || '',
        questionCategory: content.questionCategory || null,
        questionAnswer: questionAnswerLookup[day] || null,
        completedAt,
        reply: replyLookup[day] || null,
      };
    });
    return dayOrder === 'latest' ? [...rows].reverse() : rows;
  }, [selectedPartner, dayLogLookup, replyLookup, questionAnswerLookup, overrides, dayOrder]);

  const missingReplyCount = useMemo(
    () =>
      partnerDayRows.filter(
        (r) =>
          r.contentType !== 'question' &&
          (!r.reply || (!r.reply.mood && !r.reply.text))
      ).length,
    [partnerDayRows]
  );

  const missingQuestionAnswerCount = useMemo(
    () => partnerDayRows.filter((r) => r.contentType === 'question' && !r.questionAnswer).length,
    [partnerDayRows]
  );

  if (!isOpen) return null;

  const isPage = mode === 'page';

  return (
    <div
      className={
        isPage
          ? 'w-full min-h-screen flex justify-center'
          : 'fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--overlay)] backdrop-blur-md'
      }
    >
      <div
        className={
          isPage
            ? 'relative w-full max-w-2xl bg-[var(--bg-elevated)] p-4 sm:p-6 flex flex-col min-h-screen'
            : 'relative w-full max-w-lg bg-[var(--bg-elevated)]/95 rounded-[32px] sm:rounded-[40px] p-6 border border-[var(--border)] backdrop-blur-2xl shadow-[0_20px_50px_var(--overlay)] max-h-[90vh] flex flex-col'
        }
      >
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
          <h2 className="font-serif text-xl font-light italic text-[var(--accent)] flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[var(--accent)]" />
            <span>Әкімші панелі</span>
          </h2>
          {isPage ? (
            <div className="flex items-center gap-2">
              {onPreview && (
                <button
                  onClick={onPreview}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-card)] border border-[var(--border)] text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--accent)] transition"
                >
                  <Eye className="w-3.5 h-3.5" />
                  Серіктес көзімен қарау
                </button>
              )}
              {onLogout && (
                <button
                  onClick={onLogout}
                  className="p-2 rounded-full bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-muted)] hover:text-rose-500 transition"
                  aria-label="Шығу"
                  title="Шығу"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              )}
            </div>
          ) : (
            <button
              onClick={onClose}
              className="p-1.5 rounded-full bg-[var(--bg-soft)] text-[var(--text-muted)] hover:text-[var(--text)] transition"
              aria-label="Жабу"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 my-3 p-1 rounded-2xl bg-[var(--bg-soft)] border border-[var(--border)] text-xs flex-shrink-0 overflow-x-auto no-scrollbar">
          <button
            onClick={() => setActiveTab('stats')}
            className={`flex-shrink-0 px-3 py-1.5 rounded-xl font-medium transition flex items-center justify-center gap-1 whitespace-nowrap ${
              activeTab === 'stats' ? 'btn-gold font-bold shadow-sm' : 'text-[var(--text-muted)]'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Статистика
          </button>
          <button
            onClick={() => setActiveTab('content')}
            className={`flex-shrink-0 px-3 py-1.5 rounded-xl font-medium transition flex items-center justify-center gap-1 whitespace-nowrap ${
              activeTab === 'content' ? 'btn-gold font-bold shadow-sm' : 'text-[var(--text-muted)]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Мазмұн
          </button>
          <button
            onClick={() => setActiveTab('schedule')}
            className={`flex-shrink-0 px-3 py-1.5 rounded-xl font-medium transition flex items-center justify-center gap-1 whitespace-nowrap ${
              activeTab === 'schedule' ? 'btn-gold font-bold shadow-sm' : 'text-[var(--text-muted)]'
            }`}
          >
            <Gamepad2 className="w-3.5 h-3.5" />
            Ойын кестесі
          </button>
          <button
            onClick={() => setActiveTab('qanswers')}
            className={`flex-shrink-0 px-3 py-1.5 rounded-xl font-medium transition flex items-center justify-center gap-1 relative whitespace-nowrap ${
              activeTab === 'qanswers' ? 'btn-gold font-bold shadow-sm' : 'text-[var(--text-muted)]'
            }`}
          >
            <MessageCircleHeart className="w-3.5 h-3.5" />
            Сұрақ жауаптары
            {qaUnseen > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
                {qaUnseen > 9 ? '9+' : qaUnseen}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('partner')}
            className={`flex-shrink-0 px-3 py-1.5 rounded-xl font-medium transition flex items-center justify-center gap-1 relative whitespace-nowrap ${
              activeTab === 'partner' ? 'btn-gold font-bold shadow-sm' : 'text-[var(--text-muted)]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Серіктес
            {missingReplyCount + missingQuestionAnswerCount > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
                {missingReplyCount + missingQuestionAnswerCount > 9 ? '9+' : missingReplyCount + missingQuestionAnswerCount}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('audio')}
            className={`flex-shrink-0 px-3 py-1.5 rounded-xl font-medium transition flex items-center justify-center gap-1 relative whitespace-nowrap ${
              activeTab === 'audio' ? 'btn-gold font-bold shadow-sm' : 'text-[var(--text-muted)]'
            }`}
          >
            <Volume2 className="w-3.5 h-3.5" />
            Аудио
            {brokenAudioCount > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
                {brokenAudioCount > 9 ? '9+' : brokenAudioCount}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('checkup')}
            className={`flex-shrink-0 px-3 py-1.5 rounded-xl font-medium transition flex items-center justify-center gap-1 relative whitespace-nowrap ${
              activeTab === 'checkup' ? 'btn-gold font-bold shadow-sm' : 'text-[var(--text-muted)]'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            Тексеру
            {checkupIssueCount > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
                {checkupIssueCount > 9 ? '9+' : checkupIssueCount}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('gallery')}
            className={`flex-shrink-0 px-3 py-1.5 rounded-xl font-medium transition flex items-center justify-center gap-1 whitespace-nowrap ${
              activeTab === 'gallery' ? 'btn-gold font-bold shadow-sm' : 'text-[var(--text-muted)]'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            Галерея
          </button>
          <button
            onClick={() => setActiveTab('extras')}
            className={`flex-shrink-0 px-3 py-1.5 rounded-xl font-medium transition flex items-center justify-center gap-1 whitespace-nowrap ${
              activeTab === 'extras' ? 'btn-gold font-bold shadow-sm' : 'text-[var(--text-muted)]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Армандар/Хаттар
          </button>
          <button
            onClick={() => setActiveTab('story')}
            className={`flex-shrink-0 px-3 py-1.5 rounded-xl font-medium transition flex items-center justify-center gap-1 whitespace-nowrap ${
              activeTab === 'story' ? 'btn-gold font-bold shadow-sm' : 'text-[var(--text-muted)]'
            }`}
          >
            <BookHeart className="w-3.5 h-3.5" />
            Тарих
          </button>
          <button
            onClick={() => setActiveTab('bonus')}
            className={`flex-shrink-0 px-3 py-1.5 rounded-xl font-medium transition flex items-center justify-center gap-1 whitespace-nowrap ${
              activeTab === 'bonus' ? 'btn-gold font-bold shadow-sm' : 'text-[var(--text-muted)]'
            }`}
          >
            <Gift className="w-3.5 h-3.5" />
            Бонустар
          </button>
          <button
            onClick={() => setActiveTab('invite')}
            className={`flex-shrink-0 px-3 py-1.5 rounded-xl font-medium transition flex items-center justify-center gap-1 whitespace-nowrap ${
              activeTab === 'invite' ? 'btn-gold font-bold shadow-sm' : 'text-[var(--text-muted)]'
            }`}
          >
            <Heart className="w-3.5 h-3.5" />
            Свидание
          </button>
          <button
            onClick={() => setActiveTab('day100')}
            className={`flex-shrink-0 px-3 py-1.5 rounded-xl font-medium transition flex items-center justify-center gap-1 whitespace-nowrap ${
              activeTab === 'day100' ? 'btn-gold font-bold shadow-sm' : 'text-[var(--text-muted)]'
            }`}
          >
            <Crown className="w-3.5 h-3.5" />
            100 күн
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {activeTab === 'day100' && (
            <div className="space-y-3">
              <div className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)]">
                <div className="flex items-center gap-2 mb-1.5 text-[var(--accent)]">
                  <Crown className="w-4 h-4" />
                  <span className="text-sm font-semibold">100-күн тексерісі</span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] leading-relaxed mb-3">
                  Арнайы 100-күн хаты мен мерейтой экранын серіктес көретін дәл қалпында ашып
                  тексересіз. Бұл прогресті өзгертпейді және «көрілді» белгісін қоймайды.
                </p>
                <div className="grid gap-2">
                  <button
                    type="button"
                    onClick={onPreviewDay100}
                    disabled={!onPreviewDay100}
                    className="w-full flex items-center justify-center gap-2 rounded-2xl border border-[#F0C75E]/40 bg-[#F0C75E]/10 px-4 py-3 text-sm font-semibold text-[#F0C75E] transition hover:bg-[#F0C75E]/20 disabled:opacity-40 min-h-[44px]"
                  >
                    <Mail className="w-4 h-4" />
                    100-күн хатын ашу
                  </button>
                  <button
                    type="button"
                    onClick={onPreviewAnniversary}
                    disabled={!onPreviewAnniversary}
                    className="w-full flex items-center justify-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] px-4 py-3 text-sm font-semibold text-[var(--text-secondary)] transition hover:bg-[var(--bg-soft)] disabled:opacity-40 min-h-[44px]"
                  >
                    <Sparkles className="w-4 h-4 text-[var(--accent)]" />
                    100-күн экранын ашу
                  </button>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)]">
                <div className="text-[10px] uppercase tracking-wide font-semibold text-[var(--accent)] mb-2">
                  Не тексеру керек
                </div>
                <ul className="list-disc pl-4 space-y-1 text-[11px] text-[var(--text-muted)] leading-relaxed">
                  <li>Конверт ашылып, «Жаным, 100 күн өтті…» деген хат шығады.</li>
                  <li>Хаттың атауы, мәтіні және «Оқу» батырмасы дұрыс көрінеді.</li>
                  <li>Хат жабылған соң прогресс пен жұлдыз саны өзгермейді.</li>
                  <li>Бұл анимация тек 100-күні шығады, басқа күндерде қайталанбайды.</li>
                </ul>
              </div>

              <p className="text-[10px] text-[var(--text-faint)] text-center leading-relaxed">
                Тексеруден кейін оң жақтағы «Дашбордқа оралу» батырмасымен әкімші панеліне қайтасыз.
              </p>
            </div>
          )}

          {activeTab === 'stats' && (
            <div className="space-y-3">
              {statsLoading ? (
                <div className="flex flex-col items-center justify-center py-12 text-[var(--text-faint)]">
                  <Loader2 className="w-6 h-6 animate-spin mb-2" />
                  <span className="text-xs">Жүктелуде…</span>
                </div>
              ) : statsError ? (
                <div className="rounded-2xl border border-rose-400/30 bg-rose-400/10 px-3 py-2 text-xs text-rose-500">
                  {statsError}
                </div>
              ) : stats ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)]">
                      <div className="flex items-center gap-1.5 text-[var(--accent)] mb-1">
                        <ImageIcon className="w-4 h-4" />
                        <span className="text-[10px] uppercase tracking-wide font-semibold">Барлық файл</span>
                      </div>
                      <div className="text-xl font-bold text-[var(--text)]">{stats.totalPhotos}</div>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)]">
                      <div className="flex items-center gap-1.5 text-[var(--accent-2)] mb-1">
                        <VideoIcon className="w-4 h-4" />
                        <span className="text-[10px] uppercase tracking-wide font-semibold">Видео</span>
                      </div>
                      <div className="text-xl font-bold text-[var(--text)]">{stats.totalVideos}</div>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)]">
                      <div className="flex items-center gap-1.5 text-[var(--accent-2)] mb-1">
                        <Heart className="w-4 h-4" />
                        <span className="text-[10px] uppercase tracking-wide font-semibold">Таңдаулы</span>
                      </div>
                      <div className="text-xl font-bold text-[var(--text)]">{stats.totalFavorites}</div>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)]">
                      <div className="flex items-center gap-1.5 text-[var(--accent)] mb-1">
                        <Link2 className="w-4 h-4" />
                        <span className="text-[10px] uppercase tracking-wide font-semibold">Жұлдызбен байланысты</span>
                      </div>
                      <div className="text-xl font-bold text-[var(--text)]">{stats.totalLinkedToStars}</div>
                    </div>
                  </div>

                  {uploaderEntries.length > 0 && (
                    <div className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)]">
                      <div className="text-[10px] uppercase tracking-wide font-semibold text-[var(--accent)] mb-2">
                        Кім қанша қосты
                      </div>
                      <div className="space-y-1.5">
                        {uploaderEntries.map(([name, count]) => (
                          <div key={name} className="flex items-center justify-between text-xs">
                            <span className="text-[var(--text-secondary)]">{name}</span>
                            <span className="font-semibold text-[var(--text)]">{count}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)]">
                    <div className="text-[10px] uppercase tracking-wide font-semibold text-[var(--accent)] mb-2">
                      Мазмұн баптаулары
                    </div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-[var(--text-secondary)]">Өзгертілген күндер</span>
                      <span className="font-semibold text-[var(--text)]">{stats.customizedDays} / 30</span>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--text-secondary)]">Тағайындалған ойындар</span>
                      <span className="font-semibold text-[var(--text)]">{stats.scheduledDays}</span>
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          )}

          {activeTab === 'content' && (
            <div>
              <div className="flex items-center gap-1.5 mb-3">
                <button
                  onClick={() => setContentBlock((b) => Math.max(0, b - 1))}
                  disabled={contentBlock === 0}
                  className="flex-shrink-0 w-9 h-9 rounded-full text-xs font-semibold border border-[var(--border)] bg-[var(--bg-card)] text-[var(--text-muted)] transition disabled:opacity-30 flex items-center justify-center"
                  aria-label="Алдыңғы 30 күн"
                >
                  ‹
                </button>
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 flex-1">
                  {Array.from({ length: DAILY_MESSAGES.length }, (_, i) => contentBlock * DAILY_MESSAGES.length + i + 1).map((day) => (
                    <button
                      key={day}
                      onClick={() => setSelectedDay(day)}
                      className={`flex-shrink-0 w-9 h-9 rounded-full text-xs font-semibold border transition flex items-center justify-center relative ${
                        selectedDay === day
                          ? 'bg-[var(--accent)] text-[var(--on-accent)] border-[var(--accent)]'
                          : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border)]'
                      }`}
                    >
                      {day}
                      {isCustomized(day) && (
                        <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[var(--accent-2)]" />
                      )}
                      {overrides[day]?.contentType === 'question' && (
                        <span className="absolute -top-1.5 -right-1.5 w-3 h-3 rounded-full bg-[var(--accent)] text-[var(--on-accent)] text-[7px] font-bold flex items-center justify-center">
                          С
                        </span>
                      )}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => setContentBlock((b) => b + 1)}
                  className="flex-shrink-0 w-9 h-9 rounded-full text-xs font-semibold border border-[var(--border)] bg-[var(--bg-card)] text-[var(--text-muted)] transition flex items-center justify-center"
                  aria-label="Келесі 30 күн"
                >
                  ›
                </button>
              </div>

              {contentLoading ? (
                <div className="flex items-center justify-center py-10 text-[var(--text-faint)]">
                  <Loader2 className="w-5 h-5 animate-spin" />
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--accent)]">
                      {selectedDay}-күн {isCustomized(selectedDay) && '· өзгертілген'}
                      {overrides[selectedDay]?.contentType === 'question' && ' · сұрақ күні'}
                    </span>
                    {isCustomized(selectedDay) && (
                      <button
                        onClick={handleRevertContent}
                        disabled={contentSaving}
                        className="flex items-center gap-1 text-[11px] text-[var(--text-faint)] hover:text-rose-500 transition disabled:opacity-50"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Бастапқы күйге қайтару
                      </button>
                    )}
                  </div>

                  {/* Content type — exactly one of the two per day */}
                  <div>
                    <span className="mb-1.5 block text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Контент түрі</span>
                    <div className="grid grid-cols-2 gap-2">
                      {([['letter', '💌 Күнделікті хат'], ['question', '❓ Мен туралы сұрақ']] as const).map(
                        ([value, label]) => (
                          <button
                            key={value}
                            type="button"
                            onClick={() =>
                              formContentType === value ? setTypeSwitchTarget(null) : setTypeSwitchTarget(value)
                            }
                            disabled={contentSaving}
                            className={`flex items-center gap-2 min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold text-left transition ${
                              formContentType === value
                                ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)]'
                                : 'bg-[var(--bg-card)] border-[var(--border)] text-[var(--text-muted)] hover:bg-[var(--bg-soft)]'
                            }`}
                          >
                            <span
                              className={`w-3.5 h-3.5 rounded-full border flex-shrink-0 flex items-center justify-center ${
                                formContentType === value ? 'border-[var(--accent)]' : 'border-[var(--text-faint)]'
                              }`}
                            >
                              {formContentType === value && <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />}
                            </span>
                            {label}
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {/* Type-switch confirmation */}
                  {typeSwitchTarget && (
                    <div className="rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2.5 space-y-2">
                      <p className="text-xs text-amber-700 leading-snug">
                        Бұл күннің контент түрін өзгерткіңіз келе ме?
                        <br />
                        <span className="opacity-80">Бұрын сақталған жауаптар автоматты түрде өшірілмейді.</span>
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setFormContentType(typeSwitchTarget);
                            setTypeSwitchTarget(null);
                            setContentError('');
                          }}
                          className="min-h-[44px] flex-1 rounded-xl bg-amber-500 text-white text-xs font-bold"
                        >
                          Иә, өзгерту
                        </button>
                        <button
                          type="button"
                          onClick={() => setTypeSwitchTarget(null)}
                          className="min-h-[44px] flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-secondary)]"
                        >
                          Бас тарту
                        </button>
                      </div>
                    </div>
                  )}

                  {formContentType === 'letter' && (
                    <div className="space-y-3">
                      <label className="block">
                        <span className="mb-1 block text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Тақырып</span>
                        <input
                          type="text"
                          value={formTitle}
                          onChange={(e) => setFormTitle(e.target.value)}
                          maxLength={120}
                          className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]/50"
                        />
                      </label>

                      <label className="block">
                        <span className="mb-1 block text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Хабарлама мәтіні</span>
                        <textarea
                          value={formText}
                          onChange={(e) => setFormText(e.target.value)}
                          maxLength={1000}
                          rows={4}
                          className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-sm text-[var(--text)] outline-none resize-none focus:border-[var(--accent)]/50"
                        />
                      </label>

                      <label className="block">
                        <span className="mb-1 block text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Кеңес (hint)</span>
                        <input
                          type="text"
                          value={formHint}
                          onChange={(e) => setFormHint(e.target.value)}
                          maxLength={200}
                          className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]/50"
                        />
                      </label>

                      <label className="block">
                        <span className="mb-1 block text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Дауыс файлы (URL, міндетті емес)</span>
                        <input
                          type="text"
                          value={formVoiceUrl}
                          onChange={(e) => setFormVoiceUrl(e.target.value)}
                          placeholder="/voice/day-07.mp3"
                          maxLength={300}
                          className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--text-faint)] outline-none focus:border-[var(--accent)]/50"
                        />
                      </label>
                    </div>
                  )}

                  {formContentType === 'question' && (
                    <div className="space-y-3">
                      <label className="block">
                        <span className="mb-1 block text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Сұрақ</span>
                        <textarea
                          value={formQuestion}
                          onChange={(e) => setFormQuestion(e.target.value)}
                          maxLength={1000}
                          rows={3}
                          placeholder="Менің қандай қасиетім саған көбірек ұнайды?"
                          className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--text-faint)] outline-none resize-none focus:border-[var(--accent)]/50"
                        />
                      </label>

                      <label className="block">
                        <span className="mb-1 block text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Сұраққа арналған ишара</span>
                        <input
                          type="text"
                          value={formQuestionHint}
                          onChange={(e) => setFormQuestionHint(e.target.value)}
                          maxLength={300}
                          placeholder="Ойыңа бірінші келген жауапты жаз"
                          className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--text-faint)] outline-none focus:border-[var(--accent)]/50"
                        />
                      </label>

                      <label className="block">
                        <span className="mb-1 block text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Категория</span>
                        <select
                          value={formQuestionCategory}
                          onChange={(e) => setFormQuestionCategory(e.target.value)}
                          className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]/50"
                        >
                          <option value="favorites">Таңдаулылар</option>
                          <option value="memory">Естеліктер</option>
                          <option value="relationship">Қатынас</option>
                          <option value="future">Болашақ</option>
                          <option value="fun">Қызық</option>
                        </select>
                      </label>

                      <label className="block">
                        <span className="mb-1 block text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Сұрақ идентификаторы (бос — автоматты)</span>
                        <input
                          type="text"
                          value={overrides[selectedDay]?.questionId || ''}
                          readOnly
                          className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-soft)] px-3 py-2 text-sm text-[var(--text-faint)] outline-none"
                        />
                      </label>
                    </div>
                  )}

                  {contentError && (
                    <div className="rounded-xl border border-rose-400/30 bg-rose-400/10 px-3 py-2 text-xs text-rose-500">
                      {contentError}
                    </div>
                  )}

                  <button
                    onClick={handleSaveContent}
                    disabled={contentSaving}
                    className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl btn-gold text-xs font-bold disabled:opacity-60"
                  >
                    {contentSaving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : contentSaved ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    {contentSaving ? 'Сақталуда…' : contentSaved ? 'Сақталды' : formContentType === 'question' ? 'Сұрақ ретінде сақтау' : 'Хат ретінде сақтау'}
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === 'qanswers' && (
            <div className="space-y-3">
              {/* Filters: day + user, applied on demand */}
              <div className="p-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={1}
                    value={qaDayInput}
                    onChange={(e) => setQaDayInput(e.target.value)}
                    placeholder="Күн нөмірі"
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg-soft)] px-3 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]/50"
                  />
                  <input
                    type="text"
                    value={qaUserInput}
                    onChange={(e) => setQaUserInput(e.target.value)}
                    placeholder="Пайдаланушы (email)"
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg-soft)] px-3 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]/50"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleApplyQaFilters}
                    className="flex-1 min-h-[44px] rounded-xl btn-gold text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    Іздеу
                  </button>
                  {(qaDayFilter || qaUserFilter) && (
                    <button
                      onClick={() => {
                        setQaDayInput('');
                        setQaUserInput('');
                        setQaDayFilter('');
                        setQaUserFilter('');
                        setQaPage(1);
                      }}
                      className="flex-1 min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-secondary)] flex items-center justify-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Тазалау
                    </button>
                  )}
                  {qaAnswers.some((a) => !seenAnswerIds.has(a.id)) && (
                    <button
                      onClick={() => markAnswersSeen(qaAnswers.map((a) => a.id))}
                      className="flex-1 min-h-[44px] rounded-xl border border-[var(--accent-2)]/40 text-[var(--accent-2-dark)] text-xs font-semibold flex items-center justify-center"
                    >
                      <Check className="w-3 h-3" />
                      Жаңаларды көрілген деп белгілеу
                    </button>
                  )}
                </div>
                <p className="text-[10px] text-[var(--text-faint)]">Барлығы: {qaTotal}</p>
              </div>

              {qaLoading ? (
                <div className="flex flex-col items-center justify-center py-10 text-[var(--text-faint)]">
                  <Loader2 className="w-5 h-5 animate-spin mb-2" />
                  <span className="text-xs">Жүктелуде…</span>
                </div>
              ) : qaError ? (
                <div className="rounded-2xl border border-rose-400/30 bg-rose-400/10 px-3 py-2 text-xs text-rose-500">
                  {qaError}
                </div>
              ) : qaAnswers.length === 0 ? (
                <div className="text-center py-10 text-xs text-[var(--text-faint)] italic">
                  Әзірге ешкім сұраққа жауап берген жоқ.
                </div>
              ) : (
                <>
                  {qaAnswers.map((a) => {
                    const isNew = !seenAnswerIds.has(a.id);
                    const expanded = qaExpandedId === a.id || !!qaDeletingId || a.answer.length <= 140;
                    return (
                      <div
                        key={a.id}
                        className={`p-3.5 rounded-2xl bg-[var(--bg-card)] border transition ${
                          isNew && !(a.id === qaDeletingId || a.answer.length <= 140)
                            ? 'border-[var(--accent-2)]/50 ring-1 ring-[var(--accent-2)]/30'
                            : 'border-[var(--border)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <User className="w-3.5 h-3.5 text-[var(--accent)] flex-shrink-0" />
                            <span className="text-xs font-semibold text-[var(--text)] truncate">
                              {a.userName || a.userId}
                            </span>
                            {isNew && (
                              <span className="flex-shrink-0 px-1.5 py-0.5 rounded-full bg-[var(--accent-2)] text-[var(--on-accent)] text-[8px] font-bold uppercase">
                                Жаңа
                              </span>
                            )}
                          </div>
                          <span className="flex-shrink-0 text-[10px] text-[var(--text-faint)] tabular-nums">
                            {formatDateTimeKk(a.updatedAt || a.createdAt)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                          <span className="px-2 py-0.5 rounded-full bg-[var(--accent)]/10 text-[var(--accent)] text-[10px] font-semibold">
                            {a.dayNumber}-күн
                          </span>
                          <span className="text-[10px] text-[var(--text-faint)] truncate max-w-full">{a.userId}</span>
                        </div>

                        <p className="text-xs text-[var(--text-secondary)] leading-snug mb-1">{a.question}</p>
                        <p
                          className={`text-xs text-[var(--text)] leading-relaxed whitespace-pre-wrap break-words ${
                            expanded ? '' : 'line-clamp-3'
                          }`}
                        >
                          {a.answer}
                        </p>

                        <div className="flex items-center gap-2 mt-2 pt-2 border-t border-[var(--border)]">
                          {a.answer.length > 140 && !qaDeletingId && (
                            <button
                              onClick={() => setQaExpandedId(expanded ? null : a.id)}
                              className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
                            >
                              {expanded ? 'Жабыру' : 'Толық жауапты ашу'}
                            </button>
                          )}
                          <div className="flex-1" />
                          {qaDeletingId === a.id ? (
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] text-rose-500">Жойылсын ба?</span>
                              <button
                                onClick={() => handleDeleteAnswer(a.id)}
                                disabled={qaBusyId === a.id}
                                className="px-3 py-1.5 rounded-full bg-rose-500 text-white text-[11px] font-bold disabled:opacity-60"
                              >
                                {qaBusyId === a.id ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Иә'}
                              </button>
                              <button
                                onClick={() => setQaDeletingId(null)}
                                className="px-3 py-1.5 rounded-full border border-[var(--border)] text-[11px] font-semibold text-[var(--text-secondary)]"
                              >
                                Жоқ
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => setQaDeletingId(a.id)}
                              className="p-1.5 rounded-full text-[var(--text-faint)] hover:text-rose-500 transition"
                              aria-label="Жауапты жою"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {qaTotal > 50 && (
                    <div className="flex items-center justify-between pt-1">
                      <button
                        onClick={() => setQaPage((p) => Math.max(1, p - 1))}
                        disabled={qaPage <= 1}
                        className="min-h-[44px] px-4 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-secondary)] disabled:opacity-40"
                      >
                        ‹ Алдыңғы бет
                      </button>
                      <span className="text-[10px] text-[var(--text-faint)]">
                        {qaPage} / {Math.ceil(qaTotal / 50)}
                      </span>
                      <button
                        onClick={() => setQaPage((p) => (p < Math.ceil(qaTotal / 50) ? p + 1 : p))}
                        disabled={qaPage >= Math.ceil(qaTotal / 50)}
                        className="min-h-[44px] px-4 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-secondary)] disabled:opacity-40"
                      >
                        Кейінгісі ›
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {activeTab === 'partner' && (
            <div>
              {/* Жарыс жұбы: қай екі акаунт бір-бірімен жарысатынын таңдау */}
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-3 mb-4">
                <div className="flex items-center gap-2 mb-1.5">
                  <Swords className="w-4 h-4 text-[var(--accent)] shrink-0" />
                  <span className="text-xs font-bold text-[var(--text)]">Жарыс жұбы</span>
                </div>
                <p className="text-[11px] text-[var(--text-faint)] leading-relaxed mb-2.5">
                  Тіркелген акаунт көп — «Жарыс» бөлімінде осы екі ойыншы ғана бір-бірімен
                  өлеседі («Сен» және «Ол»). Ойын нәтижесі болмаған серіктестің есімі де көрінеді.
                </p>
                <div className="grid grid-cols-2 gap-2 mb-2">
                  {[0, 1].map((idx) => {
                    const value = idx === 0 ? duelPair.a : duelPair.b;
                    return (
                      <label key={idx} className="block">
                        <span className="block text-[10px] font-bold text-[var(--text-secondary)] mb-1">
                          {idx === 0 ? 'Ойыншы 1' : 'Ойыншы 2'}
                        </span>
                        <select
                          value={value}
                          onChange={(e) =>
                            setDuelPair((prev) => (idx === 0 ? { ...prev, a: e.target.value } : { ...prev, b: e.target.value }))
                          }
                          className="w-full px-2 py-2 min-h-[38px] rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]/60"
                        >
                          <option value="">— таңдамаған —</option>
                          {usersProgress.map((u) => (
                            <option key={u.userId} value={u.userId}>
                              {u.name?.trim() || u.userId.split('@')[0]} ({u.userId})
                            </option>
                          ))}
                        </select>
                      </label>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleDuelSave(false)}
                    disabled={duelSaving || !duelPair.a || !duelPair.b || duelPair.a === duelPair.b}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 min-h-[36px] rounded-xl btn-gold text-xs font-bold disabled:opacity-50"
                  >
                    {duelSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    Сақтау
                  </button>
                  <button
                    onClick={() => handleDuelSave(true)}
                    disabled={duelSaving || (!duelPair.a && !duelPair.b)}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 min-h-[36px] rounded-xl border border-[var(--border)] text-[var(--text-secondary)] text-xs font-bold disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Таңдауды жою
                  </button>
                </div>
                {(!duelPair.a || !duelPair.b) && (
                  <p className="text-[10px] text-[var(--text-faint)] mt-1.5">
                    Екеуін де таңдап сақта (немесе екеуін де алып тастап — ескі «ең жақсы қарсылас» режимі қайта орнайды).
                  </p>
                )}
                {duelNote && (
                  <p className={`text-[11px] mt-1.5 ${duelNoteError ? 'text-rose-500' : 'text-[var(--accent)] font-semibold'}`}>
                    {duelNote}
                  </p>
                )}
              </div>

              {partnerLoading ? (
                <div className="flex flex-col items-center justify-center py-12 text-[var(--text-faint)]">
                  <Loader2 className="w-6 h-6 animate-spin mb-2" />
                  <span className="text-xs">Жүктелуде…</span>
                </div>
              ) : partnerError ? (
                <div className="rounded-2xl border border-rose-400/30 bg-rose-400/10 px-3 py-2 text-xs text-rose-500">
                  {partnerError}
                </div>
              ) : partnerCandidates.length === 0 ? (
                <div className="text-center py-10 text-xs text-[var(--text-faint)] italic">
                  Әзірге ешкім тіркеліп, ойнаған жоқ.
                </div>
              ) : (
                <>
                  {partnerCandidates.length > 1 && (
                    <div className="flex items-center gap-1.5 mb-3 overflow-x-auto no-scrollbar pb-1">
                      {partnerCandidates.map((u) => (
                        <button
                          key={u.userId}
                          onClick={() => { setSelectedUserId(u.userId); setExpandedDay(null); }}
                          className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                            selectedUserId === u.userId
                              ? 'bg-[var(--accent)] text-[var(--on-accent)] border-[var(--accent)]'
                              : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border)]'
                          }`}
                        >
                          {u.name || u.userId}
                        </button>
                      ))}
                    </div>
                  )}

                  {selectedPartner && (
                    <>
                      <div className="grid grid-cols-3 gap-2 mb-3">
                        <div className="p-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] text-center">
                          <div className="text-lg font-bold text-[var(--text)]">{selectedPartner.daysPlayed}</div>
                          <div className="text-[9px] uppercase tracking-wide text-[var(--text-faint)]">Ағымдағы күн</div>
                        </div>
                        <div className="p-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] text-center">
                          <div className="flex items-center justify-center gap-1 text-lg font-bold text-[var(--accent)]">
                            <Flame className="w-3.5 h-3.5" />
                            {selectedPartner.streak}
                          </div>
                          <div className="text-[9px] uppercase tracking-wide text-[var(--text-faint)]">Стрик</div>
                        </div>
                        <div className="p-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] text-center">
                          <div className="text-[11px] font-semibold text-[var(--text)] leading-tight">
                            {selectedPartner.lastPlayedDate || '—'}
                          </div>
                          <div className="text-[9px] uppercase tracking-wide text-[var(--text-faint)]">Соңғы ойнаған</div>
                        </div>
                      </div>

                      {/* Editable streak/daysPlayed + danger-zone reset */}
                      <div className="mb-3 p-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] space-y-2.5">
                        <span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)] font-semibold flex items-center gap-1.5">
                          <RefreshCw className="w-3 h-3" /> Прогресті түзету
                        </span>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[10px] text-[var(--text-faint)] mb-0.5 block">Ағымдағы күн</label>
                            <input
                              type="number"
                              min={0}
                              value={editDaysPlayed}
                              onChange={(e) => setEditDaysPlayed(e.target.value)}
                              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-soft)] px-2 py-1.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]/50"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-[var(--text-faint)] mb-0.5 block">Стрик</label>
                            <input
                              type="number"
                              min={0}
                              value={editStreak}
                              onChange={(e) => setEditStreak(e.target.value)}
                              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-soft)] px-2 py-1.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]/50"
                            />
                          </div>
                        </div>

                        {progressError && <p className="text-[11px] text-rose-500">{progressError}</p>}

                        <div className="flex items-center gap-2">
                          <button
                            onClick={handleSaveProgress}
                            disabled={progressSaving}
                            className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl btn-gold text-xs font-bold disabled:opacity-60"
                          >
                            {progressSaving ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : progressSaved ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Save className="w-3.5 h-3.5" />
                            )}
                            {progressSaved ? 'Сақталды' : 'Сақтау'}
                          </button>

                          {resetConfirming ? (
                            <button
                              onClick={handleResetProgress}
                              disabled={resetting}
                              className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-rose-500 text-white text-xs font-bold disabled:opacity-60"
                            >
                              {resetting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Растау'}
                            </button>
                          ) : (
                            <button
                              onClick={() => setResetConfirming(true)}
                              className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl border border-rose-400/40 text-rose-500 text-xs font-bold"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Нөлдеу
                            </button>
                          )}
                        </div>
                        {resetConfirming && (
                          <p className="text-[10px] text-rose-500/90">
                            Бұл стрикті, ағымдағы күнді және ашылған күндерді толығымен нөлдейді. Растайсың ба?
                          </p>
                        )}
                      </div>

                      {missingReplyCount > 0 && (
                        <div className="flex items-center gap-1.5 mb-3 px-3 py-2 rounded-xl border border-rose-400/30 bg-rose-400/10 text-[11px] text-rose-500">
                          <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                          {missingReplyCount} күнде "бүгінгі көңіл-күйің қалай?" жауабы толтырылмаған
                        </div>
                      )}

                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)] font-semibold">
                          Күндер бойынша тарих
                        </span>
                        <button
                          onClick={() => setDayOrder((o) => (o === 'latest' ? 'oldest' : 'latest'))}
                          className="text-[11px] text-[var(--accent)] font-medium"
                        >
                          {dayOrder === 'latest' ? 'Соңғысынан' : 'Біріншісінен'}
                        </button>
                      </div>

                      <div className="space-y-2">
                        {partnerDayRows.map((row) => {
                          const hasReply = !!(row.reply && (row.reply.mood || row.reply.text));
                          const isQuestionDay = row.contentType === 'question';
                          const answered = isQuestionDay
                            ? !!row.questionAnswer?.answer
                            : hasReply;
                          const isExpanded = expandedDay === row.day;
                          return (
                            <div
                              key={row.day}
                              className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] overflow-hidden"
                            >
                              <button
                                type="button"
                                onClick={() => setExpandedDay(isExpanded ? null : row.day)}
                                className="w-full flex items-center justify-between gap-2 p-3 text-left"
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="w-6 h-6 flex-shrink-0 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] text-[11px] font-bold flex items-center justify-center">
                                    {row.day}
                                  </span>
                                  <span className="text-xs font-semibold text-[var(--text)] truncate">{row.title}</span>
                                  {!answered && (
                                    <AlertCircle className="w-3 h-3 flex-shrink-0 text-rose-500/80" />
                                  )}
                                </div>
                                <div className="flex items-center gap-1 flex-shrink-0 text-[10px] text-[var(--text-faint)]">
                                  <CalendarCheck className="w-3 h-3" />
                                  {row.completedAt ? formatDateTimeKk(row.completedAt) : 'белгісіз'}
                                </div>
                              </button>

                              {isExpanded && (
                                <div className="px-3 pb-3 pt-0.5 border-t border-[var(--border)] space-y-2.5">
                                  {/* Who + exactly when — the two things that
                                      were previously missing/unclear */}
                                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2.5 text-[11px]">
                                    <div className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                                      <User className="w-3 h-3 text-[var(--accent)] flex-shrink-0" />
                                      <span className="font-semibold text-[var(--text)]">Тапсырған:</span>
                                      <span className="truncate">{selectedPartner?.name || selectedPartner?.userId}</span>
                                    </div>
                                    <div className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                                      <Clock className="w-3 h-3 text-[var(--accent)] flex-shrink-0" />
                                      <span className="font-semibold text-[var(--text)]">Уақыты:</span>
                                      <span>{row.completedAt ? formatDateTimeKk(row.completedAt) : 'белгісіз'}</span>
                                    </div>
                                  </div>

                                  {/* Full constellation message content — a letter
                                      (or the day's question on question days).
                                      Question days carry no letter text, so
                                      they render as "«»" unless handled. */}
                                  {row.contentType === 'question' ? (
                                    <div className="p-2.5 rounded-xl bg-[var(--bg-soft)] border border-[var(--border)]">
                                      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide font-semibold text-[var(--accent)] mb-1">
                                        <HelpCircle className="w-3 h-3" />
                                        Бүгінгі сұрақ
                                        {row.questionCategory && QUESTION_CATEGORY_LABELS[row.questionCategory] && (
                                          <span className="rounded-full bg-[var(--accent-2)]/10 border border-[var(--accent-2)]/25 px-1.5 text-[9px] normal-case text-[var(--accent-2-dark)]">
                                            {QUESTION_CATEGORY_LABELS[row.questionCategory]}
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-xs text-[var(--text)] italic leading-relaxed">{row.question}</p>
                                      {row.questionHint && (
                                        <p className="text-[11px] text-[var(--accent-2)] mt-1.5">✨ {row.questionHint}</p>
                                      )}
                                    </div>
                                  ) : (
                                    <div className="p-2.5 rounded-xl bg-[var(--bg-soft)] border border-[var(--border)]">
                                      <div className="text-[10px] uppercase tracking-wide font-semibold text-[var(--accent)] mb-1">
                                        {row.title}
                                      </div>
                                      <p className="text-xs text-[var(--text)] italic leading-relaxed">«{row.text}»</p>
                                      {row.hint && (
                                        <p className="text-[11px] text-[var(--accent-2)] mt-1.5">{row.hint}</p>
                                      )}
                                    </div>
                                  )}

                                  {/* Question days: her saved question answer.
                                      Letter days: her daily mood/text reply. */}
                                  {row.contentType === 'question' ? (
                                    row.questionAnswer ? (
                                      <div className="flex items-start gap-2 p-2.5 rounded-xl bg-emerald-400/10 border border-emerald-400/30">
                                        <span className="text-[11px] text-emerald-600 font-semibold flex-shrink-0">
                                          {row.questionAnswer.answer ? 'Жауап берді:' : ''}
                                        </span>
                                        <span className="text-xs text-[var(--text-secondary)] leading-snug break-words italic">
                                          «{row.questionAnswer.answer}»
                                        </span>
                                      </div>
                                    ) : (
                                      <div className="flex items-center gap-1.5 p-2.5 rounded-xl bg-amber-400/10 border border-amber-400/30 text-[11px] text-amber-600 italic">
                                        <AlertCircle className="w-3 h-3 flex-shrink-0" />
                                        Сұраққа жауап берілмеген
                                      </div>
                                    )
                                  ) : hasReply ? (
                                    <div className="flex items-start gap-2 p-2.5 rounded-xl bg-[var(--bg-soft)] border border-[var(--border)]">
                                      {row.reply?.mood && <span className="text-base flex-shrink-0">{row.reply.mood}</span>}
                                      {row.reply?.text && (
                                        <span className="text-xs text-[var(--text-secondary)] leading-snug break-words">
                                          {row.reply.text}
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <div className="flex items-center gap-1.5 p-2.5 rounded-xl bg-rose-400/10 border border-rose-400/30 text-[11px] text-rose-500 italic">
                                      <AlertCircle className="w-3 h-3 flex-shrink-0" />
                                      "Бүгінгі көңіл-күйің қалай?" жауабы берілмеген
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          )}

          {activeTab === 'schedule' && (
            <div>
              <p className="text-[11px] text-[var(--text-muted)] mb-3">
                Әр күнге қандай ойын шығатынын өзің тағайында. Тағайындалмаған күндер әдепкі кезекпен (6 ойын айналымы) жүреді.
              </p>

              {scheduleError && (
                <div className="mb-3 rounded-xl border border-rose-400/30 bg-rose-400/10 px-3 py-2 text-xs text-rose-500">
                  {scheduleError}
                </div>
              )}

              {scheduleLoading ? (
                <div className="flex items-center justify-center py-10 text-[var(--text-faint)]">
                  <Loader2 className="w-5 h-5 animate-spin" />
                </div>
              ) : (
                <div className="space-y-2">
                  {Array.from({ length: DAILY_MESSAGES.length }, (_, i) => i + 1).map((day) => (
                    <div
                      key={day}
                      className="flex items-center gap-2 p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border)]"
                    >
                      <span className="w-7 flex-shrink-0 text-xs font-semibold text-[var(--accent)]">{day}</span>
                      <select
                        value={schedule[day] || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val) handleAssignGame(day, val);
                          else handleRevertSchedule(day);
                        }}
                        disabled={scheduleBusyDay === day}
                        className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg-soft)] px-2 py-1.5 text-xs text-[var(--text)] outline-none disabled:opacity-50"
                      >
                        <option value="">Автоматты кезек</option>
                        {GAME_OPTIONS.map((g) => (
                          <option key={g.id} value={g.id}>{g.label}</option>
                        ))}
                      </select>
                      {scheduleBusyDay === day && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'audio' && (
            <div>
              <p className="text-[11px] text-[var(--text-muted)] mb-3">
                Дауыстық хабарламасы бар әр күн үшін файл шынымен ашылып, ойнатылатынын тексереді
                (телефонда «шоқжұлдыз алғанда аудио ашылмайды» деген мәселе осы жерден көрінеді).
              </p>

              <button
                onClick={runAudioCheck}
                disabled={audioChecking || voiceDays.length === 0}
                className="w-full mb-3 flex items-center justify-center gap-1.5 py-2.5 rounded-xl btn-gold text-xs font-bold disabled:opacity-60"
              >
                {audioChecking ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                {audioChecking ? 'Тексерілуде…' : 'Барлығын қайта тексеру'}
              </button>

              {audioCheckedAt && !audioChecking && (
                <p className="text-[10px] text-[var(--text-faint)] mb-3">
                  Соңғы тексеру: {formatDateTimeKk(audioCheckedAt)}
                  {brokenAudioCount > 0
                    ? ` · ${brokenAudioCount} күнде дауыс ашылмайды`
                    : ' · барлығы дұрыс ашылады'}
                </p>
              )}

              {voiceDays.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 text-center text-[var(--text-faint)] text-xs">
                  <Volume2 className="w-6 h-6 mb-2 opacity-50" />
                  Ешбір күнге дауыстық хабарлама тағайындалмаған
                </div>
              ) : (
                <div className="space-y-2">
                  {voiceDays.map(({ day, voiceUrl }) => {
                    const result = audioResults[day];
                    const status = result?.status;
                    return (
                      <div
                        key={day}
                        className="flex items-center gap-2 p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border)]"
                      >
                        <span className="w-7 flex-shrink-0 text-xs font-semibold text-[var(--accent)]">{day}</span>
                        <div className="flex-1 min-w-0">
                          <div className="text-xs text-[var(--text)] truncate">{voiceUrl}</div>
                          {result?.detail && (status === 'missing' || status === 'error') && (
                            <div className="text-[10px] text-rose-500 truncate">{result.detail}</div>
                          )}
                        </div>

                        {status === 'checking' && (
                          <Loader2 className="w-4 h-4 flex-shrink-0 animate-spin text-[var(--text-faint)]" />
                        )}
                        {status === 'ok' && (
                          <span className="flex items-center gap-1 flex-shrink-0 text-[10px] font-semibold text-emerald-600">
                            <CheckCircle2 className="w-4 h-4" /> Ашылады
                          </span>
                        )}
                        {(status === 'missing' || status === 'error') && (
                          <span className="flex items-center gap-1 flex-shrink-0 text-[10px] font-semibold text-rose-500">
                            <XCircle className="w-4 h-4" /> Ашылмайды
                          </span>
                        )}
                        {!status && (
                          <HelpCircle className="w-4 h-4 flex-shrink-0 text-[var(--text-faint)]" />
                        )}

                        {(status === 'missing' || status === 'error') && (
                          <button
                            onClick={() => {
                              setSelectedDay(day);
                              setActiveTab('content');
                            }}
                            className="flex-shrink-0 text-[10px] font-semibold text-[var(--accent)] underline underline-offset-2"
                          >
                            Түзету
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'checkup' && (
            <div>
              <p className="text-[11px] text-[var(--text-muted)] mb-3">
                30+ күннің әрқайсысы нақты не көрсететінін (атауы, мәтіні, дауыс хабары) тексереді —
                қолданба нақ осы деректерді қолданады, сондықтан мұнда «дұрыс» болса, серіктесіңде де дұрыс шығады.
              </p>

              <div
                className={`flex items-center gap-2 mb-3 px-3 py-2.5 rounded-xl border text-xs ${
                  checkupIssueCount > 0
                    ? 'border-rose-400/30 bg-rose-400/10 text-rose-500'
                    : 'border-emerald-400/30 bg-emerald-400/10 text-emerald-600'
                }`}
              >
                {checkupIssueCount > 0 ? (
                  <XCircle className="w-4 h-4 flex-shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                )}
                <span className="font-medium">
                  {checkupIssueCount > 0
                    ? `${checkupIssueCount} күнде мәселе табылды`
                    : `Барлық ${checkupRows.length} күн дұрыс толтырылған`}
                </span>
              </div>

              <button
                onClick={() => setCheckupOnlyIssues((v) => !v)}
                disabled={checkupIssueCount === 0}
                className="mb-3 text-[11px] font-medium text-[var(--accent)] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {checkupOnlyIssues ? 'Барлық күндерді көрсету' : 'Тек мәселелі күндерді көрсету'}
              </button>

              <div className="space-y-2">
                {visibleCheckupRows.map((row) => {
                  const isExpanded = expandedCheckupDay === row.day;
                  const hasIssue = row.issues.length > 0;
                  return (
                    <div
                      key={row.day}
                      className={`rounded-2xl border overflow-hidden ${
                        hasIssue
                          ? 'border-rose-400/40 bg-rose-400/5'
                          : 'border-[var(--border)] bg-[var(--bg-card)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedCheckupDay(isExpanded ? null : row.day)}
                        className="w-full flex items-center justify-between gap-2 p-2.5 text-left"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`w-6 h-6 flex-shrink-0 rounded-full text-[11px] font-bold flex items-center justify-center ${
                              hasIssue ? 'bg-rose-500/15 text-rose-500' : 'bg-[var(--accent)]/15 text-[var(--accent)]'
                            }`}
                          >
                            {row.day}
                          </span>
                          <span className="text-xs font-semibold text-[var(--text)] truncate">
                            {row.title || '(атауы жоқ)'}
                          </span>
                          {row.hasOverride && (
                            <span className="flex-shrink-0 text-[9px] uppercase tracking-wide text-[var(--accent-2)] font-semibold">
                              өзгертілген
                            </span>
                          )}
                        </div>
                        {hasIssue ? (
                          <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 text-rose-500" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0 text-emerald-500/70" />
                        )}
                      </button>

                      {isExpanded && (
                        <div className="px-2.5 pb-2.5 pt-0.5 border-t border-[var(--border)] space-y-2">
                          {hasIssue && (
                            <p className="text-[11px] text-rose-500 font-medium">{row.issues.join(', ')}</p>
                          )}
                          <p className="text-xs text-[var(--text)] italic leading-relaxed">
                            «{row.text || '—'}»
                          </p>
                          {row.hint && <p className="text-[11px] text-[var(--accent-2)]">{row.hint}</p>}
                          <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-faint)]">
                            <Volume2 className="w-3 h-3" />
                            {row.voiceUrl ? 'Дауыстық хабары бар' : 'Дауыстық хабары жоқ'}
                          </div>
                          <button
                            onClick={() => {
                              setActiveTab('content');
                              setSelectedDay(row.day);
                            }}
                            className="text-[10px] font-semibold text-[var(--accent)] underline underline-offset-2"
                          >
                            «Мазмұн» бөлімінен түзету
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'gallery' && (
            <Gallery currentUserName={getCurrentUser()?.name || 'Admin'} />
          )}

          {activeTab === 'bonus' && <AdminExtras />}

          {activeTab === 'extras' && (
            <div>
              <div className="flex items-center gap-1 mb-4 p-1 rounded-2xl bg-[var(--bg-soft)] border border-[var(--border)] text-xs">
                <button
                  onClick={() => setExtrasSubTab('dreams')}
                  className={`flex-1 py-1.5 rounded-xl font-medium transition flex items-center justify-center gap-1.5 ${
                    extrasSubTab === 'dreams' ? 'btn-gold font-bold shadow-sm' : 'text-[var(--text-muted)]'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Армандар
                </button>
                <button
                  onClick={() => setExtrasSubTab('capsules')}
                  className={`flex-1 py-1.5 rounded-xl font-medium transition flex items-center justify-center gap-1.5 ${
                    extrasSubTab === 'capsules' ? 'btn-gold font-bold shadow-sm' : 'text-[var(--text-muted)]'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5" />
                  Хат-капсулалар
                </button>
              </div>

              {extrasSubTab === 'dreams' ? (
                <DreamsModal
                  isOpen
                  embedded
                  onClose={() => {}}
                  currentUserName={getCurrentUser()?.name || 'Admin'}
                />
              ) : (
                <TimeCapsuleModal
                  isOpen
                  embedded
                  onClose={() => {}}
                  isAdmin
                  user={getCurrentUser()}
                  progress={partnerProgressForCapsule}
                />
              )}
            </div>
          )}

          {activeTab === 'story' && (
            <div className="space-y-5">
              <p className="text-[11px] text-[var(--text-muted)]">
                «Біздің тарихымыз» бөлімінің 9 кезеңінің әрқайсысының мәтінін және суретін осы
                жерден түзетесің. Кезеңдердің саны мен реті тұрақты — тек сөздер мен суреттер өзгереді.
              </p>

              {storyError && <p className="text-xs text-rose-500">{storyError}</p>}

              {/* --- Music ------------------------------------------------- */}
              <div className="p-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)]">
                <span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)] font-semibold mb-1.5 flex items-center gap-1.5">
                  <Music className="w-3 h-3" /> Фондық музыка
                </span>
                {storyStatus?.musicUrl ? (
                  <div className="flex items-center gap-2">
                    <audio src={storyStatus.musicUrl} controls className="flex-1 h-8" />
                    <button
                      onClick={handleRemoveMusic}
                      disabled={uploadingMusic}
                      className="flex-shrink-0 text-[10px] font-semibold text-rose-500 underline underline-offset-2 disabled:opacity-40"
                    >
                      Өшіру
                    </button>
                  </div>
                ) : (
                  <label className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-dashed border-[var(--accent)]/40 text-[var(--accent)] text-xs font-semibold cursor-pointer">
                    {uploadingMusic ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                    {uploadingMusic ? 'Жүктелуде…' : 'Музыка жүктеу (mp3, макс. 8МБ)'}
                    <input
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      disabled={uploadingMusic}
                      onChange={(e) => handleMusicChange(e.target.files?.[0] || null)}
                    />
                  </label>
                )}
              </div>

              {/* --- Answer status / reset ---------------------------------- */}
              <div className="p-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] flex items-center justify-between gap-2">
                <div className="text-xs">
                  <span className="font-semibold text-[var(--text)]">
                    {storyStatus?.answered ? 'Ол «Иә» деді 💚' : 'Ол әлі жауап берген жоқ'}
                  </span>
                  {storyStatus?.answered && storyStatus.dodgeCount > 0 && (
                    <p className="text-[var(--text-faint)] mt-0.5">
                      «Ойланып көрейін» {storyStatus.dodgeCount} рет басылды
                    </p>
                  )}
                </div>
                {storyStatus?.answered && (
                  resetStoryConfirming ? (
                    <button
                      onClick={handleResetStoryAnswer}
                      disabled={resettingStory}
                      className="flex-shrink-0 px-2.5 py-1.5 rounded-lg bg-rose-500 text-white text-[10px] font-bold disabled:opacity-60"
                    >
                      {resettingStory ? '…' : 'Растау'}
                    </button>
                  ) : (
                    <button
                      onClick={() => setResetStoryConfirming(true)}
                      className="flex-shrink-0 text-[10px] font-semibold text-rose-500 underline underline-offset-2"
                    >
                      Нөлдеу
                    </button>
                  )
                )}
              </div>

              {/* --- Stages -------------------------------------------------- */}
              {storyLoading ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="w-6 h-6 animate-spin text-[var(--accent)]" />
                </div>
              ) : (
                <div className="space-y-2">
                  {storyStages.map((stage) => {
                    const isExpanded = expandedStoryKey === stage.key;
                    return (
                      <div
                        key={stage.key}
                        className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => (isExpanded ? setExpandedStoryKey(null) : handleStartEditStory(stage))}
                          className="w-full flex items-center justify-between gap-2 p-2.5 text-left"
                        >
                          <span className="text-xs font-semibold text-[var(--text)] truncate">
                            {stage.title || `(${stage.key})`}
                          </span>
                          {stage.photoUrl && <ImageIcon className="w-3.5 h-3.5 flex-shrink-0 text-[var(--accent)]" />}
                        </button>

                        {isExpanded && (
                          <div className="px-2.5 pb-2.5 pt-0.5 border-t border-[var(--border)] space-y-2">
                            <input
                              value={storyDraftTitle}
                              onChange={(e) => setStoryDraftTitle(e.target.value)}
                              placeholder="Тақырып"
                              className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-soft)] px-3 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]/50"
                            />
                            <textarea
                              value={storyDraftText}
                              onChange={(e) => setStoryDraftText(e.target.value)}
                              rows={4}
                              placeholder="Мәтін"
                              className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-soft)] px-3 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]/50 resize-none"
                            />

                            <div className="flex items-center gap-2">
                              {stage.photoUrl ? (
                                <button
                                  onClick={() => handleRemoveStoryPhoto(stage.key)}
                                  disabled={uploadingPhotoKey === stage.key}
                                  className="text-[10px] font-semibold text-rose-500 underline underline-offset-2 disabled:opacity-40"
                                >
                                  Фотоны өшіру
                                </button>
                              ) : (
                                <label className="flex items-center gap-1 text-[10px] font-semibold text-[var(--accent)] cursor-pointer">
                                  {uploadingPhotoKey === stage.key ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Upload className="w-3 h-3" />
                                  )}
                                  Фото қосу
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    disabled={uploadingPhotoKey === stage.key}
                                    onChange={(e) => handleStoryPhotoChange(stage.key, e.target.files?.[0] || null)}
                                  />
                                </label>
                              )}
                            </div>

                            <button
                              onClick={() => handleSaveStoryStage(stage.key)}
                              disabled={savingStoryKey === stage.key}
                              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl btn-gold text-xs font-bold disabled:opacity-60"
                            >
                              {savingStoryKey === stage.key ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Save className="w-3.5 h-3.5" />
                              )}
                              Сақтау
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'invite' && (
            <div className="space-y-5">
              <p className="text-[11px] text-[var(--text-muted)]">
                Мұнда <strong>баратын жер нұсқаларын</strong> қосасың/өзгертесің/өшіресің.
                <strong> Қайсысына, қашан және нешеде</strong> баратынын серіктесің видеодағыдай
                «ИӘ» дегеннен кейін өзі таңдайды.
              </p>

              {/* --- Destination options list: full CRUD -------------------- */}
              <div>
                <span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)] font-semibold mb-1.5 block">
                  Баратын жер нұсқалары
                </span>

                {planOptionsError && <p className="text-xs text-rose-500 mb-2">{planOptionsError}</p>}

                {planOptionsLoading ? (
                  <div className="flex justify-center py-6">
                    <Loader2 className="w-5 h-5 animate-spin text-[var(--accent)]" />
                  </div>
                ) : (
                  <div className="space-y-1.5 mb-2.5">
                    {planOptions.length === 0 && (
                      <p className="text-xs text-[var(--text-faint)] italic py-2">
                        Әзірге нұсқа жоқ — төменнен біреуін қос.
                      </p>
                    )}
                    {planOptions.map((opt) => (
                      <div
                        key={opt.id}
                        className="flex items-center gap-2 p-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border)]"
                      >
                        {editingPlanId === opt.id ? (
                          <>
                            <input
                              value={editingPlanLabel}
                              onChange={(e) => setEditingPlanLabel(e.target.value.slice(0, 60))}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveEditPlanOption();
                              }}
                              autoFocus
                              className="flex-1 min-w-0 rounded-lg border border-[var(--border)] bg-[var(--bg-soft)] px-2 py-1 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]/50"
                            />
                            <button
                              onClick={handleSaveEditPlanOption}
                              disabled={savingPlanEdit || !editingPlanLabel.trim()}
                              className="flex-shrink-0 text-[10px] font-semibold text-emerald-600 disabled:opacity-40"
                            >
                              {savingPlanEdit ? '…' : 'Сақтау'}
                            </button>
                            <button
                              onClick={() => setEditingPlanId(null)}
                              className="flex-shrink-0 text-[10px] font-semibold text-[var(--text-faint)]"
                            >
                              Бас тарту
                            </button>
                          </>
                        ) : (
                          <>
                            <span className="flex-1 min-w-0 text-xs text-[var(--text)] truncate">{opt.label}</span>
                            <button
                              onClick={() => handleStartEditPlanOption(opt)}
                              className="flex-shrink-0 text-[10px] font-semibold text-[var(--accent)] underline underline-offset-2"
                            >
                              Түзету
                            </button>
                            <button
                              onClick={() => handleDeletePlanOption(opt.id)}
                              disabled={deletingPlanId === opt.id}
                              className="flex-shrink-0 text-[var(--text-faint)] hover:text-rose-500 disabled:opacity-40"
                              aria-label="Өшіру"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex gap-2">
                  <input
                    value={newPlanLabel}
                    onChange={(e) => setNewPlanLabel(e.target.value.slice(0, 60))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleAddPlanOption();
                    }}
                    placeholder="мыс. 🍜 Лапша орталығы"
                    className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-xs text-[var(--text)] placeholder:text-[var(--text-faint)] outline-none focus:border-[var(--accent)]/50"
                  />
                  <button
                    onClick={handleAddPlanOption}
                    disabled={addingPlan || !newPlanLabel.trim()}
                    className="px-3.5 py-2 rounded-xl btn-gold text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {addingPlan ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Қосу'}
                  </button>
                </div>
              </div>

              <div className="h-px bg-[var(--border)]" />

              {/* --- Access / invite itself: just a note --------------------- */}
              {inviteLoading ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="w-6 h-6 animate-spin text-[var(--accent)]" />
                </div>
              ) : (
                <>
                  {activeInvite && (
                    <div className="p-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] text-xs flex items-start justify-between gap-2">
                      <div>
                        <span className="font-semibold text-[var(--text)]">
                          {activeInvite.status === 'pending' ? 'Жауап күтілуде' : 'Қабылданды 💚'}
                        </span>
                        {activeInvite.status === 'pending' ? (
                          <p className="text-[var(--text-faint)] mt-0.5">
                            Ол әлі ешнәрсе таңдаған жоқ
                          </p>
                        ) : (
                          <p className="text-[var(--text-faint)] mt-0.5">
                            {activeInvite.day}, {activeInvite.time} — {activeInvite.planLabel}
                          </p>
                        )}
                      </div>
                      <button
                        onClick={handleCancelInvite}
                        disabled={inviteCancelling}
                        className="flex-shrink-0 text-[10px] font-semibold text-rose-500 underline underline-offset-2 disabled:opacity-50"
                      >
                        {inviteCancelling ? '…' : 'Болдырмау'}
                      </button>
                    </div>
                  )}

                  {inviteError && <p className="text-xs text-rose-500">{inviteError}</p>}
                  {inviteSent && (
                    <p className="text-xs text-emerald-600 flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" /> Сақталды!
                    </p>
                  )}

                  {activeInvite && activeInvite.status === 'accepted' ? (
                    <button
                      onClick={handleStartNewInvite}
                      className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-dashed border-[var(--accent)]/40 text-[var(--accent)] text-xs font-semibold"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Жаңа шақыру жіберу
                    </button>
                  ) : (
                    <div className="space-y-3">
                      <div>
                        <label className="text-[10px] uppercase tracking-wide text-[var(--text-faint)] mb-1 block">
                          Жеке хабарлама (хатқа қосылады)
                        </label>
                        <textarea
                          value={inviteNote}
                          onChange={(e) => setInviteNote(e.target.value.slice(0, 400))}
                          rows={3}
                          placeholder="Мен саған жақсы көңіл-күй, әзілдер және ең жақсы өзімді уәде етемін..."
                          className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-xs text-[var(--text)] placeholder:text-[var(--text-faint)] outline-none focus:border-[var(--accent)]/50 resize-none"
                        />
                      </div>

                      <button
                        onClick={activeInvite ? handleEditInvite : handleSendInvite}
                        disabled={inviteSending}
                        className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl btn-gold text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        {inviteSending ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        {inviteSending
                          ? 'Жіберілуде…'
                          : activeInvite
                          ? 'Өзгерістерді сақтау'
                          : 'Доступ беру'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
