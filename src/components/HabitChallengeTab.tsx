import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { GoogleGenAI } from '@google/genai';
import { getLocalDateString } from '../lib/dateUtils';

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

const DAILY_AFFIRMATIONS = [
  { quote: "I am relentless in the pursuit of my vision. Obstacles are merely fuel for my discipline.", category: "Unstoppable Drive" },
  { quote: "Consistency in small daily execution compounds into life-altering transformation.", category: "Compound Growth" },
  { quote: "My focus is protected, my mind is clear, and my standards are non-negotiable.", category: "Mental Mastery" },
  { quote: "I do not wait for motivation. I cultivate momentum through decisive daily action.", category: "Action Orientation" },
  { quote: "Every habit executed today is a vote for the master craftsman I am becoming.", category: "Identity Reinforcement" },
  { quote: "I control my effort, my reactions, and my persistence. Victory is inevitable.", category: "Stoic Sovereignty" },
  { quote: "Discipline is freedom. By conquering my schedule, I conquer my destiny.", category: "Self-Mastery" },
  { quote: "High performance is not an accident—it is the result of focused intention and daily habit.", category: "Excellence Engine" },
  { quote: "I show up with intensity, focus with clarity, and finish what I start.", category: "Relentless Execution" },
  { quote: "My habits define my trajectory. Today, I build a foundation of absolute excellence.", category: "Trajectory Control" },
  { quote: "I thrive in challenge and honor my non-negotiables without standard excuses.", category: "Zero Compromise" },
  { quote: "One focused hour beats ten unfocused hours. Today, I enter deep execution.", category: "Deep Focus" }
];

const EMOJI_PALETTE = [
  '⚡', '🧘', '📚', '🏋️', '💧', '🏃', '🥗', '💻', '✍️', '🧠', 
  '💪', '😴', '🎯', '🔥', '📈', '🎨', '🚴', '🍏', '🎧', '🌅',
  '📖', '🚀', '🥊', '🧗', '🍎', '☕', '🥑', '🍳', '🚶', '🧘‍♂️',
  '⚙️', '📝', '📌', '⏰', '🔋', '🏆', '🥇', '🌟', '🛡️', '🎯'
];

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

const getDailyAffirmationForDate = (dateStr: string) => {
  let hash = 0;
  for (let i = 0; i < dateStr.length; i++) {
    hash = dateStr.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % DAILY_AFFIRMATIONS.length;
  return DAILY_AFFIRMATIONS[index];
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
      label: '🌱 Seed (Pending)',
      style: 'text-slate-500 font-medium',
      barColor: 'bg-slate-300',
      badgeStyle: 'bg-slate-100 text-slate-600 border-slate-200',
      pct: 0,
    };
  }
};

export function HabitChallengeTab({ userId }: { userId: string; displayName?: string }) {
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateString());

  // Sleep, Screen & Journal Log State
  const [sleepHours, setSleepHours] = useState<string>('');
  const [screenTimeHours, setScreenTimeHours] = useState<string>('');
  const [journalNote, setJournalNote] = useState<string>('');
  const [isLogSaved, setIsLogSaved] = useState<boolean>(false);
  const [isEditingLog, setIsEditingLog] = useState<boolean>(false);

  // Accordion Expansion States (Closed by Default)
  const [isFocusHubExpanded, setIsFocusHubExpanded] = useState<boolean>(false);
  const [isHabitsListExpanded, setIsHabitsListExpanded] = useState<boolean>(false);
  const [showWhyHowSection, setShowWhyHowSection] = useState<boolean>(false);

  // Habits State
  const [habits, setHabits] = useState<HabitItem[]>([]);
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [editingHabit, setEditingHabit] = useState<HabitItem | null>(null);

  // Dedicated Centralized Logger Box State (BLANK BY DEFAULT)
  const [selectedHabitForLogger, setSelectedHabitForLogger] = useState<string>('');
  const [manualMinsLoggerInput, setManualMinsLoggerInput] = useState<string>('');

  // AI Diagnostics State with Local Caching
  const [aiHabitDiagnostics, setAiHabitDiagnostics] = useState<string | null>(null);
  const [isDiagnosingHabit, setIsDiagnosingHabit] = useState<boolean>(false);

  // Form Fields
  const [habitEmoji, setHabitEmoji] = useState('⚡');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [habitTitle, setHabitTitle] = useState('');
  const [habitType, setHabitType] = useState<'checkbox' | 'time_focused'>('checkbox');
  const [timeToFocus, setTimeToFocus] = useState('');
  const [targetDurationMins, setTargetDurationMins] = useState<string>('');

  // Stopwatch State
  const [timerSeconds, setTimerSeconds] = useState<number>(0);
  const [isTimerRunning, setIsTimerRunning] = useState<boolean>(false);

  const getApiKey = () => {
    return (
      (import.meta as any).env?.VITE_GEMINI_API_KEY ||
      (import.meta as any).env?.GEMINI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      ''
    );
  };

  const todaysAffirmation = getDailyAffirmationForDate(selectedDate);

  useEffect(() => {
    fetchDailyLogForDate(selectedDate);
    fetchHabitsForDate(selectedDate);
  }, [selectedDate, userId]);

  useEffect(() => {
    let interval: any = null;
    if (isTimerRunning) {
      interval = setInterval(() => setTimerSeconds((prev) => prev + 1), 1000);
    } else {
      clearInterval(interval);
    }
    return () => clearInterval(interval);
  }, [isTimerRunning]);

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
        ai.models.generateContent({
          model: 'gemini-3.5-flash',
          contents: prompt,
        })
      );

      const strategyText = response.text || 'Scale down the initial trigger to just 2 minutes daily to reduce friction.';
      setAiHabitDiagnostics(strategyText);
      localStorage.setItem(`zeno_micro_strategy_${habit.id}`, strategyText);
    } catch (err) {
      console.error('Diagnostics error:', err);
      setAiHabitDiagnostics('Focus on starting small: execute for just 2 minutes to break entry friction.');
    } finally {
      setIsDiagnosingHabit(false);
    }
  };

  const handleSaveLoggerManualMins = async () => {
    if (!selectedHabitForLogger) {
      alert('Please select a target non-negotiable from the dropdown first.');
      return;
    }

    const habit = habits.find((h) => h.id === selectedHabitForLogger);
    if (!habit || !habit.id) return;

    const addedMins = parseInt(manualMinsLoggerInput, 10);
    if (isNaN(addedMins) || addedMins <= 0) return;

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
    setManualMinsLoggerInput('');
    setSelectedHabitForLogger('');
    fetchHabitsForDate(selectedDate);
  };

  const handleSaveLoggerTimer = async () => {
    if (!selectedHabitForLogger) {
      alert('Please select a target non-negotiable from the dropdown first.');
      return;
    }

    const habit = habits.find((h) => h.id === selectedHabitForLogger);
    if (!habit || !habit.id) return;

    const additionalMins = Math.round(timerSeconds / 60) || 1;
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
    setIsTimerRunning(false);
    setTimerSeconds(0);
    setSelectedHabitForLogger('');
    fetchHabitsForDate(selectedDate);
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
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const totalFocusedMinsLogged = habits.reduce((acc, h) => acc + (h.logged_duration_mins || 0), 0);
  const totalFocusedHoursLogged = parseFloat((totalFocusedMinsLogged / 60).toFixed(1));
  const engineTier = getProgressMilestoneTier(totalFocusedMinsLogged, 16 * 60);

  const timeSlotHabits = habits.filter((h) => h.habit_type === 'time_focused');
  const markCompletedHabits = habits.filter((h) => h.habit_type === 'checkbox');

  return (
    <div className="space-y-4 sm:space-y-6">
      
      {/* 1. DAILY MINDSET AFFIRMATION BANNER (FULL DETAILS FIT, NO DATE BADGE) */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-2">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
          <span className="text-xl shrink-0">✨</span>
          <span className="text-xs sm:text-sm font-bold uppercase tracking-wider text-emerald-700 leading-snug">
            Daily Mindset Affirmation — {todaysAffirmation.category}
          </span>
        </div>
        <p className="text-xs sm:text-sm font-medium text-slate-800 leading-relaxed italic">
          "{todaysAffirmation.quote}"
        </p>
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

      {/* 3. 16-HOUR PRODUCTIVITY ENGINE (CLEAN RESPONSIVE GRID ALIGNMENTS) */}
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
            <div className="p-2 bg-purple-100 border border-purple-300 text-purple-950 font-bold rounded-lg col-span-2 sm:col-span-1 md:col-span-1 flex items-center justify-center">
              💥 Overdrive (&gt;100%)
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 1: HABIT FOCUS HUB & DAILY LOG (CLOSED BY DEFAULT, UNSET TARGET DROPDOWN) */}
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
                      if (isTimerRunning) {
                        setIsTimerRunning(false);
                        setTimerSeconds(0);
                      }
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
                  {/* LIVE FOCUS STOPWATCH BOX */}
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3 flex flex-col justify-between">
                    <div className="flex items-center justify-between border-b border-slate-200/80 pb-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        ⏱️ Live Focus Stopwatch
                      </span>
                      <span className="text-[9px] font-semibold text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded">
                        {isTimerRunning ? 'Active' : 'Idle'}
                      </span>
                    </div>

                    <div className="text-center py-1">
                      <span className="font-mono text-2xl sm:text-3xl font-bold text-slate-900 tracking-wider">
                        {formatTimer(timerSeconds)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 pt-1 border-t border-slate-200/60">
                      <button
                        type="button"
                        onClick={() => {
                          if (!selectedHabitForLogger && !isTimerRunning) {
                            alert('Please select a target non-negotiable from the dropdown first.');
                            return;
                          }
                          setIsTimerRunning(!isTimerRunning);
                        }}
                        className={`flex-1 py-2 text-xs font-semibold rounded-xl transition-all cursor-pointer shadow-2xs ${
                          isTimerRunning
                            ? 'bg-amber-500 text-white hover:bg-amber-600'
                            : 'bg-emerald-600 text-white hover:bg-emerald-700'
                        }`}
                      >
                        {isTimerRunning ? 'Pause' : '▶ Start'}
                      </button>

                      {timerSeconds > 0 && (
                        <button
                          type="button"
                          onClick={handleSaveLoggerTimer}
                          className="px-3 py-2 text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 rounded-xl cursor-pointer shadow-2xs"
                        >
                          💾 Save
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setIsTimerRunning(false);
                          setTimerSeconds(0);
                        }}
                        className="px-2.5 py-2 text-xs font-medium text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl cursor-pointer transition-all"
                      >
                        Reset
                      </button>
                    </div>
                  </div>

                  {/* MANUAL DURATION LOGGING */}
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
                        {[15, 30, 60, 90, 120].map((mins) => (
                          <button
                            key={mins}
                            type="button"
                            onClick={() => setManualMinsLoggerInput(String(mins))}
                            className="px-2 py-0.5 text-[10px] font-semibold bg-white hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 border border-slate-300 rounded-lg cursor-pointer transition-all"
                          >
                            +{mins}m
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <div className="relative flex-1">
                          <input
                            type="number"
                            min="1"
                            placeholder="Minutes"
                            value={manualMinsLoggerInput}
                            onChange={(e) => setManualMinsLoggerInput(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                          />
                          <span className="absolute right-2.5 top-1.5 text-[10px] text-slate-400">m</span>
                        </div>

                        <button
                          type="button"
                          onClick={handleSaveLoggerManualMins}
                          className="px-3.5 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl cursor-pointer shadow-2xs transition-all shrink-0"
                        >
                          + Log
                        </button>
                      </div>
                    </div>

                    <p className="text-[9px] text-slate-400 italic">
                      Updates habit progress bar & milestone tier immediately.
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

      {/* SECTION 2: DAILY NON-NEGOTIABLES (CLEAN CARDS & EXPLICIT DELETE BUTTONS) */}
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
                        className={`p-3 rounded-xl border transition-all space-y-2.5 ${
                          habit.is_completed_today ? 'bg-emerald-50/40 border-emerald-200' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <span className="text-xl shrink-0 mt-0.5">{habit.emoji || '⚡'}</span>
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
                                  <span className="text-[10px] font-medium text-slate-700 bg-slate-200/80 px-2 py-0.5 rounded">
                                    🕒 {formatTo12Hour(habit.time_to_focus)}
                                  </span>
                                )}
                                <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-100/90 px-2 py-0.5 rounded">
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
                              className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-lg cursor-pointer hover:bg-indigo-100 transition-all"
                            >
                              Strategy
                            </button>

                            <button
                              type="button"
                              onClick={() => openEditModal(habit)}
                              className="text-xs font-medium text-slate-600 hover:text-slate-900 px-2 py-1 hover:bg-slate-100 rounded-lg cursor-pointer"
                            >
                              Edit
                            </button>

                            <button
                              type="button"
                              onClick={() => habit.id && handleDeleteHabit(habit.id)}
                              className="text-xs font-medium text-rose-500 hover:text-rose-700 hover:bg-rose-50 px-2 py-1 rounded-lg cursor-pointer transition-all"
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
                      className={`p-3 rounded-xl border transition-all flex items-center justify-between gap-2.5 ${
                        habit.is_completed_today ? 'bg-emerald-50/40 border-emerald-200' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span className="text-lg shrink-0">{habit.emoji || '⚡'}</span>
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
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer ${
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
                          className="text-xs font-medium text-slate-600 hover:text-slate-900 px-1.5 py-1 cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => habit.id && handleDeleteHabit(habit.id)}
                          className="text-xs font-medium text-rose-500 hover:text-rose-700 hover:bg-rose-50 px-1.5 py-1 rounded-lg cursor-pointer transition-all"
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

      {/* SECTION 3: UNDERSTAND THE PROTOCOL */}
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
                Log focus durations in the <strong>Habit Focus Hub</strong>. Track deep execution against the 16-hour productivity engine to cultivate momentum.
              </p>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-800 block">
                2. Step 2: Micro-Habit Strategies
              </span>
              <p className="text-xs text-slate-600 font-normal leading-relaxed">
                If motivation dips, tap <strong>Strategy</strong> to scale down your initial entry barrier to a 2-minute actionable trigger.
              </p>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-800 block">
                3. The 'Why': Compound Identity
              </span>
              <p className="text-xs text-slate-600 font-normal leading-relaxed">
                Consistent habits reinforce your standards. Pairing daily reflection with sleep and screen tracking guarantees clear cognitive performance.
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