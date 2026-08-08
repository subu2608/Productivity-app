import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { GoogleGenAI } from '@google/genai';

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

// Universal Progress Milestone Tier Evaluator (>100% OVERDRIVE TIER SUPPORT)
const getProgressMilestoneTier = (loggedMins: number, targetMins: number) => {
  if (targetMins <= 0) return { label: 'Unassigned', style: 'text-slate-500', barColor: 'bg-slate-300', badgeStyle: 'bg-slate-100 text-slate-700 border-slate-200', pct: 0 };
  
  const pct = Math.round((loggedMins / targetMins) * 100);

  if (pct > 100) {
    return {
      label: `💥 Overdrive Execution (${pct}%)`,
      style: 'text-purple-900 font-black',
      barColor: 'bg-gradient-to-r from-emerald-500 via-indigo-600 to-purple-600 animate-pulse',
      badgeStyle: 'bg-purple-100 text-purple-950 border-purple-300 font-black ring-1 ring-purple-400',
      pct,
    };
  } else if (pct === 100) {
    return {
      label: '🏆 Apex Mastery (100% Target Met)',
      style: 'text-emerald-800 font-black',
      barColor: 'bg-emerald-600',
      badgeStyle: 'bg-emerald-100 text-emerald-900 border-emerald-300 font-black',
      pct,
    };
  } else if (pct >= 67) {
    return {
      label: `🚀 Peak Velocity (${loggedMins}/${targetMins} mins)`,
      style: 'text-indigo-800 font-bold',
      barColor: 'bg-indigo-600',
      badgeStyle: 'bg-indigo-100 text-indigo-900 border-indigo-300 font-bold',
      pct,
    };
  } else if (pct >= 34) {
    return {
      label: `🔥 Deep Flow Mode (${loggedMins}/${targetMins} mins)`,
      style: 'text-amber-800 font-bold',
      barColor: 'bg-amber-500',
      badgeStyle: 'bg-amber-100 text-amber-900 border-amber-300 font-bold',
      pct,
    };
  } else if (pct > 0) {
    return {
      label: `⚡ Spark Activated (${loggedMins}/${targetMins} mins)`,
      style: 'text-sky-800 font-bold',
      barColor: 'bg-sky-500',
      badgeStyle: 'bg-sky-100 text-sky-900 border-sky-300 font-bold',
      pct,
    };
  } else {
    return {
      label: '🌱 Seed Phase (Pending Execution)',
      style: 'text-slate-500 font-semibold',
      barColor: 'bg-slate-300',
      badgeStyle: 'bg-slate-100 text-slate-600 border-slate-200',
      pct: 0,
    };
  }
};

export function HabitChallengeTab({ userId }: { userId: string; displayName?: string }) {
  const [selectedDate, setSelectedDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );

  // Sleep, Screen & Journal Log State
  const [sleepHours, setSleepHours] = useState<string>('');
  const [screenTimeHours, setScreenTimeHours] = useState<string>('');
  const [journalNote, setJournalNote] = useState<string>('');
  const [isLogSaved, setIsLogSaved] = useState<boolean>(false);
  const [isEditingLog, setIsEditingLog] = useState<boolean>(false);

  // Habits State
  const [habits, setHabits] = useState<HabitItem[]>([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingHabit, setEditingHabit] = useState<HabitItem | null>(null);

  // Dedicated Centralized Logger Box State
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

    const timeSlots = sorted.filter((h) => h.habit_type === 'time_focused');
    if (timeSlots.length > 0 && !selectedHabitForLogger) {
      setSelectedHabitForLogger(timeSlots[0].id || '');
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

  // Centralized Manual Logging Handler
  const handleSaveLoggerManualMins = async () => {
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
    fetchHabitsForDate(selectedDate);
  };

  // Centralized Timer Save Handler
  const handleSaveLoggerTimer = async () => {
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
    fetchHabitsForDate(selectedDate);
  };

  // Centralized Logged Minutes Reset Handler
  const handleResetLoggerMins = async () => {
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

  // 16-HOUR PRODUCTIVITY ENGINE CALCULATIONS
  const totalFocusedMinsLogged = habits.reduce((acc, h) => acc + (h.logged_duration_mins || 0), 0);
  const totalFocusedHoursLogged = parseFloat((totalFocusedMinsLogged / 60).toFixed(1));
  const engineTier = getProgressMilestoneTier(totalFocusedMinsLogged, 16 * 60);

  const timeSlotHabits = habits.filter((h) => h.habit_type === 'time_focused');
  const markCompletedHabits = habits.filter((h) => h.habit_type === 'checkbox');

  return (
    <div className="space-y-6">
      
      {/* REDESIGNED CLEAN WHITE/SLATE DAILY MINDSET AFFIRMATION CARD */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <span className="text-xl">✨</span>
            <span className="text-xs font-black uppercase tracking-wider text-emerald-700">
              Daily Mindset Affirmation — {todaysAffirmation.category}
            </span>
          </div>
          <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
            📅 {selectedDate}
          </span>
        </div>
        <p className="text-sm sm:text-base font-bold italic text-slate-800 leading-relaxed">
          "{todaysAffirmation.quote}"
        </p>
      </div>

      {/* GLOBAL DATE SELECTOR */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-black text-slate-900">📅 Active Log Date:</span>
          <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
            {selectedDate}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs font-bold text-slate-600">Select Date:</label>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 cursor-pointer"
          />
        </div>
      </div>

      {/* 16-HOUR PRODUCTIVITY ENGINE */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-lg font-black text-slate-900">16-Hour Productivity Engine</h2>
            <p className="text-xs text-slate-500 mt-0.5">Overall daily focus progression measured against peak 16.0-hour window.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className={`text-xs font-black uppercase tracking-wider px-2.5 py-1 rounded-lg border ${engineTier.badgeStyle}`}>
              {engineTier.label}
            </span>
            <span className="text-sm font-black text-emerald-700 bg-emerald-50 px-3 py-1 rounded-xl border border-emerald-200">
              {totalFocusedHoursLogged} / 16.0 hrs ({engineTier.pct}%)
            </span>
          </div>
        </div>

        <div className="w-full bg-slate-100 rounded-full h-3 overflow-hidden">
          <div
            className={`h-full transition-all duration-500 rounded-full ${engineTier.barColor}`}
            style={{ width: `${Math.min(100, engineTier.pct)}%` }}
          />
        </div>

        {/* 6-TIER PROGRESSION FRAMEWORK KEY (INCLUDES OVERDRIVE >100%) */}
        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
            📌 Focus Milestone Progression Framework
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5 text-[11px] font-bold text-center">
            <div className="p-1.5 bg-slate-100 border border-slate-200 rounded-lg text-slate-600">
              🌱 Seed (0%)
            </div>
            <div className="p-1.5 bg-sky-50 border border-sky-200 rounded-lg text-sky-900">
              ⚡ Spark (1-33%)
            </div>
            <div className="p-1.5 bg-amber-50 border border-amber-200 rounded-lg text-amber-900">
              🔥 Deep Flow (34-66%)
            </div>
            <div className="p-1.5 bg-indigo-50 border border-indigo-200 rounded-lg text-indigo-900">
              🚀 Velocity (67-99%)
            </div>
            <div className="p-1.5 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-900">
              🏆 Apex (100%)
            </div>
            <div className="p-1.5 bg-purple-100 border border-purple-300 text-purple-950 font-black rounded-lg col-span-2 sm:col-span-1">
              💥 Overdrive (&gt;100%)
            </div>
          </div>
        </div>
      </div>

      {/* CENTRALIZED HABIT FOCUS HUB, TIME LOGGER, SLEEP, SCREEN & JOURNAL LOG */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
        <div className="border-b border-slate-100 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
              <span>⏱️</span>
              <span>Habit Focus Hub & Daily Log</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Log habit duration, track sleep/screen time, and write reflection notes
            </p>
          </div>
          {isLogSaved && !isEditingLog && (
            <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-200 flex items-center gap-1 self-start sm:self-auto">
              ✓ Daily Log Saved
            </span>
          )}
        </div>

        {/* SECTION 1: HABIT SELECTOR, STOPWATCH & MANUAL LOGGING (+15, +30, +60, +90, +120) */}
        {timeSlotHabits.length > 0 ? (
          <div className="space-y-4">
            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80">
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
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
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer shadow-2xs"
              >
                {timeSlotHabits.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.emoji || '⚡'} {h.title} — Logged: {h.logged_duration_mins || 0} / {h.target_duration_mins || 0} mins
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* LIVE FOCUS STOPWATCH BOX */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3 flex flex-col justify-between">
                <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                    ⏱️ Live Focus Stopwatch
                  </span>
                  <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded">
                    {isTimerRunning ? 'Active Session' : 'Idle'}
                  </span>
                </div>

                <div className="text-center py-2">
                  <span className="font-mono text-3xl font-black text-slate-900 tracking-wider">
                    {formatTimer(timerSeconds)}
                  </span>
                </div>

                <div className="flex items-center gap-2 pt-1 border-t border-slate-200/60">
                  <button
                    type="button"
                    onClick={() => setIsTimerRunning(!isTimerRunning)}
                    className={`flex-1 py-2 text-xs font-bold rounded-xl transition-all cursor-pointer shadow-2xs ${
                      isTimerRunning
                        ? 'bg-amber-500 text-white hover:bg-amber-600'
                        : 'bg-emerald-600 text-white hover:bg-emerald-700'
                    }`}
                  >
                    {isTimerRunning ? 'Pause Timer' : '▶ Start Timer'}
                  </button>

                  {timerSeconds > 0 && (
                    <button
                      type="button"
                      onClick={handleSaveLoggerTimer}
                      className="px-3.5 py-2 text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 rounded-xl cursor-pointer shadow-2xs"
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
                    className="px-3 py-2 text-xs font-bold text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl cursor-pointer transition-all"
                    title="Reset Stopwatch back to 00:00:00"
                  >
                    🔄 Reset Timer
                  </button>
                </div>
              </div>

              {/* MANUAL DURATION LOGGING WITH PRESETS (+15, +30, +60, +90, +120) */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3 flex flex-col justify-between">
                <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                    ✍️ Manual Duration Logging
                  </span>
                  <button
                    type="button"
                    onClick={handleResetLoggerMins}
                    className="text-[10px] font-bold text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2 py-0.5 rounded cursor-pointer transition-all"
                    title="Clear logged minutes for selected habit to 0"
                  >
                    Clear Today's Log (0m)
                  </button>
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-bold text-slate-400">Presets:</span>
                    {[15, 30, 60, 90, 120].map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setManualMinsLoggerInput(String(mins))}
                        className="px-2 py-1 text-[11px] font-bold bg-white hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 border border-slate-300 hover:border-emerald-400 rounded-lg cursor-pointer transition-all"
                      >
                        +{mins}m
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        type="number"
                        min="1"
                        placeholder="Enter minutes (e.g. 45)"
                        value={manualMinsLoggerInput}
                        onChange={(e) => setManualMinsLoggerInput(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                      />
                      <span className="absolute right-3 top-2 text-[10px] font-bold text-slate-400">mins</span>
                    </div>

                    <button
                      type="button"
                      onClick={handleSaveLoggerManualMins}
                      className="px-4 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl cursor-pointer shadow-2xs transition-all"
                    >
                      + Add Log
                    </button>
                  </div>
                </div>

                <p className="text-[10px] font-medium text-slate-400 italic">
                  Logged duration instantly updates habit progress bar & milestone tier.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-400 text-center py-2">
            No time slot habits added yet. Add a time slot non-negotiable below to enable logging.
          </p>
        )}

        {/* SECTION 2: SLEEP, SCREEN TIME & DAILY REFLECTION JOURNAL (INTEGRATED) */}
        <div className="border-t border-slate-200/80 pt-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-800">
              📊 Daily Sleep, Screen Time & Reflection Journal
            </h3>
            {isLogSaved && !isEditingLog && (
              <button
                type="button"
                onClick={() => setIsEditingLog(true)}
                className="px-3 py-1 bg-white border border-slate-300 hover:border-slate-400 text-slate-800 text-xs font-bold rounded-xl cursor-pointer transition-all"
              >
                Edit Daily Log
              </button>
            )}
          </div>

          {isLogSaved && !isEditingLog ? (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <div className="grid grid-cols-2 gap-8">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Sleep Duration</span>
                  <span className="text-lg font-black text-slate-900">{sleepHours || '0'} hrs</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Screen Time</span>
                  <span className="text-lg font-black text-slate-900">{screenTimeHours || '0'} hrs</span>
                </div>
              </div>

              {journalNote && (
                <div className="pt-2 border-t border-slate-200/80">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                    ✍️ Daily Comments & Reflection Note
                  </span>
                  <p className="text-xs font-medium text-slate-800 whitespace-pre-wrap leading-relaxed bg-white p-3 rounded-xl border border-slate-200">
                    {journalNote}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Sleep Duration (Hours)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    placeholder="e.g. 7.5"
                    value={sleepHours}
                    onChange={(e) => setSleepHours(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold text-slate-900 outline-none focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Screen Time (Hours)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    placeholder="e.g. 4.0"
                    value={screenTimeHours}
                    onChange={(e) => setScreenTimeHours(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold text-slate-900 outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="p-2.5 bg-blue-50/80 border border-blue-200 rounded-xl text-xs text-blue-900 font-semibold">
                💡 <strong>Health Targets:</strong> Sleep 7.0–9.0 hrs/night for neuro recovery; keep non-work screen time &lt; 2.0–3.0 hrs/day.
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                    ✍️ Daily Reflection & Comments (Max 10,000 Chars)
                  </label>
                  <span className={`text-[10px] font-bold ${journalNote.length > 9500 ? 'text-rose-600' : 'text-slate-400'}`}>
                    {journalNote.length} / 10,000
                  </span>
                </div>
                <textarea
                  rows={4}
                  maxLength={10000}
                  placeholder="Log daily wins, obstacles encountered, mindset state, or key takeaways for today..."
                  value={journalNote}
                  onChange={(e) => setJournalNote(e.target.value)}
                  className="w-full p-3.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 outline-none focus:border-emerald-600 leading-relaxed resize-y"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                {isEditingLog && (
                  <button
                    type="button"
                    onClick={() => setIsEditingLog(false)}
                    className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-all cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="button"
                  onClick={saveDailyLog}
                  className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition-all cursor-pointer shadow-xs"
                >
                  {isEditingLog ? 'Update Daily Log & Journal' : `Save Daily Log for ${selectedDate}`}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* DAILY NON-NEGOTIABLES LIST */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-xl font-black text-slate-900">Daily Non-Negotiables</h2>
            <p className="text-xs text-slate-500 mt-0.5">Tracking completion for {selectedDate}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              resetHabitForm();
              setShowAddModal(true);
            }}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-all cursor-pointer shadow-xs"
          >
            + Add Habit
          </button>
        </div>

        {aiHabitDiagnostics && (
          <div className="p-3.5 bg-indigo-50 border border-indigo-200 rounded-xl text-xs text-indigo-900 font-semibold flex items-center justify-between">
            <span>💡 <strong>AI Micro-Habit Strategy:</strong> {aiHabitDiagnostics}</span>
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
        <div className="space-y-3">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
            <span className="text-base">⏱️</span>
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-800">
              Time Slot Non-Negotiables
            </h3>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
              {timeSlotHabits.length}
            </span>
          </div>

          {timeSlotHabits.length > 0 ? (
            <div className="space-y-3">
              {timeSlotHabits.map((habit) => {
                const target = habit.target_duration_mins || 0;
                const logged = habit.logged_duration_mins || 0;
                const tier = getProgressMilestoneTier(logged, target);

                return (
                  <div
                    key={habit.id}
                    className={`p-4 rounded-2xl border transition-all space-y-2.5 ${
                      habit.is_completed_today ? 'bg-emerald-50/40 border-emerald-200' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <span className="text-2xl">{habit.emoji || '⚡'}</span>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className={`text-sm font-bold ${
                              habit.is_completed_today ? 'line-through text-slate-400' : 'text-slate-900'
                            }`}>
                              {habit.title}
                            </span>
                            {habit.is_completed_today && (
                              <span className="text-[10px] font-bold bg-emerald-600 text-white px-2 py-0.5 rounded-md">
                                Completed ✓
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            {habit.time_to_focus && (
                              <span className="text-[10px] font-bold text-slate-700 bg-slate-200/80 px-2 py-0.5 rounded">
                                🕒 Schedule: {formatTo12Hour(habit.time_to_focus)}
                              </span>
                            )}
                            <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded">
                              Logged Today: {logged} / {target} mins
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* CLEAN HABIT ROW CONTROLS */}
                      <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
                        <button
                          type="button"
                          onClick={() => runAiHabitDiagnostics(habit)}
                          disabled={isDiagnosingHabit}
                          className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-1.5 rounded-xl cursor-pointer"
                        >
                          💡 AI Micro-Strategy
                        </button>

                        <button
                          type="button"
                          onClick={() => openEditModal(habit)}
                          className="text-xs font-bold text-slate-600 hover:text-slate-900 px-2 py-1.5 hover:bg-slate-100 rounded-xl cursor-pointer"
                        >
                          Edit
                        </button>

                        <button
                          type="button"
                          onClick={() => habit.id && handleDeleteHabit(habit.id)}
                          className="text-xs font-bold text-rose-500 hover:text-rose-700 px-2 py-1.5 hover:bg-rose-50 rounded-xl cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>
                    </div>

                    {/* INTERACTIVE MILESTONE PROGRESSION DISPLAY */}
                    {target > 0 && (
                      <div className="space-y-1.5 pt-2 border-t border-slate-200/60">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className={tier.style}>
                            {tier.label}
                          </span>
                          <span className="font-bold text-slate-600">{tier.pct}% Complete</span>
                        </div>

                        <div className="w-full bg-slate-200/80 rounded-full h-2 overflow-hidden">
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
            <p className="text-xs text-slate-400 py-3 text-center">No time slot non-negotiables added.</p>
          )}
        </div>

        <hr className="border-slate-100" />

        {/* MARK AS COMPLETED HABITS */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
            <span className="text-base">✅</span>
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-800">
              Mark it as Completed Non-Negotiables
            </h3>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
              {markCompletedHabits.length}
            </span>
          </div>

          {markCompletedHabits.length > 0 ? (
            <div className="space-y-2.5">
              {markCompletedHabits.map((habit) => (
                <div
                  key={habit.id}
                  className={`p-4 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                    habit.is_completed_today ? 'bg-emerald-50/40 border-emerald-200' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="text-2xl">{habit.emoji || '⚡'}</span>
                    <div>
                      <span className={`text-sm font-bold block ${
                        habit.is_completed_today ? 'line-through text-slate-400' : 'text-slate-900'
                      }`}>
                        {habit.title}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleHabitCompletion(habit)}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                        habit.is_completed_today
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-white border-slate-300 text-slate-700 hover:border-emerald-500'
                      }`}
                    >
                      {habit.is_completed_today ? 'Completed ✓' : 'Mark as Completed'}
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditModal(habit)}
                      className="text-xs font-bold text-slate-600 hover:text-slate-900 px-2 py-1.5 hover:bg-slate-100 rounded-xl cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => habit.id && handleDeleteHabit(habit.id)}
                      className="text-xs font-bold text-rose-500 hover:text-rose-700 px-2 py-1.5 hover:bg-rose-50 rounded-xl cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400 py-3 text-center">No standard non-negotiables added.</p>
          )}
        </div>

      </div>

      {/* ADD / EDIT HABIT DETAILS MODAL */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-black text-slate-900">
              {editingHabit ? 'Edit Non-Negotiable' : 'Add Non-Negotiable'}
            </h3>

            <form onSubmit={handleSaveHabit} className="space-y-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Habit Title & Emoji *
                </label>
                
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                    className="text-xl p-2.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 transition-all cursor-pointer"
                  >
                    {habitEmoji}
                  </button>

                  <input
                    type="text"
                    required
                    placeholder="e.g. Wisdom Intake / Morning Meditation"
                    value={habitTitle}
                    onChange={(e) => setHabitTitle(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600"
                  />
                </div>

                {showEmojiPicker && (
                  <div className="mt-2 p-3 bg-slate-50 border border-slate-200 rounded-xl grid grid-cols-6 gap-2 max-h-40 overflow-y-auto">
                    {EMOJI_PALETTE.map((emoji) => (
                      <button
                        type="button"
                        key={emoji}
                        onClick={() => {
                          setHabitEmoji(emoji);
                          setShowEmojiPicker(false);
                        }}
                        className={`text-xl p-1.5 rounded-lg transition-all text-center cursor-pointer ${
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
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Completion Mode *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setHabitType('time_focused')}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold cursor-pointer ${
                      habitType === 'time_focused'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    Time Slot
                  </button>
                  <button
                    type="button"
                    onClick={() => setHabitType('checkbox')}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold cursor-pointer ${
                      habitType === 'checkbox'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    Mark as Completed
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Time Slot Schedule (HH:MM)
                </label>
                <input
                  type="time"
                  value={timeToFocus}
                  onChange={(e) => setTimeToFocus(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              {habitType === 'time_focused' && (
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Target Focus Duration (Mins)
                  </label>
                  <input
                    type="number"
                    placeholder="e.g. 90"
                    value={targetDurationMins}
                    onChange={(e) => setTargetDurationMins(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={resetHabitForm}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-all shadow-xs cursor-pointer"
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