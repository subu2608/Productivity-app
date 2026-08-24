import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { GoogleGenAI } from '@google/genai';
import { 
  getLocalDateString, 
  getLocalTimeString, 
  getUserTimezone 
} from '../lib/dateUtils';

interface HabitItem {
  id?: string;
  title: string;
  emoji?: string;
  habit_type: 'checkbox' | 'time_focused';
  time_to_focus?: string;
  target_duration_mins?: number;
  logged_duration_mins?: number;
  is_completed_today?: boolean;
}

interface DynamicAffirmation {
  quote: string;
  author: string;
  achievement: string;
  category: string;
}

interface HabitAuditReport {
  generation_time_str: string;
  generation_duration_sec: number;
  alignment_score: number;
  status_headline: string;
  focus_engine_diagnostic: string;
  sleep_recovery_status: string;
  screen_hygiene_analysis: string;
  actionable_directive: string;
}

const EMOJI_PALETTE = [
  '⚡', '🧘', '📚', '🏋️', '💧', '🏃', '🥗', '💻', '✍️', '🧠', 
  '💪', '😴', '🎯', '🔥', '📈', '🎨', '🚴', '🍏', '🎧', '🌅',
  '📖', '🚀', '🥊', '🧗', '🍎', '☕', '🥑', '🍳', '🚶', '🧘‍♂️',
  '⚙️', '📝', '📌', '⏰', '🔋', '🏆', '🥇', '🌟', '🛡️', '🎯'
];

const DEFAULT_AFFIRMATION: DynamicAffirmation = {
  quote: "We are what we repeatedly do. Excellence, then, is not an act, but a habit.",
  author: "Will Durant (Summarizing Aristotle)",
  achievement: "Pulitzer Prize-winning philosopher & historian who authored The Story of Civilization.",
  category: "Architect of Excellence"
};

const callGeminiWithRetry = async <T,>(
  apiCall: () => Promise<T>,
  retries = 2,
  delay = 1000
): Promise<T> => {
  try {
    return await apiCall();
  } catch (error: any) {
    const isQuotaError =
      error?.status === 429 ||
      error?.message?.includes('429') ||
      error?.message?.includes('RESOURCE_EXHAUSTED');

    if (retries > 0 && isQuotaError) {
      await new Promise((res) => setTimeout(res, delay));
      return callGeminiWithRetry(apiCall, retries - 1, delay * 2);
    }
    throw error;
  }
};

const formatTo12Hour = (time24?: string): string => {
  if (!time24) return '';
  const [hStr, mStr] = time24.split(':');
  let h = parseInt(hStr, 10);
  if (isNaN(h)) return time24;
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${String(h).padStart(2, '0')}:${mStr} ${ampm}`;
};

const getProgressMilestoneTier = (loggedMins: number, targetMins: number) => {
  if (targetMins <= 0) return { label: 'Unassigned', style: 'text-slate-500', barColor: 'bg-slate-300', badgeStyle: 'bg-slate-100 text-slate-700 border-slate-200', pct: 0 };
  
  const pct = Math.round((loggedMins / targetMins) * 100);

  if (pct > 100) {
    return {
      label: `💥 Overdrive (${pct}%)`,
      style: 'text-purple-900 font-bold',
      barColor: 'bg-gradient-to-r from-emerald-500 via-indigo-600 to-purple-600 animate-pulse',
      badgeStyle: 'bg-purple-100 text-purple-950 border-purple-300 font-bold',
      pct,
    };
  } else if (pct === 100) {
    return {
      label: '🏆 Apex Mastery (100%)',
      style: 'text-emerald-800 font-bold',
      barColor: 'bg-emerald-600',
      badgeStyle: 'bg-emerald-100 text-emerald-900 border-emerald-300 font-bold',
      pct,
    };
  } else if (pct >= 67) {
    return {
      label: `🚀 Peak Velocity (${loggedMins}/${targetMins}m)`,
      style: 'text-indigo-800 font-semibold',
      barColor: 'bg-indigo-600',
      badgeStyle: 'bg-indigo-100 text-indigo-900 border-indigo-300 font-semibold',
      pct,
    };
  } else if (pct >= 34) {
    return {
      label: `🔥 Deep Flow (${loggedMins}/${targetMins}m)`,
      style: 'text-amber-800 font-semibold',
      barColor: 'bg-amber-500',
      badgeStyle: 'bg-amber-100 text-amber-900 border-amber-300 font-semibold',
      pct,
    };
  } else if (pct > 0) {
    return {
      label: `⚡ Spark (${loggedMins}/${targetMins}m)`,
      style: 'text-sky-800 font-semibold',
      barColor: 'bg-sky-500',
      badgeStyle: 'bg-sky-100 text-sky-900 border-sky-300 font-semibold',
      pct,
    };
  } else {
    return {
      label: '🌱 Seed (0%)',
      style: 'text-slate-500 font-medium',
      barColor: 'bg-slate-300',
      badgeStyle: 'bg-slate-100 text-slate-600 border-slate-200',
      pct: 0,
    };
  }
};

export function HabitChallengeTab({ userId }: { userId: string; displayName?: string }) {
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateString());

  // Dynamic AI Mindset Affirmation
  const [affirmation, setAffirmation] = useState<DynamicAffirmation>(DEFAULT_AFFIRMATION);
  const [isLoadingAffirmation, setIsLoadingAffirmation] = useState<boolean>(false);

  // Sleep, Screen & Journal Log State
  const [sleepHours, setSleepHours] = useState<string>('');
  const [screenTimeHours, setScreenTimeHours] = useState<string>('');
  const [journalNote, setJournalNote] = useState<string>('');
  const [isLogSaved, setIsLogSaved] = useState<boolean>(false);
  const [isEditingLog, setIsEditingLog] = useState<boolean>(false);

  // Accordion Expansion States (ALL CLOSED BY DEFAULT)
  const [isAiReportExpanded, setIsAiReportExpanded] = useState<boolean>(false);
  const [isFocusHubExpanded, setIsFocusHubExpanded] = useState<boolean>(false);
  const [isHabitsListExpanded, setIsHabitsListExpanded] = useState<boolean>(false);
  const [showWhyHowSection, setShowWhyHowSection] = useState<boolean>(false);

  // AI Habit Feedback State & Stopwatch
  const [aiHabitReport, setAiHabitReport] = useState<HabitAuditReport | null>(null);
  const [isGeneratingAudit, setIsGeneratingAudit] = useState<boolean>(false);
  const [auditSeconds, setAuditSeconds] = useState<number>(0);
  const [reportCompletedSecs, setReportCompletedSecs] = useState<number | null>(null);

  // Habits State
  const [habits, setHabits] = useState<HabitItem[]>([]);
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [editingHabit, setEditingHabit] = useState<HabitItem | null>(null);

  // Centralized Logger Box State
  const [selectedHabitForLogger, setSelectedHabitForLogger] = useState<string>('');
  const [manualDurationInput, setManualDurationInput] = useState<string>('');
  const [durationUnit, setDurationUnit] = useState<'m' | 'h'>('m');

  // Dual-Mode Timer: Stopwatch & Countdown
  const [timerMode, setTimerMode] = useState<'stopwatch' | 'countdown'>('stopwatch');
  const [stopwatchSeconds, setStopwatchSeconds] = useState<number>(0);
  const [isStopwatchRunning, setIsStopwatchRunning] = useState<boolean>(false);

  const [countdownMinutesSetting, setCountdownMinutesSetting] = useState<number>(25);
  const [countdownRemainingSeconds, setCountdownRemainingSeconds] = useState<number>(25 * 60);
  const [isCountdownRunning, setIsCountdownRunning] = useState<boolean>(false);
  const countdownInitialSecsRef = useRef<number>(25 * 60);

  // Single-Habit Micro-Strategy State
  const [aiHabitDiagnostics, setAiHabitDiagnostics] = useState<string | null>(null);
  const [isDiagnosingHabit, setIsDiagnosingHabit] = useState<boolean>(false);

  // Form Fields
  const [habitEmoji, setHabitEmoji] = useState('⚡');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [habitTitle, setHabitTitle] = useState('');
  const [habitType, setHabitType] = useState<'checkbox' | 'time_focused'>('checkbox');
  const [timeToFocus, setTimeToFocus] = useState('');
  const [targetDurationMins, setTargetDurationMins] = useState<string>('');

  const getApiKey = () => {
    return (
      (import.meta as any).env?.VITE_GEMINI_API_KEY ||
      (import.meta as any).env?.GEMINI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      ''
    );
  };

  // Stopwatch interval
  useEffect(() => {
    let interval: any = null;
    if (isStopwatchRunning) {
      interval = setInterval(() => setStopwatchSeconds((prev) => prev + 1), 1000);
    } else {
      clearInterval(interval);
    }
    return () => clearInterval(interval);
  }, [isStopwatchRunning]);

  // Countdown interval
  useEffect(() => {
    let interval: any = null;
    if (isCountdownRunning) {
      interval = setInterval(() => {
        setCountdownRemainingSeconds((prev) => {
          if (prev <= 1) {
            clearInterval(interval);
            setIsCountdownRunning(false);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      clearInterval(interval);
    }
    return () => clearInterval(interval);
  }, [isCountdownRunning]);

  // Report Generator Stopwatch
  useEffect(() => {
    let interval: any = null;
    if (isGeneratingAudit) {
      interval = setInterval(() => setAuditSeconds((s) => s + 1), 1000);
    } else {
      setAuditSeconds(0);
      clearInterval(interval);
    }
    return () => clearInterval(interval);
  }, [isGeneratingAudit]);

  useEffect(() => {
    fetchOrGenerateDailyAffirmation(selectedDate);
    fetchDailyLogForDate(selectedDate);
    fetchHabitsForDate(selectedDate);
    loadCachedHabitReport(selectedDate);
  }, [selectedDate, userId]);

  // DYNAMIC AI MINDSET AFFIRMATION
  const fetchOrGenerateDailyAffirmation = async (dateStr: string) => {
    const cacheKey = `zeno_ai_affirmation_v2_${dateStr}`;
    const cached = localStorage.getItem(cacheKey);

    if (cached) {
      try {
        setAffirmation(JSON.parse(cached));
        return;
      } catch (e) {}
    }

    setIsLoadingAffirmation(true);
    try {
      const apiKey = getApiKey();
      if (!apiKey) {
        setAffirmation(DEFAULT_AFFIRMATION);
        setIsLoadingAffirmation(false);
        return;
      }

      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Generate a high-impact daily mindset quote for ${dateStr} from a recognized world-class figure (historian, scientist, stoic philosopher, athlete, or innovator).

Return ONLY a JSON object:
{
  "quote": "Direct quote text without unnecessary fluff",
  "author": "Full Name of Author / Figure",
  "achievement": "1 short crisp sentence summarizing their historical or modern achievement",
  "category": "Theme Title (e.g. Relentless Focus, Stoic Mastery, Creative Drive)"
}`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({ model: 'gemini-3.5-flash', contents: prompt })
      );

      let cleanText = response.text || '';
      cleanText = cleanText.replace(/```json/g, '').replace(/```/g, '').trim();
      const jsonMatch = cleanText.match(/\{[\s\S]*\}/);

      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        const item: DynamicAffirmation = {
          quote: parsed.quote || DEFAULT_AFFIRMATION.quote,
          author: parsed.author || DEFAULT_AFFIRMATION.author,
          achievement: parsed.achievement || DEFAULT_AFFIRMATION.achievement,
          category: parsed.category || DEFAULT_AFFIRMATION.category,
        };
        setAffirmation(item);
        localStorage.setItem(cacheKey, JSON.stringify(item));
      } else {
        setAffirmation(DEFAULT_AFFIRMATION);
      }
    } catch (err) {
      setAffirmation(DEFAULT_AFFIRMATION);
    } finally {
      setIsLoadingAffirmation(false);
    }
  };

  const loadCachedHabitReport = (dateStr: string) => {
    const cached = localStorage.getItem(`zeno_habit_report_${userId}_${dateStr}`);
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        setAiHabitReport(parsed);
        setReportCompletedSecs(parsed.generation_duration_sec || null);
      } catch (e) {}
    } else {
      setAiHabitReport(null);
    }
  };

  const fetchDailyLogForDate = async (dateStr: string) => {
    setIsEditingLog(false);
    const { data } = await supabase
      .from('daily_logs')
      .select('*')
      .eq('user_id', userId)
      .eq('log_date', dateStr)
      .maybeSingle();

    if (data) {
      setSleepHours(data.sleep_hours ? String(data.sleep_hours) : '');
      setScreenTimeHours(data.screen_time_hours ? String(data.screen_time_hours) : '');
      setJournalNote(data.journal_note || '');
      setIsLogSaved(
        (data.sleep_hours > 0 || data.screen_time_hours > 0 || (data.journal_note && data.journal_note.trim().length > 0))
      );
    } else {
      setSleepHours('');
      setScreenTimeHours('');
      setJournalNote('');
      setIsLogSaved(false);
    }
  };

  const sortHabits = (habitList: HabitItem[]) => {
    return [...habitList].sort((a, b) => {
      const timeA = a.time_to_focus;
      const timeB = b.time_to_focus;

      if (timeA && timeB) return timeA.localeCompare(timeB);
      if (timeA && !timeB) return -1;
      if (!timeA && timeB) return 1;

      return a.title.localeCompare(b.title);
    });
  };

  const fetchHabitsForDate = async (dateStr: string) => {
    const { data: baseHabits } = await supabase
      .from('habits')
      .select('*')
      .eq('user_id', userId);

    if (!baseHabits) return;

    const { data: logData } = await supabase
      .from('habit_logs')
      .select('*')
      .eq('user_id', userId)
      .eq('log_date', dateStr);

    const logMap = new Map((logData || []).map((l) => [l.habit_id, l]));

    const mergedHabits: HabitItem[] = baseHabits.map((h) => {
      const log = logMap.get(h.id);
      return {
        id: h.id,
        title: h.title,
        emoji: h.emoji || '⚡',
        habit_type: h.habit_type || 'checkbox',
        time_to_focus: h.time_to_focus || '',
        target_duration_mins: h.target_duration_mins || 0,
        logged_duration_mins: log ? (log.logged_duration_mins || 0) : 0,
        is_completed_today: log ? (log.is_completed || false) : false,
      };
    });

    const sorted = sortHabits(mergedHabits);
    setHabits(sorted);
  };

  // HOLISTIC AI HABIT AUDIT
  const handleGenerateHabitReport = async () => {
    setIsGeneratingAudit(true);
    const startTime = Date.now();

    try {
      const apiKey = getApiKey();
      if (!apiKey) {
        alert('API Key Missing: Please check your environment configuration.');
        setIsGeneratingAudit(false);
        return;
      }

      const currentTimeLocal = formatTo12Hour(getLocalTimeString());
      const ai = new GoogleGenAI({ apiKey });

      const completedCount = habits.filter((h) => h.is_completed_today).length;

      const prompt = `You are an elite behavioral psychologist and high-performance cognitive coach analyzing daily habit execution, sleep, screen time, and focus data.

USER HABIT & LIFESTYLE STATUS:
- Local Time: ${currentTimeLocal} (${getUserTimezone()})
- Log Date: ${selectedDate}
- 16-Hour Productivity Engine: ${totalFocusedHoursLogged} hrs logged / 16.0 hrs (${engineTier.pct}%) [Tier: ${engineTier.label}]
- Sleep Duration: ${sleepHours ? `${sleepHours} hrs` : 'Not logged yet'}
- Screen Time: ${screenTimeHours ? `${screenTimeHours} hrs` : 'Not logged yet'}
- Journal Reflection: "${journalNote || 'No notes logged today'}"
- Completed Non-Negotiables: ${completedCount} of ${habits.length} habits completed
- Time Slot Habit Breakdown: ${timeSlotHabits.map((h) => `${h.title}: ${h.logged_duration_mins || 0}/${h.target_duration_mins || 0}m`).join('; ') || 'None'}

TASK:
Provide an expert, motivating, and actionable performance review for their mental clarity, habit momentum, and deep work focus.

Return ONLY a valid JSON object matching:
{
  "alignment_score": integer (0 to 100 representing cognitive discipline),
  "status_headline": "Short punchy status headline",
  "focus_engine_diagnostic": "2 concise sentences evaluating deep work focus minutes and productivity engine execution.",
  "sleep_recovery_status": "2 concise sentences analyzing sleep duration (${sleepHours || '0'}h) and its impact on cognitive energy.",
  "screen_hygiene_analysis": "2 concise sentences analyzing screen time (${screenTimeHours || '0'}h) and mental distractions.",
  "actionable_directive": "1 immediate, high-priority habit trigger or evening wind-down directive."
}`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({ model: 'gemini-3.5-flash', contents: prompt })
      );

      const elapsedSec = parseFloat(((Date.now() - startTime) / 1000).toFixed(1));
      let cleanText = response.text || '';
      cleanText = cleanText.replace(/```json/g, '').replace(/```/g, '').trim();

      const jsonMatch = cleanText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        const report: HabitAuditReport = {
          generation_time_str: currentTimeLocal,
          generation_duration_sec: elapsedSec,
          alignment_score: Math.min(100, Math.max(0, parseInt(parsed.alignment_score, 10) || 85)),
          status_headline: parsed.status_headline || 'Habit Discipline & Momentum Verified',
          focus_engine_diagnostic: parsed.focus_engine_diagnostic || 'Focus execution is tracking steadily against daily targets.',
          sleep_recovery_status: parsed.sleep_recovery_status || 'Sleep duration supports healthy cognitive recovery.',
          screen_hygiene_analysis: parsed.screen_hygiene_analysis || 'Screen hygiene maintains good attention bandwidth.',
          actionable_directive: parsed.actionable_directive || 'Execute your next planned non-negotiable focus block.',
        };

        setAiHabitReport(report);
        setReportCompletedSecs(elapsedSec);
        localStorage.setItem(`zeno_habit_report_${userId}_${selectedDate}`, JSON.stringify(report));
      }
    } catch (err) {
      console.error('Habit AI report error:', err);
    } finally {
      setIsGeneratingAudit(false);
    }
  };

  const runAiHabitDiagnostics = async (habit: HabitItem) => {
    if (!habit.id) return;

    const cachedDiag = localStorage.getItem(`zeno_micro_strategy_${habit.id}`);
    if (cachedDiag) {
      setAiHabitDiagnostics(cachedDiag);
      return;
    }

    setIsDiagnosingHabit(true);

    try {
      const apiKey = getApiKey();
      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Analyze habit "${habit.title}". Suggest a scaled-down 2-minute "Micro-Habit Strategy" to build momentum when consistency drops. Format in 2 concise sentences.`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({ model: 'gemini-3.5-flash', contents: prompt })
      );

      const strategyText = response.text || 'Scale down the initial trigger to just 2 minutes daily to reduce friction.';
      setAiHabitDiagnostics(strategyText);
      localStorage.setItem(`zeno_micro_strategy_${habit.id}`, strategyText);
    } catch (err) {
      setAiHabitDiagnostics('Focus on starting small: execute for just 2 minutes to break entry friction.');
    } finally {
      setIsDiagnosingHabit(false);
    }
  };

  // MANUAL LOGGING (SUPPORTS BOTH MINS AND HOURS)
  const handleSaveLoggerManualMins = async () => {
    if (!selectedHabitForLogger) {
      alert('Please select a target non-negotiable from the dropdown first.');
      return;
    }

    const habit = habits.find((h) => h.id === selectedHabitForLogger);
    if (!habit || !habit.id) return;

    const val = parseFloat(manualDurationInput);
    if (isNaN(val) || val <= 0) return;

    const addedMins = durationUnit === 'h' ? Math.round(val * 60) : Math.round(val);
    const newTotal = (habit.logged_duration_mins || 0) + addedMins;
    const target = habit.target_duration_mins || 0;
    const isNowCompleted = target > 0 ? newTotal >= target : newTotal > 0;

    const payload = {
      user_id: userId,
      habit_id: habit.id,
      log_date: selectedDate,
      logged_duration_mins: newTotal,
      is_completed: isNowCompleted,
    };

    await supabase.from('habit_logs').upsert(payload, { onConflict: 'user_id,habit_id,log_date' });
    setManualDurationInput('');
    setSelectedHabitForLogger('');
    fetchHabitsForDate(selectedDate);
  };

  // STOPWATCH SAVE
  const handleSaveStopwatchTimer = async () => {
    if (!selectedHabitForLogger) {
      alert('Please select a target non-negotiable from the dropdown first.');
      return;
    }

    const habit = habits.find((h) => h.id === selectedHabitForLogger);
    if (!habit || !habit.id) return;

    const additionalMins = Math.max(1, Math.round(stopwatchSeconds / 60));
    const newTotal = (habit.logged_duration_mins || 0) + additionalMins;
    const target = habit.target_duration_mins || 0;
    const isNowCompleted = target > 0 ? newTotal >= target : true;

    const payload = {
      user_id: userId,
      habit_id: habit.id,
      log_date: selectedDate,
      logged_duration_mins: newTotal,
      is_completed: isNowCompleted,
    };

    await supabase.from('habit_logs').upsert(payload, { onConflict: 'user_id,habit_id,log_date' });
    setIsStopwatchRunning(false);
    setStopwatchSeconds(0);
    setSelectedHabitForLogger('');
    fetchHabitsForDate(selectedDate);
  };

  // COUNTDOWN SAVE / LOG COMPLETED SESSION
  const handleSaveCountdownTimer = async () => {
    if (!selectedHabitForLogger) {
      alert('Please select a target non-negotiable from the dropdown first.');
      return;
    }

    const habit = habits.find((h) => h.id === selectedHabitForLogger);
    if (!habit || !habit.id) return;

    const elapsedSeconds = countdownInitialSecsRef.current - countdownRemainingSeconds;
    const additionalMins = Math.max(1, Math.round(elapsedSeconds / 60));

    const newTotal = (habit.logged_duration_mins || 0) + additionalMins;
    const target = habit.target_duration_mins || 0;
    const isNowCompleted = target > 0 ? newTotal >= target : true;

    const payload = {
      user_id: userId,
      habit_id: habit.id,
      log_date: selectedDate,
      logged_duration_mins: newTotal,
      is_completed: isNowCompleted,
    };

    await supabase.from('habit_logs').upsert(payload, { onConflict: 'user_id,habit_id,log_date' });
    setIsCountdownRunning(false);
    setCountdownRemainingSeconds(countdownMinutesSetting * 60);
    countdownInitialSecsRef.current = countdownMinutesSetting * 60;
    setSelectedHabitForLogger('');
    fetchHabitsForDate(selectedDate);
  };

  const handleResetCountdownTimer = () => {
    setIsCountdownRunning(false);
    setCountdownRemainingSeconds(countdownMinutesSetting * 60);
    countdownInitialSecsRef.current = countdownMinutesSetting * 60;
  };

  const handleSetCountdownPreset = (mins: number) => {
    setIsCountdownRunning(false);
    setCountdownMinutesSetting(mins);
    setCountdownRemainingSeconds(mins * 60);
    countdownInitialSecsRef.current = mins * 60;
  };

  const handleResetLoggerMins = async () => {
    if (!selectedHabitForLogger) {
      alert('Please select a target non-negotiable from the dropdown first.');
      return;
    }

    const habit = habits.find((h) => h.id === selectedHabitForLogger);
    if (!habit || !habit.id) return;

    const payload = {
      user_id: userId,
      habit_id: habit.id,
      log_date: selectedDate,
      logged_duration_mins: 0,
      is_completed: false,
    };

    await supabase.from('habit_logs').upsert(payload, { onConflict: 'user_id,habit_id,log_date' });
    fetchHabitsForDate(selectedDate);
  };

  const saveDailyLog = async () => {
    const payload = {
      user_id: userId,
      log_date: selectedDate,
      sleep_hours: sleepHours === '' ? 0 : parseFloat(sleepHours),
      screen_time_hours: screenTimeHours === '' ? 0 : parseFloat(screenTimeHours),
      journal_note: journalNote.trim(),
    };

    const { error } = await supabase
      .from('daily_logs')
      .upsert(payload, { onConflict: 'user_id,log_date' });

    if (!error) {
      setIsLogSaved(true);
      setIsEditingLog(false);
    } else {
      alert(`Error saving daily log: ${error.message}`);
    }
  };

  const handleSaveHabit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!habitTitle.trim()) return;

    const habitPayload = {
      user_id: userId,
      title: habitTitle.trim(),
      emoji: habitEmoji || '⚡',
      habit_type: habitType,
      time_to_focus: timeToFocus || null,
      target_duration_mins: targetDurationMins ? parseInt(targetDurationMins, 10) : 0,
    };

    if (editingHabit?.id) {
      await supabase.from('habits').update(habitPayload).eq('id', editingHabit.id);
    } else {
      await supabase.from('habits').insert(habitPayload);
    }

    resetHabitForm();
    fetchHabitsForDate(selectedDate);
  };

  const resetHabitForm = () => {
    setHabitEmoji('⚡');
    setHabitTitle('');
    setHabitType('checkbox');
    setTimeToFocus('');
    setTargetDurationMins('');
    setEditingHabit(null);
    setShowAddModal(false);
    setShowEmojiPicker(false);
  };

  const openEditModal = (habit: HabitItem) => {
    setEditingHabit(habit);
    setHabitEmoji(habit.emoji || '⚡');
    setHabitTitle(habit.title);
    setHabitType(habit.habit_type || 'checkbox');
    setTimeToFocus(habit.time_to_focus || '');
    setTargetDurationMins(habit.target_duration_mins ? String(habit.target_duration_mins) : '');
    setShowAddModal(true);
  };

  const handleDeleteHabit = async (id: string) => {
    if (!window.confirm('Delete this non-negotiable habit?')) return;
    await supabase.from('habits').delete().eq('id', id);
    fetchHabitsForDate(selectedDate);
  };

  const toggleHabitCompletion = async (habit: HabitItem) => {
    if (!habit.id) return;
    const updatedStatus = !habit.is_completed_today;

    const payload = {
      user_id: userId,
      habit_id: habit.id,
      log_date: selectedDate,
      is_completed: updatedStatus,
      logged_duration_mins: habit.logged_duration_mins || 0,
    };

    await supabase.from('habit_logs').upsert(payload, { onConflict: 'user_id,habit_id,log_date' });
    fetchHabitsForDate(selectedDate);
  };

  const formatTimer = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    if (h > 0) {
      return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const totalFocusedMinsLogged = habits.reduce((acc, h) => acc + (h.logged_duration_mins || 0), 0);
  const totalFocusedHoursLogged = parseFloat((totalFocusedMinsLogged / 60).toFixed(1));
  const engineTier = getProgressMilestoneTier(totalFocusedMinsLogged, 16 * 60);

  const timeSlotHabits = habits.filter((h) => h.habit_type === 'time_focused');
  const markCompletedHabits = habits.filter((h) => h.habit_type === 'checkbox');

  return (
    <div className="space-y-4 sm:space-y-6">
      
      {/* 1. DYNAMIC AI MINDSET AFFIRMATION BANNER */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-2">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
          <span className="text-xl shrink-0">✨</span>
          <span className="text-xs sm:text-sm font-bold uppercase tracking-wider text-emerald-700 leading-snug">
            Daily Mindset Affirmation — {isLoadingAffirmation ? 'Synthesizing Wisdom...' : affirmation.category}
          </span>
        </div>

        <div className="space-y-1.5 pt-0.5">
          {isLoadingAffirmation ? (
            <div className="animate-pulse space-y-2 py-1">
              <div className="h-4 bg-slate-200 rounded-md w-3/4"></div>
              <div className="h-3 bg-slate-100 rounded-md w-1/2"></div>
            </div>
          ) : (
            <>
              <p className="text-xs sm:text-sm font-semibold text-slate-900 leading-relaxed italic">
                "{affirmation.quote}"
              </p>

              <div className="text-[11px] text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <span className="font-bold text-slate-900">— {affirmation.author}</span>
                <span className="text-slate-500 font-medium sm:text-right">{affirmation.achievement}</span>
              </div>
            </>
          )}
        </div>
      </div>

      {/* 2. GLOBAL ACTIVE DATE SELECTOR */}
      <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-slate-900">📅 Active Log Date:</span>
          <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
            {selectedDate}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-slate-600 shrink-0">Select Date:</label>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="w-full sm:w-auto px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 cursor-pointer"
          />
        </div>
      </div>

      {/* 3. 16-HOUR PRODUCTIVITY ENGINE */}
      <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">16-Hour Productivity Engine</h2>
            <p className="text-xs text-slate-500">Overall daily focus progression measured against peak 16.0-hour window.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1 sm:pt-0">
            <span className={`text-[11px] sm:text-xs font-semibold uppercase tracking-wider px-2.5 py-1 rounded-lg border ${engineTier.badgeStyle}`}>
              {engineTier.label}
            </span>
            <span className="text-xs sm:text-sm font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-xl border border-emerald-200">
              {totalFocusedHoursLogged} / 16.0 hrs ({engineTier.pct}%)
            </span>
          </div>
        </div>

        <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
          <div
            className={`h-full transition-all duration-500 rounded-full ${engineTier.barColor}`}
            style={{ width: `${Math.min(100, engineTier.pct)}%` }}
          />
        </div>

        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
            📌 Focus Milestone Progression Framework
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 text-[10px] sm:text-[11px] font-semibold text-center">
            <div className="p-2 bg-slate-100 border border-slate-200 rounded-lg text-slate-600 flex items-center justify-center">
              🌱 Seed (0%)
            </div>
            <div className="p-2 bg-sky-50 border border-sky-200 rounded-lg text-sky-900 flex items-center justify-center">
              ⚡ Spark (1-33%)
            </div>
            <div className="p-2 bg-amber-50 border border-amber-200 rounded-lg text-amber-900 flex items-center justify-center">
              🔥 Deep Flow (34-66%)
            </div>
            <div className="p-2 bg-indigo-50 border border-indigo-200 rounded-lg text-indigo-900 flex items-center justify-center">
              🚀 Velocity (67-99%)
            </div>
            <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-900 flex items-center justify-center">
              🏆 Apex (100%)
            </div>
            <div className="p-2 bg-purple-100 border border-purple-300 text-purple-950 font-bold rounded-lg flex items-center justify-center">
              💥 Overdrive (&gt;100%)
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 1: AI SUGGESTIONS & FEEDBACK (CLOSED BY DEFAULT) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div
          onClick={() => setIsAiReportExpanded(!isAiReportExpanded)}
          className="p-3.5 sm:p-4 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-all select-none border-b border-slate-100"
        >
          <div className="flex items-center gap-2">
            <svg
              className={`w-4 h-4 text-slate-500 transition-transform duration-200 ${isAiReportExpanded ? 'rotate-0 text-emerald-700' : '-rotate-90'}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
            </svg>
            <span className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-1.5">
              <span>🤖</span>
              <span>AI Suggestions & Feedback</span>
            </span>
          </div>

          {reportCompletedSecs !== null && (
            <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
              ⚡ Generated in {reportCompletedSecs}s
            </span>
          )}
        </div>

        {isAiReportExpanded && (
          <div className="p-3.5 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="font-medium">🎯 Daily Focus Engine:</span>
                <span className="font-semibold text-slate-800">{totalFocusedHoursLogged} / 16.0 hrs</span>
                <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                  {engineTier.label}
                </span>
              </div>

              <button
                type="button"
                onClick={handleGenerateHabitReport}
                disabled={isGeneratingAudit}
                className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                {isGeneratingAudit ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Analyzing ({auditSeconds}s)...</span>
                  </>
                ) : (
                  <span>⚡ {aiHabitReport ? 'Refresh AI Report' : 'Generate AI Report'}</span>
                )}
              </button>
            </div>

            {aiHabitReport ? (
              <div className="p-4 bg-slate-50/80 border border-slate-200/90 rounded-2xl space-y-3.5 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 bg-emerald-100 text-emerald-900 font-bold rounded-xl flex items-center justify-center text-xs shadow-2xs">
                      {aiHabitReport.alignment_score}%
                    </span>
                    <div>
                      <span className="text-xs sm:text-sm font-bold text-slate-900 block">{aiHabitReport.status_headline}</span>
                      <span className="text-[10px] font-medium text-emerald-800">
                        🕒 Generated at {aiHabitReport.generation_time_str} • Generated in {aiHabitReport.generation_duration_sec}s
                      </span>
                    </div>
                  </div>

                  <span className="text-[10px] font-semibold bg-emerald-100/70 text-emerald-900 border border-emerald-200 px-2.5 py-1 rounded-lg self-start sm:self-auto uppercase tracking-wide">
                    Behavioral Synthesis
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <div className="p-3.5 bg-white border border-slate-200 border-l-4 border-l-emerald-500 rounded-xl space-y-1 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 block">
                      1. Deep Work & Focus Engine
                    </span>
                    <p className="text-xs text-slate-700 leading-relaxed font-normal">
                      {aiHabitReport.focus_engine_diagnostic}
                    </p>
                  </div>

                  <div className="p-3.5 bg-white border border-slate-200 border-l-4 border-l-indigo-500 rounded-xl space-y-1 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-800 block">
                      2. Sleep & Cognitive Energy
                    </span>
                    <p className="text-xs text-slate-700 leading-relaxed font-normal">
                      {aiHabitReport.sleep_recovery_status}
                    </p>
                  </div>

                  <div className="p-3.5 bg-white border border-slate-200 border-l-4 border-l-teal-500 rounded-xl space-y-1 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-teal-800 block">
                      3. Digital Hygiene & Attention
                    </span>
                    <p className="text-xs text-slate-700 leading-relaxed font-normal">
                      {aiHabitReport.screen_hygiene_analysis}
                    </p>
                  </div>

                  <div className="p-3.5 bg-white border border-slate-200 border-l-4 border-l-amber-500 rounded-xl space-y-1 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 block">
                      4. Actionable Directive
                    </span>
                    <p className="text-xs text-slate-700 leading-relaxed font-normal">
                      {aiHabitReport.actionable_directive}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-center space-y-1">
                <p className="text-xs font-semibold text-slate-800">No habit diagnostic report generated yet for today.</p>
                <p className="text-[11px] text-slate-500">Tap "Generate AI Report" above to review focus output, digital hygiene, and behavioral directives.</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* SECTION 2: HABIT FOCUS HUB & DAILY LOG */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div
          onClick={() => setIsFocusHubExpanded(!isFocusHubExpanded)}
          className="p-3.5 sm:p-4 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-all select-none border-b border-slate-100"
        >
          <div className="flex items-center gap-2">
            <svg
              className={`w-4 h-4 text-slate-500 transition-transform duration-200 ${isFocusHubExpanded ? 'rotate-0 text-emerald-700' : '-rotate-90'}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
            </svg>
            <span className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-1.5">
              <span>⏱️</span>
              <span>Habit Focus Hub & Daily Log</span>
            </span>
          </div>

          {isLogSaved && !isEditingLog && (
            <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
              ✓ Log Saved
            </span>
          )}
        </div>

        {isFocusHubExpanded && (
          <div className="p-3.5 sm:p-5 space-y-5 animate-fadeIn">
            {timeSlotHabits.length > 0 ? (
              <div className="space-y-3.5">
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    🎯 Select Target Non-Negotiable
                  </label>
                  <select
                    value={selectedHabitForLogger}
                    onChange={(e) => {
                      setSelectedHabitForLogger(e.target.value);
                      setIsStopwatchRunning(false);
                      setIsCountdownRunning(false);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer shadow-2xs"
                  >
                    <option value="">-- Choose a Non-Negotiable to Log --</option>
                    {timeSlotHabits.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.emoji || '⚡'} {h.title} — Logged: {h.logged_duration_mins || 0} / {h.target_duration_mins || 0}m
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {/* STOPWATCH & COUNTDOWN TIMER */}
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3 flex flex-col justify-between">
                    <div className="flex items-center justify-between border-b border-slate-200/80 pb-1.5">
                      <div className="flex items-center gap-1 bg-white p-0.5 rounded-lg border border-slate-200">
                        <button
                          type="button"
                          onClick={() => {
                            setTimerMode('stopwatch');
                            setIsCountdownRunning(false);
                          }}
                          className={`px-2 py-0.5 text-[10px] font-bold rounded cursor-pointer ${
                            timerMode === 'stopwatch' ? 'bg-slate-900 text-white shadow-2xs' : 'text-slate-600'
                          }`}
                        >
                          ⏱️ Stopwatch
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTimerMode('countdown');
                            setIsStopwatchRunning(false);
                          }}
                          className={`px-2 py-0.5 text-[10px] font-bold rounded cursor-pointer ${
                            timerMode === 'countdown' ? 'bg-slate-900 text-white shadow-2xs' : 'text-slate-600'
                          }`}
                        >
                          ⏳ Countdown
                        </button>
                      </div>

                      <span className="text-[9px] font-semibold text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded">
                        {timerMode === 'stopwatch'
                          ? isStopwatchRunning ? 'Running' : 'Idle'
                          : isCountdownRunning ? 'Counting Down' : 'Set'}
                      </span>
                    </div>

                    {timerMode === 'countdown' && (
                      <div className="flex flex-wrap items-center justify-center gap-1.5 pt-0.5">
                        {[15, 25, 45, 60, 90].map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => handleSetCountdownPreset(m)}
                            className={`px-2 py-0.5 text-[10px] font-semibold rounded-md border cursor-pointer ${
                              countdownMinutesSetting === m && !isCountdownRunning
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-white text-slate-700 border-slate-300 hover:border-emerald-400'
                            }`}
                          >
                            {m}m
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="text-center py-1">
                      <span className="font-mono text-3xl sm:text-4xl font-black text-slate-900 tracking-wider">
                        {timerMode === 'stopwatch'
                          ? formatTimer(stopwatchSeconds)
                          : formatTimer(countdownRemainingSeconds)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 pt-1 border-t border-slate-200/60">
                      {timerMode === 'stopwatch' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              if (!selectedHabitForLogger && !isStopwatchRunning) {
                                alert('Please select a target non-negotiable from the dropdown first.');
                                return;
                              }
                              setIsStopwatchRunning(!isStopwatchRunning);
                            }}
                            className={`flex-1 py-2 text-xs font-semibold rounded-xl transition-all cursor-pointer shadow-2xs ${
                              isStopwatchRunning
                                ? 'bg-amber-500 text-white hover:bg-amber-600'
                                : 'bg-emerald-600 text-white hover:bg-emerald-700'
                            }`}
                          >
                            {isStopwatchRunning ? 'Pause' : '▶ Start'}
                          </button>

                          {stopwatchSeconds > 0 && (
                            <button
                              type="button"
                              onClick={handleSaveStopwatchTimer}
                              className="px-3 py-2 text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 rounded-xl cursor-pointer shadow-2xs"
                            >
                              💾 Save
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setIsStopwatchRunning(false);
                              setStopwatchSeconds(0);
                            }}
                            className="px-2.5 py-2 text-xs font-medium text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl cursor-pointer transition-all"
                          >
                            Reset
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              if (!selectedHabitForLogger && !isCountdownRunning) {
                                alert('Please select a target non-negotiable from the dropdown first.');
                                return;
                              }
                              setIsCountdownRunning(!isCountdownRunning);
                            }}
                            className={`flex-1 py-2 text-xs font-semibold rounded-xl transition-all cursor-pointer shadow-2xs ${
                              isCountdownRunning
                                ? 'bg-amber-500 text-white hover:bg-amber-600'
                                : 'bg-emerald-600 text-white hover:bg-emerald-700'
                            }`}
                          >
                            {isCountdownRunning ? 'Pause' : '▶ Start Pomodoro'}
                          </button>

                          {(countdownInitialSecsRef.current - countdownRemainingSeconds) > 10 && (
                            <button
                              type="button"
                              onClick={handleSaveCountdownTimer}
                              className="px-3 py-2 text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 rounded-xl cursor-pointer shadow-2xs"
                            >
                              💾 Log
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={handleResetCountdownTimer}
                            className="px-2.5 py-2 text-xs font-medium text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl cursor-pointer transition-all"
                          >
                            Stop
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* MANUAL DURATION LOGGING (M / H TOGGLE) */}
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3 flex flex-col justify-between">
                    <div className="flex items-center justify-between border-b border-slate-200/80 pb-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        ✍️ Manual Duration Logging
                      </span>
                      <button
                        type="button"
                        onClick={handleResetLoggerMins}
                        className="text-[9px] font-semibold text-rose-600 hover:text-rose-800 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded cursor-pointer transition-all"
                      >
                        Reset Log (0m)
                      </button>
                    </div>

                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[9px] font-bold text-slate-400">Presets:</span>
                        {[15, 30, 45, 60, 90, 120].map((val) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => {
                              setManualDurationInput(String(val));
                              setDurationUnit('m');
                            }}
                            className="px-2 py-0.5 text-[10px] font-semibold bg-white hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 border border-slate-300 rounded-lg cursor-pointer transition-all"
                          >
                            +{val}m
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          placeholder={durationUnit === 'h' ? 'Hours (e.g. 1.5)' : 'Minutes (e.g. 45)'}
                          value={manualDurationInput}
                          onChange={(e) => setManualDurationInput(e.target.value)}
                          className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                        />

                        <div className="flex items-center bg-white border border-slate-300 rounded-xl p-0.5">
                          <button
                            type="button"
                            onClick={() => setDurationUnit('m')}
                            className={`px-2 py-1 text-[11px] font-bold rounded-lg cursor-pointer ${
                              durationUnit === 'm' ? 'bg-emerald-600 text-white shadow-2xs' : 'text-slate-600'
                            }`}
                          >
                            M
                          </button>
                          <button
                            type="button"
                            onClick={() => setDurationUnit('h')}
                            className={`px-2 py-1 text-[11px] font-bold rounded-lg cursor-pointer ${
                              durationUnit === 'h' ? 'bg-emerald-600 text-white shadow-2xs' : 'text-slate-600'
                            }`}
                          >
                            H
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={handleSaveLoggerManualMins}
                          className="px-3.5 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl cursor-pointer shadow-2xs transition-all shrink-0"
                        >
                          + Log
                        </button>
                      </div>
                    </div>

                    <p className="text-[9px] text-slate-400 italic">
                      Updates non-negotiable status and milestone progression instantly.
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400 text-center py-2">
                No time slot non-negotiables added. Add one below to track focus sessions.
              </p>
            )}

            {/* DAILY SLEEP, SCREEN & JOURNAL */}
            <div className="border-t border-slate-200/80 pt-4 space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  📊 Daily Sleep, Screen & Reflection
                </span>
                {isLogSaved && !isEditingLog && (
                  <button
                    type="button"
                    onClick={() => setIsEditingLog(true)}
                    className="px-2.5 py-1 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl cursor-pointer transition-all shadow-2xs"
                  >
                    Edit Log
                  </button>
                )}
              </div>

              {isLogSaved && !isEditingLog ? (
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Sleep Duration</span>
                      <span className="text-base sm:text-lg font-bold text-slate-900">{sleepHours || '0'} hrs</span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Screen Time</span>
                      <span className="text-base sm:text-lg font-bold text-slate-900">{screenTimeHours || '0'} hrs</span>
                    </div>
                  </div>

                  {journalNote && (
                    <div className="pt-2 border-t border-slate-200/80">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                        ✍️ Comments & Reflection
                      </span>
                      <p className="text-xs font-normal text-slate-800 whitespace-pre-wrap leading-relaxed bg-white p-2.5 rounded-xl border border-slate-200">
                        {journalNote}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                        Sleep Duration (Hours)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        placeholder="e.g. 7.5"
                        value={sleepHours}
                        onChange={(e) => setSleepHours(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                        Screen Time (Hours)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        placeholder="e.g. 4.0"
                        value={screenTimeHours}
                        onChange={(e) => setScreenTimeHours(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600">
                        ✍️ Reflection Notes
                      </label>
                      <span className="text-[9px] text-slate-400">
                        {journalNote.length}/10,000
                      </span>
                    </div>
                    <textarea
                      rows={3}
                      maxLength={10000}
                      placeholder="Wins, obstacles, energy, or mindset takeaways..."
                      value={journalNote}
                      onChange={(e) => setJournalNote(e.target.value)}
                      className="w-full p-2.5 rounded-xl border border-slate-300 text-xs text-slate-900 outline-none focus:border-emerald-600 resize-y bg-white"
                    />
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    {isEditingLog && (
                      <button
                        type="button"
                        onClick={() => setIsEditingLog(false)}
                        className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={saveDailyLog}
                      className="px-4 py-2 bg-slate-900 hover:bg-black text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer"
                    >
                      {isEditingLog ? 'Update Daily Log' : `Save Daily Log`}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* SECTION 3: DAILY NON-NEGOTIABLES */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div
          onClick={() => setIsHabitsListExpanded(!isHabitsListExpanded)}
          className="p-3.5 sm:p-4 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-all select-none"
        >
          <div className="flex items-center gap-2">
            <svg
              className={`w-4 h-4 text-slate-500 transition-transform duration-200 ${isHabitsListExpanded ? 'rotate-0 text-emerald-700' : '-rotate-90'}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
            </svg>
            <span className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-1.5">
              <span>📋</span>
              <span>Daily Non-Negotiables</span>
            </span>
            <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200">
              {habits.length} Habits
            </span>
          </div>
        </div>

        {isHabitsListExpanded && (
          <div className="p-3.5 sm:p-5 pt-0 space-y-5 border-t border-slate-100 animate-fadeIn">
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => {
                  resetHabitForm();
                  setShowAddModal(true);
                }}
                className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl transition-all cursor-pointer shadow-xs"
              >
                + Add Habit
              </button>
            </div>

            {aiHabitDiagnostics && (
              <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-xs text-indigo-900 font-medium flex items-center justify-between">
                <span>💡 <strong>AI Strategy:</strong> {aiHabitDiagnostics}</span>
                <button
                  type="button"
                  onClick={() => setAiHabitDiagnostics(null)}
                  className="text-indigo-600 font-bold ml-2 cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}

            {/* TIME SLOT NON-NEGOTIABLES */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 border-b border-slate-100 pb-1.5">
                <span className="text-sm">⏱️</span>
                <span className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  Time Slot Non-Negotiables ({timeSlotHabits.length})
                </span>
              </div>

              {timeSlotHabits.length > 0 ? (
                <div className="space-y-2.5">
                  {timeSlotHabits.map((habit) => {
                    const target = habit.target_duration_mins || 0;
                    const logged = habit.logged_duration_mins || 0;
                    const tier = getProgressMilestoneTier(logged, target);

                    return (
                      <div
                        key={habit.id}
                        className={`p-3.5 rounded-2xl border transition-all space-y-2.5 ${
                          habit.is_completed_today ? 'bg-emerald-50/40 border-emerald-200' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <span className="text-2xl shrink-0 mt-0.5">{habit.emoji || '⚡'}</span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={`text-xs sm:text-sm font-bold truncate ${
                                  habit.is_completed_today ? 'line-through text-slate-400' : 'text-slate-900'
                                }`}>
                                  {habit.title}
                                </span>
                                {habit.is_completed_today && (
                                  <span className="text-[9px] font-bold bg-emerald-600 text-white px-1.5 py-0.5 rounded">
                                    Done ✓
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                {habit.time_to_focus && (
                                  <span className="text-[10px] font-medium text-slate-700 bg-slate-200/80 px-2 py-0.5 rounded-md">
                                    🕒 {formatTo12Hour(habit.time_to_focus)}
                                  </span>
                                )}
                                <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-100/90 px-2 py-0.5 rounded-md">
                                  {logged} / {target} mins
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 self-start sm:self-auto">
                            <button
                              type="button"
                              onClick={() => runAiHabitDiagnostics(habit)}
                              disabled={isDiagnosingHabit}
                              className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2.5 py-1 rounded-lg cursor-pointer transition-all"
                            >
                              Strategy
                            </button>

                            <button
                              type="button"
                              onClick={() => openEditModal(habit)}
                              className="text-xs font-medium text-slate-600 hover:text-slate-900 px-2.5 py-1 hover:bg-slate-200/60 rounded-lg cursor-pointer transition-all"
                            >
                              Edit
                            </button>

                            <button
                              type="button"
                              onClick={() => habit.id && handleDeleteHabit(habit.id)}
                              className="text-xs font-medium text-rose-600 hover:text-rose-800 hover:bg-rose-50 px-2.5 py-1 rounded-lg cursor-pointer transition-all"
                            >
                              Delete
                            </button>
                          </div>
                        </div>

                        {target > 0 && (
                          <div className="space-y-1 pt-1.5 border-t border-slate-200/60">
                            <div className="flex items-center justify-between text-[10px]">
                              <span className={tier.style}>
                                {tier.label}
                              </span>
                              <span className="font-semibold text-slate-600">{tier.pct}%</span>
                            </div>

                            <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                              <div
                                className={`h-full transition-all duration-500 rounded-full ${tier.barColor}`}
                                style={{ width: `${Math.min(100, tier.pct)}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-slate-400 py-2 text-center">No time slot non-negotiables added.</p>
              )}
            </div>

            {/* CHECKBOX NON-NEGOTIABLES */}
            <div className="space-y-2.5 pt-2 border-t border-slate-100">
              <div className="flex items-center gap-1.5 border-b border-slate-100 pb-1.5">
                <span className="text-sm">✅</span>
                <span className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  Standard Habits ({markCompletedHabits.length})
                </span>
              </div>

              {markCompletedHabits.length > 0 ? (
                <div className="space-y-2">
                  {markCompletedHabits.map((habit) => (
                    <div
                      key={habit.id}
                      className={`p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-2.5 ${
                        habit.is_completed_today ? 'bg-emerald-50/40 border-emerald-200' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span className="text-xl shrink-0">{habit.emoji || '⚡'}</span>
                        <span className={`text-xs sm:text-sm font-bold truncate ${
                          habit.is_completed_today ? 'line-through text-slate-400' : 'text-slate-900'
                        }`}>
                          {habit.title}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleHabitCompletion(habit)}
                          className={`px-3 py-1 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer ${
                            habit.is_completed_today
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'bg-white border-slate-300 text-slate-700 hover:border-emerald-500'
                          }`}
                        >
                          {habit.is_completed_today ? 'Done ✓' : 'Complete'}
                        </button>

                        <button
                          type="button"
                          onClick={() => openEditModal(habit)}
                          className="text-xs font-medium text-slate-600 hover:text-slate-900 px-2 py-1 cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => habit.id && handleDeleteHabit(habit.id)}
                          className="text-xs font-medium text-rose-600 hover:text-rose-800 hover:bg-rose-50 px-2 py-1 rounded-lg cursor-pointer transition-all"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400 py-2 text-center">No standard non-negotiables added.</p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* SECTION 4: UNDERSTAND THE PROTOCOL */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div
          onClick={() => setShowWhyHowSection(!showWhyHowSection)}
          className="flex items-center justify-between gap-3 cursor-pointer select-none"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="text-lg shrink-0">💡</span>
            <h3 className="text-xs sm:text-sm font-semibold text-slate-800 leading-snug">
              Understand the Habit Protocol: Why It Matters & How to Win
            </h3>
          </div>
          <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-xl border border-emerald-200 shrink-0 whitespace-nowrap">
            {showWhyHowSection ? 'Hide Guide ▲' : 'Read Guide ▼'}
          </span>
        </div>

        {showWhyHowSection && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 block">
                1. Step 1: Execute Time Blocks
              </span>
              <p className="text-xs text-slate-600 font-normal leading-relaxed">
                Log focus durations in the <strong>Habit Focus Hub</strong> using the Stopwatch or Countdown Pomodoro timer. Track deep execution against the 16-hour productivity engine.
              </p>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-800 block">
                2. Step 2: Micro-Habit Strategies
              </span>
              <p className="text-xs text-slate-600 font-normal leading-relaxed">
                If motivation dips, tap <strong>Strategy</strong> on any habit to generate a scaled-down 2-minute actionable trigger.
              </p>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-800 block">
                3. The 'Why': Compound Identity
              </span>
              <p className="text-xs text-slate-600 font-normal leading-relaxed">
                Consistent habits reinforce your identity standards. Pairing daily reflection with sleep and screen tracking guarantees clear cognitive performance.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* MODAL: ADD / EDIT HABIT DETAILS */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-slate-900 border-b border-slate-100 pb-2">
              {editingHabit ? 'Edit Non-Negotiable' : 'Add Non-Negotiable'}
            </h3>

            <form onSubmit={handleSaveHabit} className="space-y-3">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Habit Title & Emoji *
                </label>
                
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                    className="text-xl p-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 transition-all cursor-pointer shrink-0"
                  >
                    {habitEmoji}
                  </button>

                  <input
                    type="text"
                    required
                    placeholder="e.g. Wisdom Intake / Deep Work"
                    value={habitTitle}
                    onChange={(e) => setHabitTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                  />
                </div>

                {showEmojiPicker && (
                  <div className="mt-2 p-2 bg-slate-50 border border-slate-200 rounded-xl grid grid-cols-6 gap-1.5 max-h-36 overflow-y-auto">
                    {EMOJI_PALETTE.map((emoji) => (
                      <button
                        type="button"
                        key={emoji}
                        onClick={() => {
                          setHabitEmoji(emoji);
                          setShowEmojiPicker(false);
                        }}
                        className={`text-lg p-1 rounded-lg transition-all text-center cursor-pointer ${
                          habitEmoji === emoji ? 'bg-emerald-100 border border-emerald-400' : 'hover:bg-white'
                        }`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Completion Mode *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setHabitType('time_focused')}
                    className={`py-1.5 px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                      habitType === 'time_focused'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800 font-bold'
                        : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    Time Slot
                  </button>
                  <button
                    type="button"
                    onClick={() => setHabitType('checkbox')}
                    className={`py-1.5 px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                      habitType === 'checkbox'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800 font-bold'
                        : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    Checkbox
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Time Slot Schedule (Optional)
                </label>
                <input
                  type="time"
                  value={timeToFocus}
                  onChange={(e) => setTimeToFocus(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              {habitType === 'time_focused' && (
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Target Focus Duration (Mins)
                  </label>
                  <input
                    type="number"
                    placeholder="e.g. 60"
                    value={targetDurationMins}
                    onChange={(e) => setTargetDurationMins(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={resetHabitForm}
                  className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer"
                >
                  Save Habit
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}

export default HabitChallengeTab;