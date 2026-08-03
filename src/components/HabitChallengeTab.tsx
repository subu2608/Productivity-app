import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';

interface Challenge {
  id?: string;
  duration_days: number;
  start_date: string;
  is_active: boolean;
}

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

const DAILY_QUOTES = [
  { quote: "Discipline is choosing between what you want now and what you want most.", author: "Abraham Lincoln", philosophy: "Stoic Prioritization" },
  { quote: "We are what we repeatedly do. Excellence, then, is not an act, but a habit.", author: "Aristotle", philosophy: "Identity Formation" },
  { quote: "You do not rise to the level of your goals. You fall to the level of your systems.", author: "James Clear", philosophy: "Atomic Systems" },
  { quote: "Small disciplines repeated with consistency every day lead to great achievements.", author: "John C. Maxwell", philosophy: "Compounding Growth" },
];

const EMOJI_PALETTE = [
  '⚡', '🧘', '📚', '🏋️', '💧', '🏃', '🥗', '💻', '✍️', '🧠', 
  '💪', '😴', '🎯', '🔥', '📈', '🎨', '🚴', '🍏', '🎧', '🌅'
];

// Helper: Format ISO string or Date object to local DD/MM/YYYY
const formatLocalDate = (isoString?: string): string => {
  if (!isoString) return '';
  const d = new Date(isoString);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
};

// Helper: Calculate End Date cleanly in local format
const getEndDateFormatted = (isoString?: string, durationDays: number = 30): string => {
  if (!isoString) return '';
  const startMs = new Date(isoString).getTime();
  const endMs = startMs + durationDays * 24 * 60 * 60 * 1000;
  return formatLocalDate(new Date(endMs).toISOString());
};

// Helper: Format 24-hour time string to 12-hour AM/PM format
const formatTo12Hour = (time24?: string): string => {
  if (!time24) return '';
  const [hStr, mStr] = time24.split(':');
  let h = parseInt(hStr, 10);
  if (isNaN(h)) return time24;
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${String(h).padStart(2, '0')}:${mStr} ${ampm}`;
};

export const HabitChallengeTab: React.FC<{ userId: string }> = ({ userId }) => {
  const [selectedDate, setSelectedDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );

  // Challenge State
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [customDays, setCustomDays] = useState<number>(30);
  const [startDateStr, setStartDateStr] = useState<string>(
    new Date().toISOString().split('T')[0]
  );
  
  // Timer Display State
  const [timerPhase, setTimerPhase] = useState<'upcoming' | 'active' | 'completed'>('active');
  const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0 });

  // Sleep & Screen Log State
  const [sleepHours, setSleepHours] = useState<string>('');
  const [screenTimeHours, setScreenTimeHours] = useState<string>('');
  const [isLogSaved, setIsLogSaved] = useState<boolean>(false);
  const [isEditingLog, setIsEditingLog] = useState<boolean>(false);

  // Habits State
  const [habits, setHabits] = useState<HabitItem[]>([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingHabit, setEditingHabit] = useState<HabitItem | null>(null);

  // Form Fields
  const [habitEmoji, setHabitEmoji] = useState('⚡');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [habitTitle, setHabitTitle] = useState('');
  const [habitType, setHabitType] = useState<'checkbox' | 'time_focused'>('checkbox');
  const [timeToFocus, setTimeToFocus] = useState('');
  const [targetDurationMins, setTargetDurationMins] = useState<string>('');
  const [manualFocusedMins, setManualFocusedMins] = useState<string>('');

  // Active Timer State
  const [activeTimerHabitId, setActiveTimerHabitId] = useState<string | null>(null);
  const [timerSeconds, setTimerSeconds] = useState<number>(0);
  const [isTimerRunning, setIsTimerRunning] = useState<boolean>(false);

  const dayOfYear = Math.floor(
    (Date.now() - new Date(new Date().getFullYear(), 0, 0).getTime()) / (1000 * 60 * 60 * 24)
  );
  const todaysQuote = DAILY_QUOTES[dayOfYear % DAILY_QUOTES.length];

  useEffect(() => {
    fetchChallengeData();
  }, [userId]);

  useEffect(() => {
    fetchDailyLogForDate(selectedDate);
    fetchHabitsForDate(selectedDate);
  }, [selectedDate, userId]);

  // Two-Phase Precision Countdown Timer
  useEffect(() => {
    if (!challenge || !challenge.start_date) return;

    const updateTimer = () => {
      const startMs = new Date(challenge.start_date).getTime();
      const endMs = startMs + challenge.duration_days * 24 * 60 * 60 * 1000;
      const nowMs = Date.now();

      if (nowMs < startMs) {
        setTimerPhase('upcoming');
        const diff = startMs - nowMs;
        setTimeLeft(calculateDiffParts(diff));
      } else if (nowMs >= startMs && nowMs < endMs) {
        setTimerPhase('active');
        const diff = endMs - nowMs;
        setTimeLeft(calculateDiffParts(diff));
      } else {
        setTimerPhase('completed');
        setTimeLeft({ days: 0, hours: 0, minutes: 0, seconds: 0 });
      }
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [challenge]);

  const calculateDiffParts = (diffMs: number) => {
    if (diffMs <= 0) return { days: 0, hours: 0, minutes: 0, seconds: 0 };
    const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((diffMs % (1000 * 60)) / 1000);
    return { days, hours, minutes, seconds };
  };

  // Stopwatch interval for habits
  useEffect(() => {
    let interval: any = null;
    if (isTimerRunning) {
      interval = setInterval(() => setTimerSeconds((prev) => prev + 1), 1000);
    } else {
      clearInterval(interval);
    }
    return () => clearInterval(interval);
  }, [isTimerRunning]);

  const fetchChallengeData = async () => {
    const { data } = await supabase
      .from('challenges')
      .select('*')
      .eq('user_id', userId)
      .eq('is_active', true)
      .maybeSingle();

    if (data) setChallenge(data);
  };

  // Fetch Sleep & Screen Time Log
  const fetchDailyLogForDate = async (dateStr: string) => {
    setIsEditingLog(false);
    const { data } = await supabase
      .from('daily_logs')
      .select('*')
      .eq('user_id', userId)
      .eq('log_date', dateStr)
      .maybeSingle();

    if (data && (data.sleep_hours > 0 || data.screen_time_hours > 0)) {
      setSleepHours(String(data.sleep_hours));
      setScreenTimeHours(String(data.screen_time_hours));
      setIsLogSaved(true);
    } else {
      setSleepHours('');
      setScreenTimeHours('');
      setIsLogSaved(false);
    }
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
        ...h,
        emoji: h.emoji || '⚡',
        time_to_focus: h.time_to_focus || '',
        is_completed_today: log ? log.is_completed : false,
        logged_duration_mins: log ? log.logged_duration_mins : (h.logged_duration_mins || 0),
      };
    });

    setHabits(mergedHabits);
  };

  // Timezone-Safe Start Countdown Handler
  const startNewChallenge = async () => {
    if (!customDays || customDays <= 0 || !startDateStr) return;

    await supabase
      .from('challenges')
      .update({ is_active: false })
      .eq('user_id', userId);

    // Parse YYYY-MM-DD input cleanly into Local Midnight
    const [year, month, day] = startDateStr.split('-').map(Number);
    const localStartDate = new Date(year, month - 1, day, 0, 0, 0, 0);

    const newChallenge = {
      user_id: userId,
      duration_days: Number(customDays),
      start_date: localStartDate.toISOString(),
      is_active: true,
    };

    const { data, error } = await supabase
      .from('challenges')
      .insert(newChallenge)
      .select()
      .single();

    if (error) {
      alert(`Error starting countdown: ${error.message}`);
    } else if (data) {
      setChallenge(data);
    }
  };

  // Save Sleep & Screen Time Log
  const saveDailyLog = async () => {
    const payload = {
      user_id: userId,
      log_date: selectedDate,
      sleep_hours: sleepHours === '' ? 0 : parseFloat(sleepHours),
      screen_time_hours: screenTimeHours === '' ? 0 : parseFloat(screenTimeHours),
    };

    const { error } = await supabase
      .from('daily_logs')
      .upsert(payload, { onConflict: 'user_id,log_date' });

    if (!error) {
      setIsLogSaved(true);
      setIsEditingLog(false);
    }
  };

  // Habit Save
  const handleSaveHabit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!habitTitle.trim()) return;

    const payload = {
      user_id: userId,
      title: habitTitle.trim(),
      emoji: habitEmoji || '⚡',
      habit_type: habitType,
      time_to_focus: timeToFocus || null,
      target_duration_mins: targetDurationMins ? parseInt(targetDurationMins, 10) : 0,
      logged_duration_mins: manualFocusedMins ? parseInt(manualFocusedMins, 10) : 0,
    };

    if (editingHabit?.id) {
      await supabase.from('habits').update(payload).eq('id', editingHabit.id);
    } else {
      await supabase.from('habits').insert(payload);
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
    setManualFocusedMins('');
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
    setManualFocusedMins(habit.logged_duration_mins ? String(habit.logged_duration_mins) : '');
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
    };

    await supabase.from('habit_logs').upsert(payload, { onConflict: 'user_id,habit_id,log_date' });
    fetchHabitsForDate(selectedDate);
  };

  const stopAndSaveTimer = async (habit: HabitItem) => {
    if (!habit.id) return;
    const additionalMins = Math.round(timerSeconds / 60) || 1;
    const newTotal = (habit.logged_duration_mins || 0) + additionalMins;

    const payload = {
      user_id: userId,
      habit_id: habit.id,
      log_date: selectedDate,
      logged_duration_mins: newTotal,
      is_completed: true,
    };

    await supabase.from('habit_logs').upsert(payload, { onConflict: 'user_id,habit_id,log_date' });
    setActiveTimerHabitId(null);
    setIsTimerRunning(false);
    setTimerSeconds(0);
    fetchHabitsForDate(selectedDate);
  };

  const formatTimer = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Productivity Hours Calculation (Target: 15 Waking Hours)
  const totalFocusedMinsLogged = habits.reduce((acc, h) => acc + (h.logged_duration_mins || 0), 0);
  const totalFocusedHoursLogged = (totalFocusedMinsLogged / 60).toFixed(1);
  const efficiencyPct = Math.min(Math.round((parseFloat(totalFocusedHoursLogged) / 15) * 100), 100);

  const timeFocusedHabits = habits.filter((h) => h.habit_type === 'time_focused');
  const markCompletedHabits = habits.filter((h) => h.habit_type === 'checkbox');

  return (
    <div className="space-y-6">
      
      {/* GLOBAL DATE SELECTOR */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-black text-slate-900">📅 Active Log Date:</span>
          <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
            {selectedDate}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs font-bold text-slate-600">Select Record Date:</label>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 cursor-pointer"
          />
        </div>
      </div>

      {/* 1. DISCIPLINE PROTOCOL COUNTDOWN BANNER */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
        {challenge ? (
          <div className="space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <span className={`text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full border ${
                  timerPhase === 'upcoming' 
                    ? 'bg-amber-50 text-amber-800 border-amber-200' 
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                }`}>
                  {timerPhase === 'upcoming' ? '⌛ Protocol Pending Start' : `⚡ ${challenge.duration_days}-Day Protocol Active`}
                </span>
                <h2 className="text-2xl font-black text-slate-900 mt-2">
                  {timerPhase === 'upcoming' ? 'Challenge Starts In' : 'Discipline Countdown'}
                </h2>
                <div className="flex items-center gap-4 mt-1 text-xs text-slate-500 font-medium">
                  <span>Start Date: <strong className="text-slate-800">{formatLocalDate(challenge.start_date)}</strong></span>
                  <span>•</span>
                  <span>End Date: <strong className="text-slate-800">{getEndDateFormatted(challenge.start_date, challenge.duration_days)}</strong></span>
                </div>
              </div>
              <button
                onClick={() => setChallenge(null)}
                className="text-xs font-bold text-rose-600 hover:bg-rose-50 px-3 py-1.5 rounded-lg border border-rose-200 cursor-pointer transition-all"
              >
                Reset Protocol
              </button>
            </div>

            {/* Precision Timer Box */}
            <div className="grid grid-cols-4 gap-3 text-center">
              {[
                { label: 'Days', val: timeLeft.days },
                { label: 'Hours', val: timeLeft.hours },
                { label: 'Minutes', val: timeLeft.minutes },
                { label: 'Seconds', val: timeLeft.seconds },
              ].map((item) => (
                <div key={item.label} className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                  <span className="block text-2xl md:text-3xl font-black text-slate-900 font-mono">
                    {String(item.val).padStart(2, '0')}
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {item.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          /* Start New Discipline Sprint Form */
          <div className="space-y-4">
            <div>
              <h2 className="text-xl font-extrabold text-slate-900">Start a Custom Discipline Sprint</h2>
              <p className="text-xs text-slate-500 mt-0.5">Select your start date and duration to launch your precision countdown.</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Start Date
                </label>
                <input
                  type="date"
                  value={startDateStr}
                  onChange={(e) => setStartDateStr(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Duration (Days)
                </label>
                <input
                  type="number"
                  min="1"
                  value={customDays}
                  onChange={(e) => setCustomDays(Number(e.target.value))}
                  placeholder="e.g. 30, 60, 90"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={startNewChallenge}
                  className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-all shadow-xs cursor-pointer"
                >
                  Start Countdown
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 2. SLEEP DURATION & SCREEN TIME LOG (SINGLE ENTRY & EDIT FLOW) */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-xl font-black text-slate-900">Sleep & Screen Time Log</h2>
            <p className="text-xs text-slate-500 mt-0.5">Recording entries for: <strong className="text-slate-800">{selectedDate}</strong></p>
          </div>

          {isLogSaved && !isEditingLog && (
            <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-200 flex items-center gap-1">
              ✓ Logged for {selectedDate}
            </span>
          )}
        </div>

        {/* Readonly View / Form View */}
        {isLogSaved && !isEditingLog ? (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between">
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

            <button
              type="button"
              onClick={() => setIsEditingLog(true)}
              className="px-3.5 py-1.5 bg-white border border-slate-300 hover:border-slate-400 text-slate-800 text-xs font-bold rounded-xl cursor-pointer transition-all"
            >
              Edit Log
            </button>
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
                {isEditingLog ? 'Update Log' : `Save Log for ${selectedDate}`}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 3. 15-HOUR DAILY PRODUCTIVITY EFFICIENCY TRACKER */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-lg font-black text-slate-900">15-Hour Productivity Engine</h2>
            <p className="text-xs text-slate-500 mt-0.5">Tracking daily focused hours against peak 15-hour waking target.</p>
          </div>
          <span className="text-sm font-black text-emerald-700 bg-emerald-50 px-3 py-1 rounded-xl border border-emerald-200">
            {totalFocusedHoursLogged} / 15.0 hrs ({efficiencyPct}%)
          </span>
        </div>

        {/* Visual Progress Bar */}
        <div className="w-full bg-slate-100 rounded-full h-3 overflow-hidden">
          <div
            className="bg-emerald-600 h-full transition-all duration-500 rounded-full"
            style={{ width: `${efficiencyPct}%` }}
          />
        </div>

        <p className="text-[11px] font-medium text-slate-500 italic">
          💡 Stoic Note: Out of 24 hours, 7–8 hours power physical recovery. The remaining 15 hours define your destiny.
        </p>
      </div>

      {/* 4. DAILY NON-NEGOTIABLES */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
        
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-xl font-black text-slate-900">Daily Non-Negotiables</h2>
            <p className="text-xs text-slate-500 mt-0.5">Tracking daily completion for {selectedDate}</p>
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

        {/* Daily Motivation Quote */}
        <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 text-emerald-900">
          <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 block mb-1">
            ⚡ Daily Mindset Shift — {todaysQuote.philosophy}
          </span>
          <p className="text-sm font-semibold italic">"{todaysQuote.quote}"</p>
          <p className="text-xs font-bold text-emerald-700 mt-1 text-right">— {todaysQuote.author}</p>
        </div>

        {/* TIME FOCUSED HABITS */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
            <span className="text-base">⏱️</span>
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-800">
              Time Focused Non-Negotiables
            </h3>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
              {timeFocusedHabits.length}
            </span>
          </div>

          {timeFocusedHabits.length > 0 ? (
            <div className="space-y-2.5">
              {timeFocusedHabits.map((habit) => (
                <div
                  key={habit.id}
                  className={`p-4 rounded-xl border transition-all flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                    habit.is_completed_today ? 'bg-emerald-50/30 border-emerald-200' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span className="text-xl">{habit.emoji || '⚡'}</span>
                    <div>
                      <span className={`text-sm font-bold block ${
                        habit.is_completed_today ? 'line-through text-slate-400' : 'text-slate-900'
                      }`}>
                        {habit.title}
                      </span>
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        {habit.time_to_focus && (
                          <span className="text-[10px] font-bold text-slate-600 bg-slate-200/60 px-2 py-0.5 rounded">
                            🕒 Time to Focus: {formatTo12Hour(habit.time_to_focus)}
                          </span>
                        )}
                        <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded">
                          Focused: {habit.logged_duration_mins || 0} / {habit.target_duration_mins || 0} mins
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end md:self-auto">
                    {activeTimerHabitId === habit.id ? (
                      <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-lg border border-slate-300">
                        <span className="font-mono text-xs font-bold text-slate-800">{formatTimer(timerSeconds)}</span>
                        <button
                          type="button"
                          onClick={() => setIsTimerRunning(!isTimerRunning)}
                          className="text-[11px] font-bold text-emerald-700 px-1.5 py-0.5 rounded bg-emerald-50"
                        >
                          {isTimerRunning ? 'Pause' : 'Start'}
                        </button>
                        <button
                          type="button"
                          onClick={() => stopAndSaveTimer(habit)}
                          className="text-[11px] font-bold text-rose-600 px-1.5 py-0.5 rounded bg-rose-50"
                        >
                          Save & Stop
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTimerHabitId(habit.id || null);
                          setTimerSeconds(0);
                          setIsTimerRunning(true);
                        }}
                        className="text-xs font-bold text-slate-700 hover:text-emerald-700 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer"
                      >
                        Start Timer (hh:mm:ss)
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openEditModal(habit)}
                      className="text-xs font-bold text-slate-600 hover:text-slate-900 px-2 py-1.5 hover:bg-slate-100 rounded-lg cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => habit.id && handleDeleteHabit(habit.id)}
                      className="text-xs font-bold text-rose-500 hover:text-rose-700 px-2 py-1.5 hover:bg-rose-50 rounded-lg cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400 py-3 text-center">No time-focused habits added.</p>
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
                  className={`p-4 rounded-xl border transition-all flex items-center justify-between gap-3 ${
                    habit.is_completed_today ? 'bg-emerald-50/30 border-emerald-200' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xl">{habit.emoji || '⚡'}</span>
                    <div>
                      <span className={`text-sm font-bold block ${
                        habit.is_completed_today ? 'line-through text-slate-400' : 'text-slate-900'
                      }`}>
                        {habit.title}
                      </span>
                      {habit.time_to_focus && (
                        <div className="mt-1">
                          <span className="text-[10px] font-bold text-slate-600 bg-slate-200/60 px-2 py-0.5 rounded">
                            🕒 Time to Focus: {formatTo12Hour(habit.time_to_focus)}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleHabitCompletion(habit)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-all cursor-pointer ${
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
                      className="text-xs font-bold text-slate-600 hover:text-slate-900 px-2 py-1.5 hover:bg-slate-100 rounded-lg cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => habit.id && handleDeleteHabit(habit.id)}
                      className="text-xs font-bold text-rose-500 hover:text-rose-700 px-2 py-1.5 hover:bg-rose-50 rounded-lg cursor-pointer"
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

      {/* ADD / EDIT HABIT MODAL */}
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
                  <div className="mt-2 p-3 bg-slate-50 border border-slate-200 rounded-xl grid grid-cols-5 gap-2 max-h-36 overflow-y-auto">
                    {EMOJI_PALETTE.map((emoji) => (
                      <button
                        type="button"
                        key={emoji}
                        onClick={() => {
                          setHabitEmoji(emoji);
                          setShowEmojiPicker(false);
                        }}
                        className={`text-xl p-2 rounded-lg transition-all text-center cursor-pointer ${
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
                    Time Focused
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
                  Time to Focus (HH:MM AM/PM)
                </label>
                <input
                  type="time"
                  value={timeToFocus}
                  onChange={(e) => setTimeToFocus(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              {habitType === 'time_focused' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                      Target Focus (Mins)
                    </label>
                    <input
                      type="number"
                      placeholder="e.g. 15"
                      value={targetDurationMins}
                      onChange={(e) => setTargetDurationMins(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                      Manual Focus Logged
                    </label>
                    <input
                      type="number"
                      placeholder="e.g. 15"
                      value={manualFocusedMins}
                      onChange={(e) => setManualFocusedMins(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                    />
                  </div>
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
};