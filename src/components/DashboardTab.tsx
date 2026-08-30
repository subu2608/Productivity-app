import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { GoogleGenAI } from '@google/genai';
import { 
  getLocalDateString, 
  getLocalTimeString,
  addDaysToLocalDate, 
  getUserTimezone 
} from '../lib/dateUtils';

export type ChallengeType = 'weight' | 'habit' | 'unified' | 'custom';
export type TransformationPhase = 'fat_loss' | 'muscle_gain' | 'recomposition';

interface Challenge {
  id?: string;
  user_id?: string;
  challenge_type: ChallengeType;
  title: string;
  start_date: string;
  target_date: string;
  duration_days: number;
  start_weight_kg?: number;
  target_weight_kg?: number;
  target_daily_focus_hours?: number;
  commitment_notes?: string;
  is_active: boolean;
  status?: string;
  created_at?: string;
}

interface CrossPillarMetrics {
  dietScore: number;
  workoutScore: number;
  habitScore: number;
  recoveryScore: number;
  momentumScore: number;
  caloriesConsumed: number;
  caloriesTarget: number;
  proteinConsumed: number;
  proteinTarget: number;
  carbsConsumed: number;
  fatConsumed: number;
  fiberConsumed: number;
  workoutsCompleted: number;
  caloriesBurned: number;
  burnTarget: number;
  isRestDay: boolean;
  habitsCompleted: number;
  totalHabits: number;
  totalFocusMins: number;
  sleepHoursLogged: number;
  screenTimeLogged: number;
  yesterdaySleepHours: number;
  yesterdayScreenHours: number;
  isSleepFromYesterdayFallback: boolean;
  lastDataLoggedTimestamp: number;
  sevenDayAvgCalories: number;
  sevenDayAvgProtein: number;
  sevenDayAvgBurn: number;
  sevenDayAvgFocusHours: number;
  sevenDayAvgScreenHours: number;
  weeklyWorkoutsCount: number;
  foodLogsList: string[];
  completedHabitsList: string[];
  pendingHabitsList: string[];
  completedWorkoutsList: string[];
}

interface StreakState {
  currentStreak: number;
  bestStreak: number;
  graceShields: number;
  graceShieldActive: boolean;
  lastActiveDate: string;
}

interface DailyTokenUsage {
  usedTokens: number;
  dailyBudget: number;
  lastCallTokens: number;
}

interface WeeklyDigest {
  startDate: string;
  endDate: string;
  avgCalories: number;
  avgProtein: number;
  totalWorkouts: number;
  totalBurnCals: number;
  totalFocusHours: number;
  compositeScore: number;
  rankBadge: 'Diamond' | 'Gold' | 'Silver' | 'Bronze';
}

interface AiSynthesisResult {
  conditionStatus: 'Peak Condition' | 'Moderate Momentum' | 'Needs Realignment';
  readinessScore: number;
  statusHeadline: string;
  historicalComparativeDiagnostic: string;
  digitalAttentionAndRecoveryAudit: string;
  strategicRoadmap: string;
  actionProtocol: string[];
  circadianDirective: string;
  generated_at_time_str: string;
  generated_at_timestamp: number;
  generation_sec?: number;
}

const DAILY_TOKEN_BUDGET = 50000;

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

const formatLocalDate = (isoString?: string): string => {
  if (!isoString) return '';
  const d = new Date(isoString);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
};

const getCurrentPhaseOfDay = () => {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) {
    return { name: 'Morning Launch Phase', icon: '🌅', color: 'text-amber-800 bg-amber-50 border-amber-200' };
  } else if (hour >= 12 && hour < 17) {
    return { name: 'Midday Flow Phase', icon: '☀️', color: 'text-emerald-800 bg-emerald-50 border-emerald-200' };
  } else if (hour >= 17 && hour < 21) {
    return { name: 'Evening Forge Phase', icon: '🔥', color: 'text-indigo-800 bg-indigo-50 border-indigo-200' };
  } else {
    return { name: 'Night Recovery Phase', icon: '🌙', color: 'text-purple-800 bg-purple-50 border-purple-200' };
  }
};

export function DashboardTab({ userId }: { userId: string }) {
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateString());
  const [aiPersona, setAiPersona] = useState<string>('Stoic / No-Excuses');
  
  // User Physique Trajectory & State
  const [userWeightKg, setUserWeightKg] = useState<number>(75);
  const [userTargetWeightKg, setUserTargetWeightKg] = useState<number>(70);
  const [transformationPhase, setTransformationPhase] = useState<TransformationPhase>('fat_loss');

  // Cross-Pillar Metrics with Multi-Day Comparison State
  const [pillarMetrics, setPillarMetrics] = useState<CrossPillarMetrics>({
    dietScore: 0,
    workoutScore: 0,
    habitScore: 0,
    recoveryScore: 0,
    momentumScore: 0,
    caloriesConsumed: 0,
    caloriesTarget: 2199,
    proteinConsumed: 0,
    proteinTarget: 150,
    carbsConsumed: 0,
    fatConsumed: 0,
    fiberConsumed: 0,
    workoutsCompleted: 0,
    caloriesBurned: 0,
    burnTarget: 500,
    isRestDay: false,
    habitsCompleted: 0,
    totalHabits: 0,
    totalFocusMins: 0,
    sleepHoursLogged: 0,
    screenTimeLogged: 0,
    yesterdaySleepHours: 0,
    yesterdayScreenHours: 0,
    isSleepFromYesterdayFallback: false,
    lastDataLoggedTimestamp: Date.now(),
    sevenDayAvgCalories: 0,
    sevenDayAvgProtein: 0,
    sevenDayAvgBurn: 0,
    sevenDayAvgFocusHours: 0,
    sevenDayAvgScreenHours: 0,
    weeklyWorkoutsCount: 0,
    foodLogsList: [],
    completedHabitsList: [],
    pendingHabitsList: [],
    completedWorkoutsList: [],
  });

  // Streak & Telemetry Engine
  const [streakState, setStreakState] = useState<StreakState>({
    currentStreak: 1,
    bestStreak: 1,
    graceShields: 1,
    graceShieldActive: false,
    lastActiveDate: getLocalDateString(),
  });

  const [tokenUsage, setTokenUsage] = useState<DailyTokenUsage>({
    usedTokens: 0,
    dailyBudget: DAILY_TOKEN_BUDGET,
    lastCallTokens: 0,
  });

  // Unified Executive AI Suggestions & Feedback Hub State
  const [isGeneratingSynthesis, setIsGeneratingSynthesis] = useState<boolean>(false);
  const [aiSynthesis, setAiSynthesis] = useState<AiSynthesisResult | null>(null);
  const [synthesisSeconds, setSynthesisSeconds] = useState<number>(0);
  const [synthesisElapsedSecs, setSynthesisElapsedSecs] = useState<number | null>(null);

  // Sprints & Challenges Engine State
  const [activeChallenge, setActiveChallenge] = useState<Challenge | null>(null);
  const [completedChallenges, setCompletedChallenges] = useState<Challenge[]>([]);
  const [archivedChallenges, setArchivedChallenges] = useState<Challenge[]>([]);

  // 1-Click Sprint Preset Launcher Form State
  const [newChallengeType, setNewChallengeType] = useState<ChallengeType>('unified');
  const [newChallengeTitle, setNewChallengeTitle] = useState<string>('');
  const [startDateStr, setStartDateStr] = useState<string>(() => getLocalDateString());
  const [targetDateStr, setTargetDateStr] = useState<string>(() => addDaysToLocalDate(getLocalDateString(), 30));
  const [sprintDurationDays, setSprintDurationDays] = useState<number>(30);
  const [startWeightInput, setStartWeightInput] = useState<string>('');
  const [targetWeightInput, setTargetWeightInput] = useState<string>('');
  const [targetDailyFocusHours, setTargetDailyFocusHours] = useState<string>('8.0');
  const [commitmentNotes, setCommitmentNotes] = useState<string>('');
  const [isSubmittingSprint, setIsSubmittingSprint] = useState<boolean>(false);

  // Live Countdown Ticker
  const [timerPhase, setTimerPhase] = useState<'upcoming' | 'active' | 'completed'>('active');
  const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0 });
  const [sprintTotalFocusHours, setSprintTotalFocusHours] = useState<number>(0);

  // Modals & Section Toggles
  const [showWeeklyModal, setShowWeeklyModal] = useState<boolean>(false);
  const [weeklyDigest, setWeeklyDigest] = useState<WeeklyDigest | null>(null);
  const [isChallengesExpanded, setIsChallengesExpanded] = useState<boolean>(false);

  const autoRunTriggered = useRef<boolean>(false);

  const getApiKey = () => {
    return (
      (import.meta as any).env?.VITE_GEMINI_API_KEY ||
      (import.meta as any).env?.GEMINI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      ''
    );
  };

  useEffect(() => {
    let interval: any = null;
    if (isGeneratingSynthesis) {
      interval = setInterval(() => setSynthesisSeconds((s) => s + 1), 1000);
    } else {
      setSynthesisSeconds(0);
      clearInterval(interval);
    }
    return () => clearInterval(interval);
  }, [isGeneratingSynthesis]);

  // Window Focus Real-Time Sync
  useEffect(() => {
    const handleSync = () => {
      calculateCrossPillarMetrics(selectedDate);
      fetchChallenges();
      loadDailyTokenUsage();
    };
    window.addEventListener('focus', handleSync);
    return () => window.removeEventListener('focus', handleSync);
  }, [selectedDate, userId]);

  useEffect(() => {
    fetchUserProfileAndPersona();
    fetchChallenges();
    fetchLatestBodyMetrics();
    loadStreakData();
    loadDailyTokenUsage();
    initCrossPillarEngine();
  }, [userId, selectedDate]);

  // Real-Time Countdown Ticker
  useEffect(() => {
    if (!activeChallenge || !activeChallenge.start_date || !activeChallenge.target_date) return;

    const updateTimer = () => {
      const startMs = new Date(activeChallenge.start_date).getTime();
      const endMs = new Date(activeChallenge.target_date).getTime();
      const nowMs = Date.now();

      if (nowMs < startMs) {
        setTimerPhase('upcoming');
        setTimeLeft(calculateDiffParts(startMs - nowMs));
      } else if (nowMs >= startMs && nowMs < endMs) {
        setTimerPhase('active');
        setTimeLeft(calculateDiffParts(endMs - nowMs));
      } else {
        setTimerPhase('completed');
        setTimeLeft({ days: 0, hours: 0, minutes: 0, seconds: 0 });
        if (activeChallenge.is_active && activeChallenge.id) {
          handleAutoSprintCompletion(activeChallenge.id);
        }
      }
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [activeChallenge]);

  const handleAutoSprintCompletion = async (challengeId: string) => {
    await supabase.from('challenges').update({ is_active: false, status: 'completed' }).eq('id', challengeId);
    fetchChallenges();
  };

  const calculateDiffParts = (diffMs: number) => {
    if (diffMs <= 0) return { days: 0, hours: 0, minutes: 0, seconds: 0 };
    return {
      days: Math.floor(diffMs / (1000 * 60 * 60 * 24)),
      hours: Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60)),
      minutes: Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60)),
      seconds: Math.floor((diffMs % (1000 * 60)) / 1000),
    };
  };

  const loadDailyTokenUsage = () => {
    const today = getLocalDateString();
    const stored = localStorage.getItem(`zeno_tokens_${userId}_${today}`);
    if (stored) {
      try {
        setTokenUsage(JSON.parse(stored));
      } catch (e) {}
    }
  };

  const updateTokenStorage = (tokensAdded: number) => {
    const today = getLocalDateString();
    setTokenUsage((prev) => {
      const updated: DailyTokenUsage = {
        usedTokens: prev.usedTokens + tokensAdded,
        dailyBudget: DAILY_TOKEN_BUDGET,
        lastCallTokens: tokensAdded,
      };
      localStorage.setItem(`zeno_tokens_${userId}_${today}`, JSON.stringify(updated));
      return updated;
    });
  };

  const fetchUserProfileAndPersona = async () => {
    const { data } = await supabase
      .from('profiles')
      .select('ai_coaching_persona, current_weight_kg, target_weight_kg')
      .eq('id', userId)
      .maybeSingle();

    if (data) {
      if (data.ai_coaching_persona) setAiPersona(data.ai_coaching_persona);
      const cW = parseFloat(String(data.current_weight_kg || '75'));
      const tW = parseFloat(String(data.target_weight_kg || '70'));
      setUserWeightKg(cW);
      setUserTargetWeightKg(tW);
      if (tW > cW) setTransformationPhase('muscle_gain');
      else if (tW < cW) setTransformationPhase('fat_loss');
      else setTransformationPhase('recomposition');
    }
  };

  const fetchLatestBodyMetrics = async () => {
    const { data } = await supabase
      .from('body_metrics')
      .select('weight_kg, target_weight_kg')
      .eq('user_id', userId)
      .order('log_date', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (data) {
      const w = parseFloat(String(data.weight_kg));
      if (!isNaN(w) && w > 0) {
        setUserWeightKg(w);
        if (!startWeightInput) setStartWeightInput(String(w));
      }
      if (data.target_weight_kg) {
        const tw = parseFloat(String(data.target_weight_kg));
        setUserTargetWeightKg(tw);
        if (!targetWeightInput) setTargetWeightInput(String(tw));
      }
    }
  };

  const loadStreakData = () => {
    const cached = localStorage.getItem(`zeno_streak_state_${userId}`);
    if (cached) {
      try {
        setStreakState(JSON.parse(cached));
      } catch (e) {}
    }
  };

  const initCrossPillarEngine = async () => {
    const metrics = await calculateCrossPillarMetrics(selectedDate);
    fetchWeeklyProgressDigest(selectedDate);

    const cachedReport = localStorage.getItem(`zeno_dashboard_synthesis_${userId}_${selectedDate}`);
    if (cachedReport) {
      try {
        const parsed = JSON.parse(cachedReport);
        setAiSynthesis(parsed);
        setSynthesisElapsedSecs(parsed.generation_sec || null);
        return;
      } catch (e) {}
    } else {
      setAiSynthesis(null);
      setSynthesisElapsedSecs(null);
    }

    if (!autoRunTriggered.current && selectedDate === getLocalDateString()) {
      autoRunTriggered.current = true;
      runDailySynthesis(metrics);
    }
  };

  // Cross-Pillar Multi-Day Aggregator
  const calculateCrossPillarMetrics = async (dateStr: string): Promise<CrossPillarMetrics> => {
    const yesterdayStr = addDaysToLocalDate(dateStr, -1);
    const trailing7StartStr = addDaysToLocalDate(dateStr, -6);

    const [
      { data: dietTargetsDb },
      { data: foodLogsDb },
      { data: bodyMetricsDb },
      { data: workoutsDb },
      { data: restDayLogsDb },
      { data: habitsDb },
      { data: habitLogsDb },
      { data: todayDailyLogsDb },
      { data: yesterdayDailyLogsDb },
      { data: weeklyFoodRange },
      { data: weeklyWorkoutsRange },
      { data: weeklyHabitsRange },
      { data: weeklyDailyLogsRange },
    ] = await Promise.all([
      supabase.from('diet_targets').select('*').eq('user_id', userId).eq('log_date', dateStr).maybeSingle(),
      supabase.from('food_logs').select('*').eq('user_id', userId).eq('log_date', dateStr),
      supabase.from('body_metrics').select('target_calorie_burn').eq('user_id', userId).eq('log_date', dateStr).maybeSingle(),
      supabase.from('daily_workout_logs').select('*').eq('user_id', userId).eq('log_date', dateStr),
      supabase.from('rest_day_logs').select('*').eq('user_id', userId).eq('log_date', dateStr).maybeSingle(),
      supabase.from('habits').select('*').eq('user_id', userId),
      supabase.from('habit_logs').select('*').eq('user_id', userId).eq('log_date', dateStr),
      supabase.from('daily_logs').select('*').eq('user_id', userId).eq('log_date', dateStr).maybeSingle(),
      supabase.from('daily_logs').select('*').eq('user_id', userId).eq('log_date', yesterdayStr).maybeSingle(),
      supabase.from('food_logs').select('calories, protein_g').eq('user_id', userId).gte('log_date', trailing7StartStr).lte('log_date', dateStr),
      supabase.from('daily_workout_logs').select('calories_burned, is_completed').eq('user_id', userId).gte('log_date', trailing7StartStr).lte('log_date', dateStr),
      supabase.from('habit_logs').select('logged_duration_mins').eq('user_id', userId).gte('log_date', trailing7StartStr).lte('log_date', dateStr),
      supabase.from('daily_logs').select('screen_time_hours').eq('user_id', userId).gte('log_date', trailing7StartStr).lte('log_date', dateStr),
    ]);

    // Fuel Aggregations
    const targetCals = dietTargetsDb?.daily_calories || 2199;
    const targetProtein = Number(dietTargetsDb?.protein_grams) || 150;
    const consumedCals = (foodLogsDb || []).reduce((acc, i) => acc + (Number(i.calories) || 0), 0);
    const consumedProtein = (foodLogsDb || []).reduce((acc, i) => acc + (Number(i.protein_g) || 0), 0);
    const consumedCarbs = (foodLogsDb || []).reduce((acc, i) => acc + (Number(i.carbs_g) || 0), 0);
    const consumedFat = (foodLogsDb || []).reduce((acc, i) => acc + (Number(i.fat_g) || 0), 0);
    const consumedFiber = (foodLogsDb || []).reduce((acc, i) => acc + (Number(i.fiber_g) || 0), 0);

    const foodItemsSummary = (foodLogsDb || []).map((f) => `${f.meal_slot}: ${f.food_name} (${f.calories} kcal, ${f.protein_g}g P)`);

    let dietScore = 0;
    if (consumedCals > 0) {
      const calRatio = Math.min(1.0, consumedCals / targetCals);
      const proteinRatio = Math.min(1.0, consumedProtein / targetProtein);
      dietScore = Math.round((calRatio * 0.5 + proteinRatio * 0.5) * 100);
    }

    // Physical Training Aggregations
    const isRestDayActive = !!restDayLogsDb || localStorage.getItem(`zeno_rest_day_${userId}_${dateStr}`) === 'true';
    const targetBurn = bodyMetricsDb?.target_calorie_burn || 500;
    const actualBurn = (workoutsDb || []).filter((w) => w.is_completed).reduce((acc, w) => acc + (w.calories_burned || 0), 0);
    const workoutsCount = (workoutsDb || []).filter((w) => w.is_completed).length;
    const completedWorkoutsList = (workoutsDb || []).filter((w) => w.is_completed).map((w) => w.exercise_name || 'Workout Session');

    let workoutScore = 0;
    if (isRestDayActive) {
      workoutScore = 100;
    } else if (actualBurn > 0) {
      workoutScore = Math.min(100, Math.round((actualBurn / targetBurn) * 100));
    }

    // Habit & Deep Focus Aggregations
    const allHabits = habitsDb || [];
    const totalHabits = allHabits.length;
    const completedLogs = (habitLogsDb || []).filter((h) => h.is_completed);
    const completedHabitIds = new Set(completedLogs.map((l) => l.habit_id));
    const completedHabitsCount = completedLogs.length;
    const totalFocusMins = (habitLogsDb || []).reduce((acc, h) => acc + (h.logged_duration_mins || 0), 0);

    const completedHabitsList = allHabits.filter((h) => completedHabitIds.has(h.id)).map((h) => h.title);
    const pendingHabitsList = allHabits.filter((h) => !completedHabitIds.has(h.id)).map((h) => h.title);

    let habitScore = 0;
    if (totalHabits > 0 || totalFocusMins > 0) {
      const checklistRatio = totalHabits > 0 ? completedHabitsCount / totalHabits : 0;
      const focusRatio = Math.min(1.0, totalFocusMins / (8 * 60));
      habitScore = Math.round((checklistRatio * 0.6 + focusRatio * 0.4) * 100);
    }

    // Sleep & Digital Attention Telemetry
    let sleepHours = todayDailyLogsDb?.sleep_hours || 0;
    let screenHours = todayDailyLogsDb?.screen_time_hours || 0;
    const yesterdaySleep = yesterdayDailyLogsDb?.sleep_hours || 0;
    const yesterdayScreen = yesterdayDailyLogsDb?.screen_time_hours || 0;
    let isSleepFallback = false;

    if (sleepHours <= 0 && yesterdaySleep > 0) {
      sleepHours = yesterdaySleep;
      isSleepFallback = true;
    }

    const sleepScore = Math.min(100, Math.round((sleepHours / 7.5) * 100));
    const screenPenalty = screenHours > 3.5 ? (screenHours - 3.5) * 10 : 0;
    const recoveryScore = Math.max(0, Math.round(sleepScore - screenPenalty));

    // Trailing 7-Day Rolling Averages
    const totalWeeklyCals = (weeklyFoodRange || []).reduce((acc, f) => acc + (Number(f.calories) || 0), 0);
    const totalWeeklyProtein = (weeklyFoodRange || []).reduce((acc, f) => acc + (Number(f.protein_g) || 0), 0);
    const totalWeeklyBurn = (weeklyWorkoutsRange || []).filter((w) => w.is_completed).reduce((acc, w) => acc + (w.calories_burned || 0), 0);
    const totalWeeklyFocusMins = (weeklyHabitsRange || []).reduce((acc, h) => acc + (h.logged_duration_mins || 0), 0);
    const totalWeeklyScreenHours = (weeklyDailyLogsRange || []).reduce((acc, d) => acc + (d.screen_time_hours || 0), 0);

    const sevenDayAvgCalories = Math.round(totalWeeklyCals / 7);
    const sevenDayAvgProtein = parseFloat((totalWeeklyProtein / 7).toFixed(1));
    const sevenDayAvgBurn = Math.round(totalWeeklyBurn / 7);
    const sevenDayAvgFocusHours = parseFloat(((totalWeeklyFocusMins / 60) / 7).toFixed(1));
    const sevenDayAvgScreenHours = parseFloat((totalWeeklyScreenHours / 7).toFixed(1));
    const weeklyWorkoutsCount = (weeklyWorkoutsRange || []).filter((w) => w.is_completed).length;

    const compositeMomentum = Math.round(
      dietScore * 0.35 + workoutScore * 0.35 + habitScore * 0.30
    );

    const calculated: CrossPillarMetrics = {
      dietScore,
      workoutScore,
      habitScore,
      recoveryScore,
      momentumScore: compositeMomentum,
      caloriesConsumed: consumedCals,
      caloriesTarget: targetCals,
      proteinConsumed: parseFloat(consumedProtein.toFixed(1)),
      proteinTarget: targetProtein,
      carbsConsumed: consumedCarbs,
      fatConsumed: consumedFat,
      fiberConsumed: consumedFiber,
      workoutsCompleted: workoutsCount,
      caloriesBurned: actualBurn,
      burnTarget: targetBurn,
      isRestDay: isRestDayActive,
      habitsCompleted: completedHabitsCount,
      totalHabits,
      totalFocusMins,
      sleepHoursLogged: sleepHours,
      screenTimeLogged: screenHours,
      yesterdaySleepHours: yesterdaySleep,
      yesterdayScreenHours: yesterdayScreen,
      isSleepFromYesterdayFallback: isSleepFallback,
      lastDataLoggedTimestamp: Date.now(),
      sevenDayAvgCalories,
      sevenDayAvgProtein,
      sevenDayAvgBurn,
      sevenDayAvgFocusHours,
      sevenDayAvgScreenHours,
      weeklyWorkoutsCount,
      foodLogsList: foodItemsSummary,
      completedHabitsList,
      pendingHabitsList,
      completedWorkoutsList,
    };

    setPillarMetrics(calculated);
    return calculated;
  };

  const fetchWeeklyProgressDigest = async (dateStr: string) => {
    const startDate = addDaysToLocalDate(dateStr, -6);
    const [
      { data: weeklyFood },
      { data: weeklyWorkouts },
      { data: weeklyHabitLogs }
    ] = await Promise.all([
      supabase.from('food_logs').select('calories, protein_g').eq('user_id', userId).gte('log_date', startDate).lte('log_date', dateStr),
      supabase.from('daily_workout_logs').select('calories_burned, is_completed').eq('user_id', userId).gte('log_date', startDate).lte('log_date', dateStr),
      supabase.from('habit_logs').select('logged_duration_mins, is_completed').eq('user_id', userId).gte('log_date', startDate).lte('log_date', dateStr),
    ]);

    const totalCals = (weeklyFood || []).reduce((acc, i) => acc + (Number(i.calories) || 0), 0);
    const totalProtein = (weeklyFood || []).reduce((acc, i) => acc + (Number(i.protein_g) || 0), 0);
    const totalBurn = (weeklyWorkouts || []).filter((w) => w.is_completed).reduce((acc, w) => acc + (w.calories_burned || 0), 0);
    const totalMins = (weeklyHabitLogs || []).reduce((acc, h) => acc + (h.logged_duration_mins || 0), 0);

    const avgCals = Math.round(totalCals / 7);
    const avgProtein = parseFloat((totalProtein / 7).toFixed(1));
    const totalFocusHrs = parseFloat((totalMins / 60).toFixed(1));
    const completedWorkouts = (weeklyWorkouts || []).filter((w) => w.is_completed).length;

    let rankBadge: 'Diamond' | 'Gold' | 'Silver' | 'Bronze' = 'Bronze';
    const compScore = Math.min(100, Math.round(((avgCals > 1200 ? 30 : 15) + (completedWorkouts >= 4 ? 35 : 20) + (totalFocusHrs >= 20 ? 35 : 15))));

    if (compScore >= 90) rankBadge = 'Diamond';
    else if (compScore >= 75) rankBadge = 'Gold';
    else if (compScore >= 60) rankBadge = 'Silver';

    setWeeklyDigest({
      startDate,
      endDate: dateStr,
      avgCalories: avgCals,
      avgProtein,
      totalWorkouts: completedWorkouts,
      totalBurnCals: totalBurn,
      totalFocusHours: totalFocusHrs,
      compositeScore: compScore,
      rankBadge,
    });
  };

  // Master Unified Multi-Day Comparative AI Synthesis Engine
  const runDailySynthesis = async (metricsToUse?: CrossPillarMetrics) => {
    setIsGeneratingSynthesis(true);
    const startTime = Date.now();
    const metrics = metricsToUse || pillarMetrics;
    const currentTimeStr = formatTo12Hour(getLocalTimeString());
    const currentPhase = getCurrentPhaseOfDay();
    const isToday = selectedDate === getLocalDateString();

    const calDelta = metrics.caloriesTarget - metrics.caloriesConsumed;
    const proteinDelta = parseFloat((metrics.proteinTarget - metrics.proteinConsumed).toFixed(1));
    const burnDelta = metrics.burnTarget - metrics.caloriesBurned;
    const focusHoursLogged = (metrics.totalFocusMins / 60).toFixed(1);
    const screenDeltaTodayVsYesterday = parseFloat((metrics.screenTimeLogged - metrics.yesterdayScreenHours).toFixed(1));
    const sprintDaysElapsed = activeChallenge?.start_date 
      ? Math.max(1, Math.round((Date.now() - new Date(activeChallenge.start_date).getTime()) / (1000 * 60 * 60 * 24)))
      : 1;

    try {
      const apiKey = getApiKey();
      if (!apiKey) {
        setIsGeneratingSynthesis(false);
        return;
      }

      const ai = new GoogleGenAI({ apiKey });
      const prompt = `You are UyirMei's Chief Performance Physiologist and Executive Performance Coach.
USER PROFILE COACHING PERSONA: "${aiPersona}" (You MUST write your entire response adhering strictly to the tone, vocabulary, and standards of this persona).

AUDIT CONTEXT & TEMPORAL SNAPSHOT:
- Target Date: ${selectedDate} (${isToday ? 'LIVE CURRENT DAY' : 'HISTORICAL ARCHIVE DATE'})
- System Time: ${currentTimeStr} (${getUserTimezone()}) | Current Phase: ${currentPhase.name}
- Active Sprint: "${activeChallenge?.title || 'Daily Protocol'}" (Day ${sprintDaysElapsed} of ${activeChallenge?.duration_days || 30})
- Primary Trajectory: ${transformationPhase === 'muscle_gain' ? 'HYPERTROPHY & SURPLUS' : transformationPhase === 'recomposition' ? 'RECOMPOSITION' : 'CALORIC DEFICIT'}

VERIFIED CROSS-PILLAR TELEMETRY & MULTI-DAY COMPARATIVE DATA:

1. FUEL & NUTRITION:
   - Energy: ${metrics.caloriesConsumed} / ${metrics.caloriesTarget} kcal (Delta: ${calDelta > 0 ? `-${calDelta} kcal remaining` : `+${Math.abs(calDelta)} kcal surplus`})
   - Protein: ${metrics.proteinConsumed}g / ${metrics.proteinTarget}g (Delta: ${proteinDelta > 0 ? `-${proteinDelta}g remaining` : 'Target Secured'})
   - 7-Day Average: ${metrics.sevenDayAvgCalories} kcal/day | ${metrics.sevenDayAvgProtein}g protein/day
   - Meals Logged: ${metrics.foodLogsList.join('; ') || 'No meals logged yet today'}

2. PHYSICAL TRAINING:
   - Protocol: ${metrics.isRestDay ? 'ACTIVE REST & MUSCULAR RECOVERY (100% adherence)' : `${metrics.workoutsCompleted} workout session(s) completed`}
   - Caloric Burn: ${metrics.isRestDay ? 'Recovery Protocol' : `${metrics.caloriesBurned} / ${metrics.burnTarget} kcal burned (${burnDelta > 0 ? `-${burnDelta} kcal remaining` : 'Burn Secured'})`}
   - 7-Day Volume: ${metrics.weeklyWorkoutsCount} sessions completed (Avg: ${metrics.sevenDayAvgBurn} kcal/day)
   - Workouts Today: ${metrics.completedWorkoutsList.join(', ') || 'None'}

3. MIND, DISCIPLINE & HABIT EXECUTION:
   - Habit Adherence: ${metrics.habitsCompleted} / ${metrics.totalHabits} non-negotiables completed (${metrics.habitScore}%)
   - Completed Habits: ${metrics.completedHabitsList.join(', ') || 'None completed yet'}
   - PENDING / SKIPPED HABITS (CRITICAL): ${metrics.pendingHabitsList.join(', ') || 'All daily non-negotiables completed'}
   - Deep Focus Time: ${focusHoursLogged}h logged today against the 8.0h/day benchmark (7-Day Avg: ${metrics.sevenDayAvgFocusHours}h/day)

4. RECOVERY & DIGITAL ATTENTION:
   - Sleep: ${metrics.sleepHoursLogged}h logged (Standard: 7.5h) [${metrics.isSleepFromYesterdayFallback ? 'Prior night baseline' : 'Recorded today'}]
   - Screen Time: ${metrics.screenTimeLogged}h on ${selectedDate} vs ${metrics.yesterdayScreenHours}h yesterday vs ${metrics.sevenDayAvgScreenHours}h weekly average (Delta: ${screenDeltaTodayVsYesterday > 0 ? `+${screenDeltaTodayVsYesterday}h higher` : `${Math.abs(screenDeltaTodayVsYesterday)}h lower`})

EVIDENCE-BASED COACHING & FACT-CHECKING DIRECTIVES:
1. HABIT & MIND INTEGRATION (MANDATORY): You MUST evaluate the trainee's habit execution. If habits are pending (${metrics.pendingHabitsList.join(', ') || 'None'}), call them out by name and diagnose why focus time (${focusHoursLogged}h vs 8.0h standard) is on track or lagging.
2. 4-PILLAR EQUAL COVERAGE: Do not focus solely on diet/workouts. The diagnosis and roadmap must balance Fuel (Diet), Body (Training), Mind (Habits/Deep Focus), and Recovery (Sleep/Screen).
3. STRATEGIC ROADMAP STRUCTURE (Exactly 2 sentences):
   - Sentence 1: Directives to close remaining calorie/protein/workout burn gaps.
   - Sentence 2: Directives to close cognitive focus gaps and execute specific pending habits (${metrics.pendingHabitsList.slice(0, 2).join(' & ') || 'daily focus blocks'}).
4. STRICT 3-WAY ACTION PROTOCOL (Exactly 3 directives, <7 words each, starting with an active verb):
   - Item 1 [Fuel]: Command the next meal/protein target.
   - Item 2 [Body]: Command physical movement or active recovery.
   - Item 3 [Mind/Habit]: Command a specific pending habit by name or deep focus session (e.g., "${metrics.pendingHabitsList[0] ? `Complete ${metrics.pendingHabitsList[0]}` : 'Execute 45m deep focus block'}").

Return ONLY a valid JSON object matching this schema:
{
  "conditionStatus": "Peak Condition" | "Moderate Momentum" | "Needs Realignment",
  "readinessScore": integer (0 to 100),
  "statusHeadline": "Short headline referencing key Fuel, Workout, AND Habit metrics",
  "historicalComparativeDiagnostic": "2-3 dense sentences analyzing calories, protein, workout burn, AND habit completion vs 7-day averages.",
  "digitalAttentionAndRecoveryAudit": "2 concise sentences correlating screen time vs sleep vs cognitive focus hours.",
  "strategicRoadmap": "2 actionable sentences: Sentence 1 for Fuel/Body, Sentence 2 for Mind/Pending Habits.",
  "actionProtocol": [
    "Fuel directive (<7 words)",
    "Body directive (<7 words)",
    "Mind/Habit directive (<7 words)"
  ],
  "circadianDirective": "1 concise sentence calibrated to circadian energy and current hour."
}`;

      const response: any = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: prompt,
        })
      );

      const totalTokens = response?.usageMetadata?.totalTokenCount || 380;
      updateTokenStorage(totalTokens);

      const elapsedSec = parseFloat(((Date.now() - startTime) / 1000).toFixed(1));
      let cleanText = response.text || '';
      cleanText = cleanText.replace(/```json/g, '').replace(/```/g, '').trim();
      const match = cleanText.match(/\{[\s\S]*\}/);

      if (match) {
        const result = JSON.parse(match[0]);
        const finalObj: AiSynthesisResult = {
          conditionStatus: result.conditionStatus || 'Moderate Momentum',
          readinessScore: result.readinessScore || metrics.momentumScore,
          statusHeadline: result.statusHeadline || `Momentum: ${metrics.momentumScore}% • Protein: ${metrics.proteinConsumed}/${metrics.proteinTarget}g • Habits: ${metrics.habitsCompleted}/${metrics.totalHabits}`,
          historicalComparativeDiagnostic: result.historicalComparativeDiagnostic || `Fuel sits at ${metrics.caloriesConsumed}/${metrics.caloriesTarget} kcal with ${metrics.habitsCompleted}/${metrics.totalHabits} habits checked and ${focusHoursLogged}h focus logged (7-day average: ${metrics.sevenDayAvgFocusHours}h).`,
          digitalAttentionAndRecoveryAudit: result.digitalAttentionAndRecoveryAudit || `Screen time is logged at ${metrics.screenTimeLogged}h (${screenDeltaTodayVsYesterday >= 0 ? `+${screenDeltaTodayVsYesterday}h vs yesterday` : `${Math.abs(screenDeltaTodayVsYesterday)}h lower`}) across ${focusHoursLogged}h deep work.`,
          strategicRoadmap: result.strategicRoadmap || `Target ${proteinDelta > 0 ? `${proteinDelta}g protein` : 'clean fuel'} for your next intake. Lock in your scheduled focus block and execute pending habits (${metrics.pendingHabitsList.slice(0, 2).join(', ') || 'non-negotiables'}).`,
          actionProtocol: result.actionProtocol || [
            'Hit remaining protein quota',
            'Complete scheduled physical workout',
            metrics.pendingHabitsList[0] ? `Complete ${metrics.pendingHabitsList[0]}` : 'Execute 45m deep focus block'
          ],
          circadianDirective: result.circadianDirective || 'Prioritize hydration and clean fuel to sustain cognitive stamina.',
          generated_at_time_str: currentTimeStr,
          generated_at_timestamp: Date.now(),
          generation_sec: elapsedSec,
        };

        setAiSynthesis(finalObj);
        setSynthesisElapsedSecs(elapsedSec);
        localStorage.setItem(`zeno_dashboard_synthesis_${userId}_${selectedDate}`, JSON.stringify(finalObj));
      }
    } catch (err) {
      console.error('Synthesis error:', err);
    } finally {
      setIsGeneratingSynthesis(false);
    }
  };

  const fetchChallenges = async () => {
    const { data } = await supabase
      .from('challenges')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (data) {
      const active = data.find((c) => c.is_active === true) || null;
      setActiveChallenge(active);
      setCompletedChallenges(data.filter((c) => c.is_active === false && c.status === 'completed'));
      setArchivedChallenges(data.filter((c) => c.is_active === false && c.status !== 'completed'));

      if (active && active.start_date && active.target_date) {
        fetchSprintTelemetry(active);
      }
    }
  };

  const fetchSprintTelemetry = async (challenge: Challenge) => {
    const startStr = challenge.start_date.split('T')[0];
    const endStr = challenge.target_date.split('T')[0];

    const { data: logs } = await supabase
      .from('habit_logs')
      .select('logged_duration_mins')
      .eq('user_id', userId)
      .gte('log_date', startStr)
      .lte('log_date', endStr);

    const totalMins = (logs || []).reduce((acc, l) => acc + (l.logged_duration_mins || 0), 0);
    setSprintTotalFocusHours(parseFloat((totalMins / 60).toFixed(1)));
  };

  const handleDurationDaysChange = (days: number) => {
    setSprintDurationDays(days);
    if (days > 0 && startDateStr) {
      setTargetDateStr(addDaysToLocalDate(startDateStr, days));
    }
  };

  const handleTargetDateChange = (dateVal: string) => {
    setTargetDateStr(dateVal);
    if (dateVal && startDateStr) {
      const startMs = new Date(startDateStr).getTime();
      const endMs = new Date(dateVal).getTime();
      const calculatedDays = Math.max(1, Math.round((endMs - startMs) / (1000 * 60 * 60 * 24)));
      setSprintDurationDays(calculatedDays);
    }
  };

  const startNewCustomSprint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!startDateStr || !targetDateStr) return;
    setIsSubmittingSprint(true);

    try {
      if (activeChallenge?.id) {
        await supabase
          .from('challenges')
          .update({ is_active: false, status: 'archived' })
          .eq('id', activeChallenge.id);
      }

      let title = newChallengeTitle.trim();
      if (!title) {
        if (newChallengeType === 'weight') {
          title = (startWeightInput && targetWeightInput)
            ? `${transformationPhase === 'muscle_gain' ? 'Hypertrophy Mass' : 'Lean Recomp'}: ${startWeightInput}kg → ${targetWeightInput}kg`
            : `30-Day Weight Sprint`;
        } else if (newChallengeType === 'habit') {
          title = `30-Day Deep Focus Sprint (8h Daily)`;
        } else if (newChallengeType === 'unified') {
          title = `30-Day Unified Sovereign Protocol`;
        } else {
          title = `30-Day Goal Sprint`;
        }
      }

      const newChallengePayload: Partial<Challenge> = {
        user_id: userId,
        challenge_type: newChallengeType,
        title,
        start_date: new Date(startDateStr).toISOString(),
        target_date: new Date(targetDateStr).toISOString(),
        duration_days: sprintDurationDays,
        start_weight_kg: (newChallengeType === 'weight' || newChallengeType === 'unified') && startWeightInput ? parseFloat(startWeightInput) : undefined,
        target_weight_kg: (newChallengeType === 'weight' || newChallengeType === 'unified') && targetWeightInput ? parseFloat(targetWeightInput) : undefined,
        target_daily_focus_hours: (newChallengeType === 'habit' || newChallengeType === 'unified') ? parseFloat(targetDailyFocusHours) || 8 : undefined,
        commitment_notes: commitmentNotes.trim() || undefined,
        is_active: true,
        status: 'active',
      };

      const { data, error } = await supabase.from('challenges').insert(newChallengePayload).select().single();

      if (error) {
        alert(`Sprint Launch Error: ${error.message}. Ensure challenges table RLS policies are active.`);
      } else if (data) {
        setNewChallengeTitle('');
        setCommitmentNotes('');
        await fetchChallenges();
      }
    } catch (err: any) {
      alert(`Unexpected error: ${err?.message || 'Failed to start sprint'}`);
    } finally {
      setIsSubmittingSprint(false);
    }
  };

  const stopAndArchiveChallenge = async () => {
    if (!activeChallenge?.id) return;
    if (!window.confirm('Stop and archive current active sprint?')) return;
    await supabase.from('challenges').update({ is_active: false, status: 'archived' }).eq('id', activeChallenge.id);
    fetchChallenges();
  };

  const deleteChallenge = async (id: string) => {
    if (!confirm('Permanently delete this sprint record?')) return;
    await supabase.from('challenges').delete().eq('id', id);
    fetchChallenges();
  };

  // Sprint Telemetry Progress Calculations (Loss & Gain Adaptive)
  const startW = activeChallenge?.start_weight_kg;
  const targetW = activeChallenge?.target_weight_kg;
  const hasWeightTargets = typeof startW === 'number' && typeof targetW === 'number';
  const isSprintGain = hasWeightTargets && targetW > startW;
  
  const totalWeightDelta = hasWeightTargets ? Math.max(0.1, Math.abs(targetW - startW)) : 0;
  const actualWeightProgress = hasWeightTargets 
    ? isSprintGain 
      ? Math.max(0, userWeightKg - startW) 
      : Math.max(0, startW - userWeightKg)
    : 0;

  const weightProgressPct = hasWeightTargets ? Math.min(100, Math.round((actualWeightProgress / totalWeightDelta) * 100)) : 0;
  const kgRemaining = hasWeightTargets ? Math.max(0, parseFloat(Math.abs(userWeightKg - targetW).toFixed(2))) : 0;

  let timeElapsedPct = 0;
  if (activeChallenge?.start_date && activeChallenge?.target_date) {
    const sMs = new Date(activeChallenge.start_date).getTime();
    const eMs = new Date(activeChallenge.target_date).getTime();
    const nowMs = Date.now();
    timeElapsedPct = Math.min(100, Math.max(0, Math.round(((nowMs - sMs) / (eMs - sMs)) * 100)));
  }

  const getPaceBadge = () => {
    if ((activeChallenge?.challenge_type === 'weight' || activeChallenge?.challenge_type === 'unified') && hasWeightTargets) {
      if (weightProgressPct >= timeElapsedPct + 5) return { label: '🚀 Ahead of Target Pace', style: 'bg-emerald-100 text-emerald-900 border-emerald-300' };
      if (weightProgressPct >= timeElapsedPct - 5) return { label: '⚡ On Track with Goal', style: 'bg-indigo-100 text-indigo-900 border-indigo-300' };
      return { label: '⚠️ Behind Target Pace', style: 'bg-amber-100 text-amber-900 border-amber-300' };
    }
    return { label: '⚡ Sprint Active', style: 'bg-emerald-100 text-emerald-900 border-emerald-300' };
  };

  const sprintPace = getPaceBadge();
  const currentPhase = getCurrentPhaseOfDay();
  const isSelectedDateToday = selectedDate === getLocalDateString();

  const getNextTacticalMove = () => {
    const hour = new Date().getHours();
    const pRemaining = pillarMetrics.proteinTarget - pillarMetrics.proteinConsumed;
    const focusHours = (pillarMetrics.totalFocusMins / 60).toFixed(1);

    if (!isSelectedDateToday) {
      return {
        title: `Historical Summary for ${selectedDate}`,
        action: `Reviewing archive data for ${selectedDate}. Momentum reached ${pillarMetrics.momentumScore}% with ${pillarMetrics.caloriesConsumed} kcal and ${focusHours}h focus logged.`,
        icon: '📅'
      };
    }

    if (hour < 12) {
      return {
        title: 'Morning Launch Protocol',
        action: `Hydrate with 500ml water and anchor your morning with 30g+ protein to fuel ${transformationPhase === 'muscle_gain' ? 'muscle hypertrophy' : 'metabolic preservation'}.`,
        icon: '🌅'
      };
    } else if (hour < 17) {
      if (pRemaining > 45) {
        return {
          title: 'Midday Protein Anchor',
          action: `You have ${pRemaining.toFixed(0)}g protein remaining today. Add eggs, paneer, or whey to your afternoon intake.`,
          icon: '🥗'
        };
      }
      return {
        title: 'Deep Focus Block',
        action: `Logged ${focusHours}h focus so far today. Execute a dedicated 45-minute focus session before the evening transition.`,
        icon: '⚡'
      };
    } else if (hour < 21) {
      if (!pillarMetrics.isRestDay && pillarMetrics.workoutsCompleted === 0) {
        return {
          title: 'Evening Physical Forge',
          action: 'Complete your planned physical workout set or log active rest recovery.',
          icon: '🏋️'
        };
      }
      return {
        title: 'Dinner & Recovery Fuel',
        action: 'Hit your final macro budget and initiate digital screen wind-down.',
        icon: '🥗'
      };
    } else {
      return {
        title: 'Night Recovery Wind-Down',
        action: 'Power down screens, record daily reflection note, and target 7.5h restorative sleep.',
        icon: '🛌'
      };
    }
  };

  const nextMove = getNextTacticalMove();

  return (
    <div className="space-y-4 sm:space-y-6">
      
      {/* ========================================================================= */}
      {/* 1. TOP BAR: LIVE COMMAND HEADER & INTERACTIVE DATE NAVIGATOR              */}
      {/* ========================================================================= */}
      <div className="space-y-3">
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-13 h-13 bg-emerald-100 text-emerald-950 rounded-2xl flex items-center justify-center text-xl font-black shrink-0 shadow-2xs">
              {pillarMetrics.momentumScore}%
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap mb-0.5">
                <span className="text-sm font-bold text-slate-900">Executive Momentum</span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${currentPhase.color}`}>
                  {currentPhase.icon} {isSelectedDateToday ? currentPhase.name : 'Historical Archive'}
                </span>
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                  {transformationPhase === 'muscle_gain' ? '💪 Hypertrophy' : transformationPhase === 'recomposition' ? '⚖️ Recomp' : '🔥 Fat Loss'} ({userWeightKg}kg → {userTargetWeightKg}kg)
                </span>
              </div>
              <span className="text-xs text-slate-500 font-medium block truncate">
                Fuel ({pillarMetrics.dietScore}%) • Body ({pillarMetrics.workoutScore}%) • Mind ({pillarMetrics.habitScore}%)
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
            {pillarMetrics.isRestDay && (
              <span className="px-2.5 py-1 bg-amber-50 border border-amber-300 text-amber-950 font-bold text-xs rounded-xl shadow-2xs">
                🛌 Rest Day Active
              </span>
            )}

            <div className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-xl flex items-center gap-1 text-xs font-bold text-slate-800">
              <span>🔥</span>
              <span>{streakState.currentStreak}d Streak</span>
            </div>

            <div className={`px-2.5 py-1 rounded-xl flex items-center gap-1 text-xs font-bold border ${
              streakState.graceShieldActive ? 'bg-amber-50 text-amber-900 border-amber-300 animate-pulse' : 'bg-emerald-50 text-emerald-900 border-emerald-200'
            }`}>
              <span>🛡️</span>
              <span>{streakState.graceShieldActive ? 'Shield Active' : `${streakState.graceShields} Shield`}</span>
            </div>

            <div className="px-2.5 py-1 bg-slate-100 text-slate-700 text-xs font-medium rounded-xl border border-slate-200">
              ⚡ {tokenUsage.usedTokens} / {tokenUsage.dailyBudget.toLocaleString()} tokens
            </div>

            <button
              type="button"
              onClick={() => setShowWeeklyModal(true)}
              className="px-3 py-1 bg-slate-900 hover:bg-black text-white text-xs font-semibold rounded-xl flex items-center gap-1 shadow-2xs cursor-pointer transition-all"
            >
              <span>📊</span>
              <span>7d Digest</span>
            </button>
          </div>
        </div>

        {/* DYNAMIC DATE NAVIGATOR CONTROL BAR */}
        <div className="bg-white p-3 sm:p-3.5 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <span>📅</span>
              <span>Active Telemetry Date:</span>
            </span>
            <span className="text-xs font-bold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-lg border border-emerald-200">
              {selectedDate} {isSelectedDateToday ? '(Today)' : ''}
            </span>
          </div>

          <div className="flex items-center gap-2 self-stretch sm:self-auto justify-between sm:justify-end">
            <button
              type="button"
              onClick={() => setSelectedDate(addDaysToLocalDate(selectedDate, -1))}
              className="px-2.5 py-1 bg-slate-50 hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-semibold rounded-xl cursor-pointer transition-all shadow-2xs"
            >
              ◀ Prev Day
            </button>

            {!isSelectedDateToday && (
              <button
                type="button"
                onClick={() => setSelectedDate(getLocalDateString())}
                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl cursor-pointer transition-all shadow-2xs"
              >
                Today
              </button>
            )}

            <button
              type="button"
              onClick={() => setSelectedDate(addDaysToLocalDate(selectedDate, 1))}
              className="px-2.5 py-1 bg-slate-50 hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-semibold rounded-xl cursor-pointer transition-all shadow-2xs"
            >
              Next Day ▶
            </button>

            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-2.5 py-1 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
            />
          </div>
        </div>

        {/* HIGH-CONTRAST NEXT TACTICAL MOVE CARD */}
        <div className="bg-linear-to-br from-emerald-700 via-teal-800 to-slate-900 p-4 sm:p-5 rounded-2xl text-white shadow-md space-y-2.5 border border-emerald-600/30">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/15 pb-2">
            <span className="text-xs sm:text-sm font-black uppercase tracking-wider text-emerald-200 flex items-center gap-2">
              <span>{nextMove.icon}</span>
              <span>Tactical Directive: {nextMove.title}</span>
            </span>
            <span className="text-[11px] font-bold text-white bg-white/10 px-2.5 py-0.5 rounded-lg border border-white/15 self-start sm:self-auto">
              🕒 {formatTo12Hour(getLocalTimeString())}
            </span>
          </div>

          <p className="text-xs sm:text-sm font-semibold text-emerald-50 leading-relaxed">
            {nextMove.action}
          </p>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 pt-2 border-t border-white/15 text-xs text-emerald-200 font-medium">
            <span>📱 Screen Time: <strong className="text-white">{pillarMetrics.screenTimeLogged}h on {selectedDate}</strong> (Prior Day: {pillarMetrics.yesterdayScreenHours}h)</span>
            <span className="text-[11px] font-bold bg-black/30 px-2 py-0.5 rounded border border-white/10 text-white self-start sm:self-auto">
              {pillarMetrics.screenTimeLogged <= pillarMetrics.yesterdayScreenHours ? '✓ Distraction Controlled' : '⚠️ Screen Time Higher vs Prior'}
            </span>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. 3-PILLAR PULSE CHECK (GLANCEABLE CARDS)                                */}
      {/* ========================================================================= */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          
          {/* FUEL PILLAR */}
          <div className="p-4 bg-white border border-slate-200 rounded-2xl space-y-2 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                <span>🥗</span>
                <span>Fuel & Nutrition</span>
              </span>
              <span className="text-xs font-black text-slate-900">{pillarMetrics.dietScore}%</span>
            </div>
            
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-semibold text-slate-800">
                <span>Calories</span>
                <span>{pillarMetrics.caloriesConsumed} / {pillarMetrics.caloriesTarget} kcal</span>
              </div>
              <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                <div className="bg-emerald-600 h-full rounded-full transition-all" style={{ width: `${Math.min(100, (pillarMetrics.caloriesConsumed / (pillarMetrics.caloriesTarget || 1)) * 100)}%` }} />
              </div>

              <div className="flex justify-between text-xs font-semibold text-slate-800 pt-1">
                <span>Protein (2.0g/kg)</span>
                <span>{pillarMetrics.proteinConsumed} / {pillarMetrics.proteinTarget}g</span>
              </div>
              <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                <div className="bg-slate-800 h-full rounded-full transition-all" style={{ width: `${Math.min(100, (pillarMetrics.proteinConsumed / (pillarMetrics.proteinTarget || 1)) * 100)}%` }} />
              </div>
            </div>
            
            <div className="flex items-center justify-between text-[11px] text-slate-500 font-medium pt-1 border-t border-slate-100">
              <span>7d Avg: {pillarMetrics.sevenDayAvgCalories} kcal</span>
              <span className="font-semibold text-slate-800">
                {pillarMetrics.proteinTarget - pillarMetrics.proteinConsumed > 0 
                  ? `${Math.round(pillarMetrics.proteinTarget - pillarMetrics.proteinConsumed)}g P remaining` 
                  : '✓ Protein Met'}
              </span>
            </div>
          </div>

          {/* BODY PILLAR */}
          <div className="p-4 bg-white border border-slate-200 rounded-2xl space-y-2 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
                <span>🏋️</span>
                <span>Body & Training</span>
              </span>
              <span className="text-xs font-black text-slate-900">{pillarMetrics.workoutScore}%</span>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-semibold text-slate-800">
                <span>Daily Burn</span>
                <span>{pillarMetrics.caloriesBurned} / {pillarMetrics.burnTarget} kcal</span>
              </div>
              <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                <div className="bg-amber-600 h-full rounded-full transition-all" style={{ width: `${Math.min(100, (pillarMetrics.caloriesBurned / (pillarMetrics.burnTarget || 1)) * 100)}%` }} />
              </div>
              <div className="flex items-center justify-between text-xs pt-2">
                <span className="text-slate-500">Workouts Done:</span>
                <span className="font-bold text-slate-900">{pillarMetrics.workoutsCompleted} Sessions</span>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-medium pt-1 border-t border-slate-100">
              <span className="text-slate-500">7d Volume: {pillarMetrics.weeklyWorkoutsCount} sessions</span>
              <span>
                {pillarMetrics.isRestDay ? (
                  <span className="text-amber-800 font-bold">🛌 Active Rest</span>
                ) : (
                  <span className="text-slate-700 font-semibold">{pillarMetrics.burnTarget - pillarMetrics.caloriesBurned > 0 ? `${pillarMetrics.burnTarget - pillarMetrics.caloriesBurned} kcal to goal` : '✓ Burn Met'}</span>
                )}
              </span>
            </div>
          </div>

          {/* MIND & FOCUS PILLAR */}
          <div className="p-4 bg-white border border-slate-200 rounded-2xl space-y-2 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-800 flex items-center gap-1.5">
                <span>⚡</span>
                <span>Mind & Deep Focus</span>
              </span>
              <span className="text-xs font-black text-slate-900">{pillarMetrics.habitScore}%</span>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-semibold text-slate-800">
                <span>Deep Work Focus</span>
                <span>{(pillarMetrics.totalFocusMins / 60).toFixed(1)} / 8.0 hrs</span>
              </div>
              <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                <div className="bg-indigo-600 h-full rounded-full transition-all" style={{ width: `${Math.min(100, ((pillarMetrics.totalFocusMins / 60) / 8) * 100)}%` }} />
              </div>
              <div className="flex items-center justify-between text-xs pt-2">
                <span className="text-slate-500">Non-Negotiables:</span>
                <span className="font-bold text-slate-900">{pillarMetrics.habitsCompleted} / {pillarMetrics.totalHabits} Done</span>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500 font-medium pt-1 border-t border-slate-100">
              <span>7d Avg: {pillarMetrics.sevenDayAvgFocusHours}h/day</span>
              <span className="font-semibold text-slate-800">{pillarMetrics.totalHabits - pillarMetrics.habitsCompleted > 0 ? `${pillarMetrics.totalHabits - pillarMetrics.habitsCompleted} habits remaining` : '✓ All Done'}</span>
            </div>
          </div>
        </div>

        {/* RECOVERY SUB-STRIP */}
        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-medium text-slate-700">
          <div className="flex items-center gap-2 flex-wrap">
            <span>🛌 Sleep: <strong className="text-slate-900">{pillarMetrics.sleepHoursLogged}h logged</strong> (Target: 7.5h) {pillarMetrics.isSleepFromYesterdayFallback ? '[Prior Night Baseline]' : ''}</span>
            <span>•</span>
            <span>📱 Screen: <strong className="text-slate-900">{pillarMetrics.screenTimeLogged}h</strong> (7d Avg: {pillarMetrics.sevenDayAvgScreenHours}h)</span>
          </div>
          <span className="text-[11px] font-semibold text-emerald-800">
            Recovery Alignment: {pillarMetrics.recoveryScore}%
          </span>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 3. EXECUTIVE AI PERFORMANCE DEBRIEF (UNIFIED SUGGESTIONS & FEEDBACK HUB)  */}
      {/* ========================================================================= */}
      <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">Executive AI Performance Debrief</h2>
              <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                Persona: {aiPersona}
              </span>
            </div>
            <p className="text-xs text-slate-500">Cross-pillar diagnosis and multi-day comparative coaching for {selectedDate}</p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            {synthesisElapsedSecs !== null && (
              <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                ⚡ Generated in {synthesisElapsedSecs}s
              </span>
            )}
            <button
              type="button"
              onClick={() => runDailySynthesis()}
              disabled={isGeneratingSynthesis}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50 transition-all flex items-center gap-1.5"
            >
              <span>⚡</span>
              <span>{isGeneratingSynthesis ? `Analyzing (${synthesisSeconds}s)...` : `Refresh Report for ${selectedDate}`}</span>
            </button>
          </div>
        </div>

        {aiSynthesis ? (
          <div className="p-4 bg-slate-50/90 border border-slate-200 rounded-2xl space-y-3.5 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-900 block">{aiSynthesis.statusHeadline}</span>
              </div>
              <span className={`text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-lg border self-start sm:self-auto ${
                aiSynthesis.conditionStatus === 'Peak Condition' ? 'bg-emerald-100 text-emerald-900 border-emerald-300' :
                aiSynthesis.conditionStatus === 'Needs Realignment' ? 'bg-amber-100 text-amber-900 border-amber-300' :
                'bg-indigo-100 text-indigo-900 border-indigo-300'
              }`}>
                {aiSynthesis.conditionStatus} ({aiSynthesis.readinessScore}%)
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 bg-white border border-slate-200 border-l-4 border-l-emerald-500 rounded-xl space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-900 block">
                  1. Multi-Day Physiological Diagnostic
                </span>
                <p className="text-slate-700 leading-relaxed font-normal">{aiSynthesis.historicalComparativeDiagnostic}</p>
              </div>

              <div className="p-3 bg-white border border-slate-200 border-l-4 border-l-amber-500 rounded-xl space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-900 block">
                  2. Digital Attention & Recovery Audit
                </span>
                <p className="text-slate-700 leading-relaxed font-normal">{aiSynthesis.digitalAttentionAndRecoveryAudit}</p>
              </div>
            </div>

            <div className="p-3 bg-white border border-slate-200 border-l-4 border-l-indigo-500 rounded-xl space-y-1 text-xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-900 block">
                3. Strategic Action Roadmap
              </span>
              <p className="text-slate-800 leading-relaxed font-normal">{aiSynthesis.strategicRoadmap}</p>
            </div>

            <div className="space-y-1.5 pt-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                Tactical Directives
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {aiSynthesis.actionProtocol.map((cmd, i) => (
                  <div key={i} className="p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 flex items-center gap-1.5 shadow-2xs">
                    <span className="text-emerald-600 font-bold shrink-0">✓</span>
                    <span className="truncate">{cmd}</span>
                  </div>
                ))}
              </div>
            </div>

            {aiSynthesis.circadianDirective && (
              <div className="p-2.5 bg-sky-50 border border-sky-200 rounded-xl text-xs text-sky-950 font-medium">
                🕒 <strong>Circadian Guidance:</strong> {aiSynthesis.circadianDirective}
              </div>
            )}
          </div>
        ) : (
          <div className="p-6 bg-slate-50 border border-slate-200 rounded-xl text-center space-y-1.5">
            <p className="text-xs font-semibold text-slate-800">No performance debrief generated yet for {selectedDate}.</p>
            <p className="text-[11px] text-slate-500">Tap "Refresh Report for {selectedDate}" above to run verified cross-pillar synthesis.</p>
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 4. 30-DAY SPRINT COMMAND (HERO SECTION)                                   */}
      {/* ========================================================================= */}
      <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
              <span>⚡</span>
              <span>Discipline Sprint Engine</span>
            </h2>
            <p className="text-xs text-slate-500">
              30-Day live sprint tracking {transformationPhase === 'muscle_gain' ? 'hypertrophy weight gain' : 'lean scale deficit'} and daily focus
            </p>
          </div>

          {activeChallenge && (
            <div className="flex items-center gap-1.5 self-start sm:self-auto">
              <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                timerPhase === 'upcoming' 
                  ? 'bg-amber-50 text-amber-800 border-amber-200' 
                  : timerPhase === 'completed' 
                  ? 'bg-purple-50 text-purple-800 border-purple-200' 
                  : 'bg-emerald-50 text-emerald-800 border-emerald-200'
              }`}>
                {timerPhase === 'upcoming' ? '⌛ Upcoming' : timerPhase === 'completed' ? '🏆 Completed' : '⚡ Live Active'}
              </span>
              <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-xl border border-emerald-200">
                {activeChallenge.duration_days} Days ({timeElapsedPct}% elapsed)
              </span>
            </div>
          )}
        </div>

        {activeChallenge ? (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <span className="text-sm font-bold text-slate-900 block">{activeChallenge.title}</span>
                <div className="flex items-center gap-2 mt-1 text-xs text-slate-500">
                  <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${sprintPace.style}`}>{sprintPace.label}</span>
                  <span>•</span>
                  <span>{formatLocalDate(activeChallenge.start_date)} to {formatLocalDate(activeChallenge.target_date)}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={stopAndArchiveChallenge}
                className="text-xs font-semibold text-rose-600 hover:bg-rose-50 px-3.5 py-1.5 rounded-xl border border-rose-200 cursor-pointer self-start sm:self-auto transition-all"
              >
                Stop & Archive Sprint
              </button>
            </div>

            {(activeChallenge.challenge_type === 'weight' || activeChallenge.challenge_type === 'unified') && hasWeightTargets && (
              <div className="p-3.5 bg-emerald-50/60 border border-emerald-200 rounded-2xl space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-emerald-950">Scale Weight Progression ({isSprintGain ? 'Hypertrophy Surplus' : 'Lean Deficit'})</span>
                  <span className="font-semibold text-emerald-800">
                    {actualWeightProgress.toFixed(1)}kg {isSprintGain ? 'gained' : 'lost'} / {totalWeightDelta.toFixed(1)}kg target ({weightProgressPct}%)
                  </span>
                </div>
                <div className="w-full bg-emerald-200/80 rounded-full h-2.5 overflow-hidden">
                  <div className="bg-emerald-600 h-full rounded-full transition-all" style={{ width: `${weightProgressPct}%` }} />
                </div>
                <div className="flex justify-between text-[11px] text-slate-600 font-medium pt-0.5">
                  <span>Start: {startW}kg</span>
                  <span className="font-bold text-slate-900">Current: {userWeightKg}kg</span>
                  <span>Target: {targetW}kg ({kgRemaining}kg to go)</span>
                </div>
              </div>
            )}

            {(activeChallenge.challenge_type === 'habit' || activeChallenge.challenge_type === 'unified') && (
              <div className="p-3.5 bg-indigo-50/60 border border-indigo-200 rounded-2xl flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold text-indigo-950 block">Sprint Deep Focus Hours</span>
                  <span className="text-slate-600">{sprintTotalFocusHours} total focus hours logged during sprint</span>
                </div>
                <span className="text-xs font-bold text-indigo-900 bg-white px-2.5 py-1 rounded-lg border border-indigo-200">
                  Target: {activeChallenge.target_daily_focus_hours || 8}h / day
                </span>
              </div>
            )}

            {/* LIVE COUNTDOWN TICKER */}
            <div className="grid grid-cols-4 gap-2.5 text-center">
              {[
                { label: 'Days', val: timeLeft.days },
                { label: 'Hours', val: timeLeft.hours },
                { label: 'Minutes', val: timeLeft.minutes },
                { label: 'Seconds', val: timeLeft.seconds },
              ].map((item) => (
                <div key={item.label} className="p-3 bg-slate-50 border border-slate-200 rounded-2xl">
                  <span className="block text-2xl sm:text-3xl font-black text-slate-900 font-mono">
                    {String(item.val).padStart(2, '0')}
                  </span>
                  <span className="text-[10px] font-bold uppercase text-slate-400">{item.label}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <form onSubmit={startNewCustomSprint} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                1. Select Sprint Preset
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'unified', title: '👑 30-Day Unified OS', desc: 'Scale Weight + 8h Focus' },
                  { id: 'weight', title: transformationPhase === 'muscle_gain' ? '💪 30-Day Mass Gain' : '🏋️ 30-Day Lean Recomp', desc: 'Scale Target Delta' },
                  { id: 'habit', title: '⚡ 30-Day Deep Focus', desc: 'Daily Focus Target' },
                  { id: 'custom', title: '🎯 Custom Sprint', desc: 'Manual Goal Target' },
                ].map((mode) => (
                  <div
                    key={mode.id}
                    onClick={() => {
                      setNewChallengeType(mode.id as ChallengeType);
                      handleDurationDaysChange(30);
                    }}
                    className={`p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between space-y-1 ${
                      newChallengeType === mode.id
                        ? 'bg-emerald-50 border-emerald-500 shadow-2xs'
                        : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <span className="text-xs font-bold text-slate-900">{mode.title}</span>
                    <span className="text-[10px] text-slate-500">{mode.desc}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pt-1 border-t border-slate-100">
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Sprint Title (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. 30-Day Unified Sovereignty Protocol"
                  value={newChallengeTitle}
                  onChange={(e) => setNewChallengeTitle(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Start Date *
                </label>
                <input
                  type="date"
                  required
                  value={startDateStr}
                  onChange={(e) => {
                    setStartDateStr(e.target.value);
                    setTargetDateStr(addDaysToLocalDate(e.target.value, sprintDurationDays));
                  }}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Duration (Days) *
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={sprintDurationDays}
                  onChange={(e) => handleDurationDaysChange(parseInt(e.target.value, 10) || 1)}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Target End Date *
                </label>
                <input
                  type="date"
                  required
                  value={targetDateStr}
                  onChange={(e) => handleTargetDateChange(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              {(newChallengeType === 'weight' || newChallengeType === 'unified') && (
                <>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Start Weight (kg)
                    </label>
                    <input
                      type="number"
                      step="any"
                      placeholder={`e.g. ${userWeightKg}`}
                      value={startWeightInput}
                      onChange={(e) => setStartWeightInput(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Target Weight (kg)
                    </label>
                    <input
                      type="number"
                      step="any"
                      placeholder={`e.g. ${userTargetWeightKg}`}
                      value={targetWeightInput}
                      onChange={(e) => setTargetWeightInput(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                    />
                  </div>
                </>
              )}

              {(newChallengeType === 'habit' || newChallengeType === 'unified') && (
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Daily Target Focus Hours *
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    required
                    value={targetDailyFocusHours}
                    onChange={(e) => setTargetDailyFocusHours(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={isSubmittingSprint}
                className="w-full sm:w-auto px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl transition-all shadow-xs cursor-pointer disabled:opacity-50"
              >
                {isSubmittingSprint ? 'Launching Live Sprint...' : `🚀 Launch ${sprintDurationDays}-Day Live Sprint`}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 5. COLLAPSIBLE ARCHIVE (BOTTOM)                                           */}
      {/* ========================================================================= */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div
          onClick={() => setIsChallengesExpanded(!isChallengesExpanded)}
          className="p-3.5 sm:p-4 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-all select-none"
        >
          <span className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <span>🏆</span>
            <span>Past Sprints Archive ({completedChallenges.length + archivedChallenges.length})</span>
          </span>
          <span className="text-xs text-slate-400">{isChallengesExpanded ? '▲' : '▼'}</span>
        </div>

        {isChallengesExpanded && (
          <div className="p-4 border-t border-slate-100 space-y-3">
            {completedChallenges.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 block">
                  Completed Victories
                </span>
                {completedChallenges.map((c) => (
                  <div key={c.id} className="p-2.5 bg-emerald-50/60 border border-emerald-200 rounded-xl flex items-center justify-between text-xs">
                    <div>
                      <span className="font-semibold text-emerald-950 block">{c.title} ({c.duration_days}d) ✓</span>
                      <span className="text-[10px] text-slate-500">{formatLocalDate(c.start_date)} - {formatLocalDate(c.target_date)}</span>
                    </div>
                    <button type="button" onClick={() => c.id && deleteChallenge(c.id)} className="text-rose-500 hover:text-rose-700 text-xs font-semibold p-1">Delete</button>
                  </div>
                ))}
              </div>
            )}

            {archivedChallenges.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                  Archived / Stopped Sprints
                </span>
                {archivedChallenges.map((c) => (
                  <div key={c.id} className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between text-xs">
                    <div>
                      <span className="font-semibold text-slate-800 block">{c.title} ({c.duration_days}d)</span>
                      <span className="text-[10px] text-slate-400 block">{formatLocalDate(c.start_date)} - {formatLocalDate(c.target_date)}</span>
                    </div>
                    <button type="button" onClick={() => c.id && deleteChallenge(c.id)} className="text-rose-500 hover:text-rose-700 text-xs font-semibold p-1">Delete</button>
                  </div>
                ))}
              </div>
            )}

            {completedChallenges.length === 0 && archivedChallenges.length === 0 && (
              <p className="text-xs text-slate-400 text-center py-2">No archived sprints found.</p>
            )}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 6. WEEKLY PROGRESS MODAL                                                  */}
      {/* ========================================================================= */}
      {showWeeklyModal && weeklyDigest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-base font-bold text-slate-900">7-Day Protocol Performance</h3>
              <button type="button" onClick={() => setShowWeeklyModal(false)} className="text-slate-400 hover:text-slate-700 font-bold p-1">✕</button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="text-[10px] text-slate-400 uppercase font-bold block">Avg Calories</span>
                <span className="font-bold text-slate-900">{weeklyDigest.avgCalories} kcal</span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="text-[10px] text-slate-400 uppercase font-bold block">Avg Protein</span>
                <span className="font-bold text-slate-900">{weeklyDigest.avgProtein}g / day</span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="text-[10px] text-slate-400 uppercase font-bold block">Workouts Done</span>
                <span className="font-bold text-slate-900">{weeklyDigest.totalWorkouts} Sessions</span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="text-[10px] text-slate-400 uppercase font-bold block">Focus Hours</span>
                <span className="font-bold text-slate-900">{weeklyDigest.totalFocusHours} hrs</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(`UyirMei 7-Day Performance:\n- Calories: ${weeklyDigest.avgCalories} kcal/d\n- Protein: ${weeklyDigest.avgProtein}g/d\n- Workouts: ${weeklyDigest.totalWorkouts}\n- Focus Hours: ${weeklyDigest.totalFocusHours}h`);
                alert('Copied 7-day digest to clipboard!');
              }}
              className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer"
            >
              📋 Copy Summary to Share
            </button>
          </div>
        </div>
      )}

    </div>
  );
}

export default DashboardTab;