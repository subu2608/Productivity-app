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

interface DayAdherence {
  date: string;
  dayLabel: string;
  fuelPassed: boolean;
  workoutPassed: boolean;
  habitPassed: boolean;
  recoveryPassed: boolean;
  screenHours: number;
  calories: number;
  protein: number;
  workouts: number;
  focusHours: number;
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
  dailyHistory: DayAdherence[];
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
    return { name: 'Morning Launch', icon: '🌅', color: 'text-amber-800 bg-amber-50 border-amber-200' };
  } else if (hour >= 12 && hour < 17) {
    return { name: 'Midday Flow', icon: '☀️', color: 'text-emerald-800 bg-emerald-50 border-emerald-200' };
  } else if (hour >= 17 && hour < 21) {
    return { name: 'Evening Forge', icon: '🔥', color: 'text-indigo-800 bg-indigo-50 border-indigo-200' };
  } else {
    return { name: 'Night Recovery', icon: '🌙', color: 'text-purple-800 bg-purple-50 border-purple-200' };
  }
};

export function DashboardTab({ userId }: { userId: string }) {
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateString());
  const [aiPersona, setAiPersona] = useState<string>('Stoic / No-Excuses');
  
  const [userWeightKg, setUserWeightKg] = useState<number>(75);
  const [userTargetWeightKg, setUserTargetWeightKg] = useState<number>(70);
  const [transformationPhase, setTransformationPhase] = useState<TransformationPhase>('fat_loss');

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
    dailyHistory: [],
  });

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

  const [isGeneratingSynthesis, setIsGeneratingSynthesis] = useState<boolean>(false);
  const [aiSynthesis, setAiSynthesis] = useState<AiSynthesisResult | null>(null);
  const [synthesisSeconds, setSynthesisSeconds] = useState<number>(0);
  const [synthesisElapsedSecs, setSynthesisElapsedSecs] = useState<number | null>(null);

  const [activeChallenge, setActiveChallenge] = useState<Challenge | null>(null);
  const [completedChallenges, setCompletedChallenges] = useState<Challenge[]>([]);
  const [archivedChallenges, setArchivedChallenges] = useState<Challenge[]>([]);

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

  const [timerPhase, setTimerPhase] = useState<'upcoming' | 'active' | 'completed'>('active');
  const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0 });
  const [sprintTotalFocusHours, setSprintTotalFocusHours] = useState<number>(0);

  const [showRadarModal, setShowRadarModal] = useState<boolean>(false);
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
      supabase.from('food_logs').select('calories, protein_g, log_date').eq('user_id', userId).gte('log_date', trailing7StartStr).lte('log_date', dateStr),
      supabase.from('daily_workout_logs').select('calories_burned, is_completed, log_date').eq('user_id', userId).gte('log_date', trailing7StartStr).lte('log_date', dateStr),
      supabase.from('habit_logs').select('logged_duration_mins, is_completed, log_date').eq('user_id', userId).gte('log_date', trailing7StartStr).lte('log_date', dateStr),
      supabase.from('daily_logs').select('screen_time_hours, sleep_hours, log_date').eq('user_id', userId).gte('log_date', trailing7StartStr).lte('log_date', dateStr),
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

    // Habits Aggregations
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

    // Recovery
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

    // 7-Day Matrix Building
    const dailyHistory: DayAdherence[] = [];
    for (let i = 6; i >= 0; i--) {
      const curD = addDaysToLocalDate(dateStr, -i);
      const dayName = new Date(curD).toLocaleDateString('en-US', { weekday: 'narrow' });
      
      const dayFoods = (weeklyFoodRange || []).filter((f) => f.log_date === curD);
      const dayWorkouts = (weeklyWorkoutsRange || []).filter((w) => w.log_date === curD && w.is_completed);
      const dayHabits = (weeklyHabitsRange || []).filter((h) => h.log_date === curD);
      const dayLogs = (weeklyDailyLogsRange || []).find((d) => d.log_date === curD);

      const dCals = dayFoods.reduce((acc, f) => acc + (Number(f.calories) || 0), 0);
      const dProt = dayFoods.reduce((acc, f) => acc + (Number(f.protein_g) || 0), 0);
      const dFocus = dayHabits.reduce((acc, h) => acc + (h.logged_duration_mins || 0), 0) / 60;
      const dScreen = dayLogs?.screen_time_hours || 0;

      dailyHistory.push({
        date: curD,
        dayLabel: dayName,
        fuelPassed: dCals >= 1200 && dProt >= targetProtein * 0.7,
        workoutPassed: dayWorkouts.length > 0,
        habitPassed: dayHabits.filter((h) => h.is_completed).length >= (totalHabits > 0 ? 1 : 0),
        recoveryPassed: dScreen <= 3.5,
        screenHours: dScreen,
        calories: dCals,
        protein: dProt,
        workouts: dayWorkouts.length,
        focusHours: parseFloat(dFocus.toFixed(1)),
      });
    }

    const totalWeeklyCals = (weeklyFoodRange || []).reduce((acc, f) => acc + (Number(f.calories) || 0), 0);
    const totalWeeklyProtein = (weeklyFoodRange || []).reduce((acc, f) => acc + (Number(f.protein_g) || 0), 0);
    const totalWeeklyBurn = (weeklyWorkoutsRange || []).filter((w) => w.is_completed).reduce((acc, w) => acc + (w.calories_burned || 0), 0);
    const totalWeeklyFocusMins = (weeklyHabitsRange || []).reduce((acc, h) => acc + (h.logged_duration_mins || 0), 0);
    const totalWeeklyScreenHours = (weeklyDailyLogsRange || []).reduce((acc, d) => acc + (d.screen_time_hours || 0), 0);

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
      sevenDayAvgCalories: Math.round(totalWeeklyCals / 7),
      sevenDayAvgProtein: parseFloat((totalWeeklyProtein / 7).toFixed(1)),
      sevenDayAvgBurn: Math.round(totalWeeklyBurn / 7),
      sevenDayAvgFocusHours: parseFloat(((totalWeeklyFocusMins / 60) / 7).toFixed(1)),
      sevenDayAvgScreenHours: parseFloat((totalWeeklyScreenHours / 7).toFixed(1)),
      weeklyWorkoutsCount: (weeklyWorkoutsRange || []).filter((w) => w.is_completed).length,
      foodLogsList: foodItemsSummary,
      completedHabitsList,
      pendingHabitsList,
      completedWorkoutsList,
      dailyHistory,
    };

    setPillarMetrics(calculated);
    return calculated;
  };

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
USER PROFILE COACHING PERSONA: "${aiPersona}" (Direct, data-dense, Stoic, zero fluff).

AUDIT CONTEXT:
- Target Date: ${selectedDate} (${isToday ? 'LIVE CURRENT DAY' : 'HISTORICAL ARCHIVE DATE'})
- System Time: ${currentTimeStr} (${getUserTimezone()}) | Current Phase: ${currentPhase.name}
- Active Sprint: "${activeChallenge?.title || 'Daily Protocol'}" (Day ${sprintDaysElapsed} of ${activeChallenge?.duration_days || 30})
- Trajectory: ${transformationPhase === 'muscle_gain' ? 'HYPERTROPHY & SURPLUS' : transformationPhase === 'recomposition' ? 'RECOMPOSITION' : 'CALORIC DEFICIT'}

TELEMETRY & COMPARATIVE DATA:
1. Fuel: ${metrics.caloriesConsumed} / ${metrics.caloriesTarget} kcal (${calDelta > 0 ? `-${calDelta} kcal left` : `+${Math.abs(calDelta)} kcal surplus`}) | Protein: ${metrics.proteinConsumed}g / ${metrics.proteinTarget}g | 7d Avg: ${metrics.sevenDayAvgCalories} kcal, ${metrics.sevenDayAvgProtein}g P.
2. Body: ${metrics.isRestDay ? 'REST DAY' : `${metrics.workoutsCompleted} workouts, ${metrics.caloriesBurned}/${metrics.burnTarget} kcal burned (${burnDelta > 0 ? `-${burnDelta} kcal remaining` : 'Burn Secured'})`} | 7d Sessions: ${metrics.weeklyWorkoutsCount} total.
3. Mind & Habits: ${metrics.habitsCompleted}/${metrics.totalHabits} non-negotiables done (${metrics.habitScore}%) | Focus: ${focusHoursLogged}h logged (7d Avg: ${metrics.sevenDayAvgFocusHours}h/day) | Pending Habits: ${metrics.pendingHabitsList.join(', ') || 'None'}.
4. Recovery & Screen: ${metrics.sleepHoursLogged}h sleep | Screen: ${metrics.screenTimeLogged}h (vs ${metrics.yesterdayScreenHours}h yesterday, 7d Avg: ${metrics.sevenDayAvgScreenHours}h).

DIRECTIVES:
- Evaluate 4 pillars with multi-day comparison.
- "strategicRoadmap": Exactly 2 actionable sentences (Sentence 1 for Fuel/Burn, Sentence 2 for Deep Focus & calling out pending habits: ${metrics.pendingHabitsList.slice(0, 2).join(' & ') || 'daily focus blocks'}).
- "actionProtocol": Exactly 3 items (<7 words each starting with an active verb) covering Fuel, Body, and Mind.

Return ONLY JSON:
{
  "conditionStatus": "Peak Condition" | "Moderate Momentum" | "Needs Realignment",
  "readinessScore": integer (0 to 100),
  "statusHeadline": "Short punchy headline",
  "historicalComparativeDiagnostic": "2-3 dense sentences with numbers",
  "digitalAttentionAndRecoveryAudit": "2 concise sentences on screen vs focus vs sleep",
  "strategicRoadmap": "2 actionable sentences",
  "actionProtocol": ["Task 1", "Task 2", "Task 3"],
  "circadianDirective": "1 concise sentence"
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
          statusHeadline: result.statusHeadline || `Momentum: ${metrics.momentumScore}% • Protein: ${metrics.proteinConsumed}/${metrics.proteinTarget}g • Focus: ${focusHoursLogged}h`,
          historicalComparativeDiagnostic: result.historicalComparativeDiagnostic || `Fuel is tracking at ${metrics.caloriesConsumed}/${metrics.caloriesTarget} kcal with ${metrics.habitsCompleted}/${metrics.totalHabits} non-negotiables checked.`,
          digitalAttentionAndRecoveryAudit: result.digitalAttentionAndRecoveryAudit || `Screen time logged at ${metrics.screenTimeLogged}h (${screenDeltaTodayVsYesterday >= 0 ? `+${screenDeltaTodayVsYesterday}h vs yesterday` : `${Math.abs(screenDeltaTodayVsYesterday)}h lower`}) across ${focusHoursLogged}h deep work.`,
          strategicRoadmap: result.strategicRoadmap || `Target ${proteinDelta > 0 ? `${proteinDelta}g protein` : 'clean fuel'} in your next meal. Lock in your scheduled focus block and execute pending habits (${metrics.pendingHabitsList.slice(0, 2).join(', ') || 'non-negotiables'}).`,
          actionProtocol: result.actionProtocol || [
            'Hit remaining protein quota',
            'Complete scheduled physical workout',
            metrics.pendingHabitsList[0] ? `Complete ${metrics.pendingHabitsList[0]}` : 'Execute 45m deep focus block'
          ],
          circadianDirective: result.circadianDirective || 'Prioritize hydration and clean fuel to sustain cognitive stamina.',
          generated_at_time_str: currentTimeStr,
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
          title = `30-Day Deep Focus Sprint (${targetDailyFocusHours}h Daily)`;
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
        alert(`Sprint Launch Error: ${error.message}`);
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
    if (!window.confirm('Stop and archive current sprint?')) return;
    await supabase.from('challenges').update({ is_active: false, status: 'archived' }).eq('id', activeChallenge.id);
    fetchChallenges();
  };

  const deleteChallenge = async (id: string) => {
    if (!confirm('Delete this sprint record?')) return;
    await supabase.from('challenges').delete().eq('id', id);
    fetchChallenges();
  };

  // Sprint Progress Calculations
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

  const currentPhase = getCurrentPhaseOfDay();
  const isSelectedDateToday = selectedDate === getLocalDateString();

  const getNextTacticalMove = () => {
    const hour = new Date().getHours();
    const pRemaining = pillarMetrics.proteinTarget - pillarMetrics.proteinConsumed;
    const focusHours = (pillarMetrics.totalFocusMins / 60).toFixed(1);

    if (!isSelectedDateToday) {
      return {
        title: `Archive Review: ${selectedDate}`,
        action: `Day completed at ${pillarMetrics.momentumScore}% momentum with ${pillarMetrics.caloriesConsumed} kcal and ${focusHours}h focus logged.`,
        icon: '📅'
      };
    }

    if (hour < 12) {
      return {
        title: 'Morning Launch',
        action: `Hydrate with 500ml water and anchor your morning with 30g+ bioavailable protein.`,
        icon: '🌅'
      };
    } else if (hour < 17) {
      if (pRemaining > 45) {
        return {
          title: 'Midday Protein Anchor',
          action: `${pRemaining.toFixed(0)}g protein remaining today. Add eggs, paneer, or whey to your afternoon intake.`,
          icon: '🥗'
        };
      }
      return {
        title: 'Deep Focus Block',
        action: `${focusHours}h focus logged today. Execute a 45-minute focus session before evening.`,
        icon: '⚡'
      };
    } else if (hour < 21) {
      if (!pillarMetrics.isRestDay && pillarMetrics.workoutsCompleted === 0) {
        return {
          title: 'Evening Training',
          action: 'Complete your planned physical workout set or log active recovery.',
          icon: '🏋️'
        };
      }
      return {
        title: 'Dinner & Recovery',
        action: 'Hit final macro target and begin digital wind-down.',
        icon: '🥗'
      };
    } else {
      return {
        title: 'Night Recovery',
        action: 'Power down screens, record reflection note, and aim for 7.5h sleep.',
        icon: '🛌'
      };
    }
  };

  const nextMove = getNextTacticalMove();

  // Root Cause Lag Detections for Consistency Radar
  const lagReasons: string[] = [];
  const lowProteinDays = pillarMetrics.dailyHistory.filter((d) => d.protein < pillarMetrics.proteinTarget * 0.75).length;
  const highScreenDays = pillarMetrics.dailyHistory.filter((d) => d.screenHours > 3.5).length;
  const zeroWorkoutDays = pillarMetrics.dailyHistory.filter((d) => d.workouts === 0).length;
  const lowFocusDays = pillarMetrics.dailyHistory.filter((d) => d.focusHours < 4.0).length;

  if (lowProteinDays >= 3) lagReasons.push(`⚠️ Protein lagged on ${lowProteinDays}/7 days (compromising lean mass retention/hypertrophy).`);
  if (highScreenDays >= 3) lagReasons.push(`⚠️ High screen time (>3.5h) detected on ${highScreenDays}/7 days, eroding cognitive deep work.`);
  if (zeroWorkoutDays >= 4) lagReasons.push(`⚠️ Workout frequency was low (${7 - zeroWorkoutDays}/7 active days logged).`);
  if (lowFocusDays >= 4) lagReasons.push(`⚠️ Deep focus was under 4.0h on ${lowFocusDays}/7 days due to attention switching.`);

  return (
    <div className="space-y-3 sm:space-y-4 max-w-2xl mx-auto pb-6">
      
      {/* ========================================================================= */}
      {/* 1. CLEAN COMPACT COMMAND BAR (MOBILE OPTIMIZED & NO TRUNCATION)           */}
      {/* ========================================================================= */}
      <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-2xs space-y-3">
        
        {/* Top Header Row */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 bg-emerald-600 text-white rounded-2xl flex items-center justify-center font-black text-lg shrink-0 shadow-xs">
              {pillarMetrics.momentumScore}%
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-extrabold text-slate-900 leading-tight">
                Executive Momentum
              </h1>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${currentPhase.color}`}>
                  {currentPhase.icon} {currentPhase.name}
                </span>
                <span className="text-[10px] font-medium text-slate-400">
                  • ⚡ {tokenUsage.usedTokens}/{tokenUsage.dailyBudget.toLocaleString()} tokens
                </span>
              </div>
            </div>
          </div>

          {/* Quick Action Chips */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="px-2 py-1 bg-slate-50 border border-slate-200 rounded-xl flex items-center gap-1 text-xs font-bold text-slate-800">
              <span>🔥</span>
              <span>{streakState.currentStreak}d</span>
            </div>

            <div className={`px-2 py-1 rounded-xl flex items-center gap-1 text-xs font-bold border ${
              streakState.graceShieldActive ? 'bg-amber-50 text-amber-900 border-amber-300 animate-pulse' : 'bg-emerald-50 text-emerald-900 border-emerald-200'
            }`}>
              <span>🛡️</span>
              <span>{streakState.graceShieldActive ? 'Active' : streakState.graceShields}</span>
            </div>
            
            <button
              type="button"
              onClick={() => setShowRadarModal(true)}
              className="px-2.5 py-1 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-xl flex items-center gap-1 shadow-2xs cursor-pointer transition-all"
            >
              <span>⚡</span>
              <span>Lag Radar</span>
            </button>
          </div>
        </div>

        {/* Trajectory Banner (Full Width - No Ellipsis) */}
        <div className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between text-xs font-bold text-slate-800">
          <span className="text-slate-500 font-semibold uppercase text-[10px] tracking-wider">
            {transformationPhase === 'muscle_gain' ? '💪 Hypertrophy Surplus' : transformationPhase === 'recomposition' ? '⚖️ Body Recomposition' : '🔥 Fat Loss Deficit'}
          </span>
          <span className="text-emerald-800 font-extrabold">
            {userWeightKg}kg → {userTargetWeightKg}kg
          </span>
        </div>

        {/* Classic Interactive Date Selector Bar */}
        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSelectedDate(addDaysToLocalDate(selectedDate, -1))}
            className="w-8 h-8 flex items-center justify-center bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-black rounded-xl text-sm cursor-pointer shadow-2xs transition-all active:scale-95"
            title="Previous Day"
          >
            ‹
          </button>

          <div className="flex items-center gap-2">
            <div className="relative flex items-center gap-1.5 px-3 py-1 bg-slate-50 border border-slate-200 hover:border-emerald-500 rounded-xl cursor-pointer transition-all">
              <span className="text-xs">📅</span>
              <span className="font-bold text-slate-900 text-xs font-mono">
                {selectedDate}
              </span>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
              />
            </div>

            {isSelectedDateToday ? (
              <span className="text-[10px] font-black bg-emerald-100 text-emerald-900 px-2 py-0.5 rounded-lg border border-emerald-300">
                TODAY
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setSelectedDate(getLocalDateString())}
                className="px-2 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-[10px] cursor-pointer shadow-2xs transition-all"
              >
                Jump to Today
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSelectedDate(addDaysToLocalDate(selectedDate, 1))}
            className="w-8 h-8 flex items-center justify-center bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-black rounded-xl text-sm cursor-pointer shadow-2xs transition-all active:scale-95"
            title="Next Day"
          >
            ›
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. TACTICAL DIRECTIVE (SLIMLINE NATIVE CARD)                               */}
      {/* ========================================================================= */}
      <div className="bg-linear-to-br from-slate-900 via-slate-800 to-teal-950 p-4 rounded-2xl text-white shadow-xs space-y-2.5 border border-slate-700/50">
        <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
          <span className="text-xs font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
            <span>{nextMove.icon}</span>
            <span className="truncate">{nextMove.title}</span>
          </span>
          <span className="text-[10px] font-bold text-slate-300 bg-white/10 px-2.5 py-0.5 rounded-md">
            🕒 {formatTo12Hour(getLocalTimeString())}
          </span>
        </div>

        <p className="text-xs font-semibold text-slate-100 leading-relaxed">
          {nextMove.action}
        </p>

        <div className="flex items-center justify-between pt-1 border-t border-white/10 text-[11px] text-slate-300 font-medium">
          <span>📱 Screen: <strong className="text-white">{pillarMetrics.screenTimeLogged}h</strong> (Prior: {pillarMetrics.yesterdayScreenHours}h)</span>
          <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${
            pillarMetrics.screenTimeLogged <= 3.5 ? 'bg-emerald-900/60 text-emerald-200 border border-emerald-700' : 'bg-amber-900/60 text-amber-200 border border-amber-700'
          }`}>
            {pillarMetrics.screenTimeLogged <= 3.5 ? '✓ Under Control' : '⚠️ Elevated'}
          </span>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 3. 3-PILLAR GLANCEABLE TILES (UNCLUSTERED HIERARCHY)                      */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {/* FUEL */}
        <div className="p-3 bg-white border border-slate-200 rounded-2xl space-y-1.5 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-emerald-800">🥗 Fuel</span>
            <span className="text-xs font-black text-slate-900">{pillarMetrics.dietScore}%</span>
          </div>
          
          <div>
            <div className="text-base font-black text-slate-900 leading-none">
              {pillarMetrics.caloriesConsumed}
            </div>
            <div className="text-[10px] text-slate-400 font-semibold mt-0.5">
              of {pillarMetrics.caloriesTarget} kcal
            </div>
          </div>

          <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
            <div className="bg-emerald-600 h-full rounded-full transition-all" style={{ width: `${pillarMetrics.dietScore}%` }} />
          </div>

          <div className="text-[10px] font-bold text-slate-600 pt-0.5 border-t border-slate-100">
            {pillarMetrics.proteinConsumed}g / {pillarMetrics.proteinTarget}g P
          </div>
        </div>

        {/* BODY */}
        <div className="p-3 bg-white border border-slate-200 rounded-2xl space-y-1.5 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-amber-800">🏋️ Body</span>
            <span className="text-xs font-black text-slate-900">{pillarMetrics.workoutScore}%</span>
          </div>

          <div>
            <div className="text-base font-black text-slate-900 leading-none">
              {pillarMetrics.isRestDay ? 'Rest' : pillarMetrics.caloriesBurned}
            </div>
            <div className="text-[10px] text-slate-400 font-semibold mt-0.5">
              {pillarMetrics.isRestDay ? 'Recovery Day' : `of ${pillarMetrics.burnTarget} kcal`}
            </div>
          </div>

          <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
            <div className="bg-amber-600 h-full rounded-full transition-all" style={{ width: `${pillarMetrics.workoutScore}%` }} />
          </div>

          <div className="text-[10px] font-bold text-slate-600 pt-0.5 border-t border-slate-100">
            {pillarMetrics.isRestDay ? '100% Protocol' : `${pillarMetrics.workoutsCompleted} Sessions`}
          </div>
        </div>

        {/* MIND */}
        <div className="p-3 bg-white border border-slate-200 rounded-2xl space-y-1.5 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-indigo-800">⚡ Mind</span>
            <span className="text-xs font-black text-slate-900">{pillarMetrics.habitScore}%</span>
          </div>

          <div>
            <div className="text-base font-black text-slate-900 leading-none">
              {(pillarMetrics.totalFocusMins / 60).toFixed(1)}h
            </div>
            <div className="text-[10px] text-slate-400 font-semibold mt-0.5">
              of 8.0h focus
            </div>
          </div>

          <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
            <div className="bg-indigo-600 h-full rounded-full transition-all" style={{ width: `${pillarMetrics.habitScore}%` }} />
          </div>

          <div className="text-[10px] font-bold text-slate-600 pt-0.5 border-t border-slate-100">
            {pillarMetrics.habitsCompleted}/{pillarMetrics.totalHabits} Habits Done
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 4. EXECUTIVE AI PERFORMANCE DEBRIEF                                       */}
      {/* ========================================================================= */}
      <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-2xs space-y-3">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="text-xs sm:text-sm font-extrabold text-slate-900">Executive AI Debrief</h2>
              {synthesisElapsedSecs !== null && (
                <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                  ⚡ {synthesisElapsedSecs}s
                </span>
              )}
            </div>
            <p className="text-[10px] text-slate-500">Cross-pillar diagnosis ({aiPersona})</p>
          </div>

          <button
            type="button"
            onClick={() => runDailySynthesis()}
            disabled={isGeneratingSynthesis}
            className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-2xs cursor-pointer disabled:opacity-50 transition-all flex items-center gap-1 shrink-0"
          >
            <span>⚡</span>
            <span>{isGeneratingSynthesis ? `${synthesisSeconds}s...` : 'Analyze'}</span>
          </button>
        </div>

        {aiSynthesis ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-900 text-xs truncate">{aiSynthesis.statusHeadline}</span>
              <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 shrink-0">
                {aiSynthesis.conditionStatus}
              </span>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl space-y-2 text-xs border border-slate-200/80">
              <p className="text-slate-700 leading-relaxed font-normal">{aiSynthesis.historicalComparativeDiagnostic}</p>
              <p className="text-slate-700 leading-relaxed font-normal">{aiSynthesis.digitalAttentionAndRecoveryAudit}</p>
              <p className="text-slate-900 font-semibold leading-relaxed pt-2 border-t border-slate-200">{aiSynthesis.strategicRoadmap}</p>
            </div>

            {/* Action Directives */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
              {aiSynthesis.actionProtocol.map((cmd, i) => (
                <div key={i} className="p-2.5 bg-emerald-50/70 border border-emerald-200 rounded-xl text-[11px] font-bold text-emerald-950 flex items-center gap-1.5">
                  <span className="text-emerald-700 font-black">✓</span>
                  <span className="truncate">{cmd}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="py-4 text-center space-y-1">
            <p className="text-xs font-semibold text-slate-700">No debrief generated yet for {selectedDate}.</p>
            <p className="text-[10px] text-slate-400">Tap "Analyze" above to synthesize multi-day cross-pillar data.</p>
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 5. ACTIVE SPRINT ENGINE (CLEAN HERO CARD)                                 */}
      {/* ========================================================================= */}
      <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-2xs space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <span>⚡</span>
              <span>Discipline Sprint</span>
            </span>
            {activeChallenge && (
              <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded border ${
                timerPhase === 'upcoming' 
                  ? 'bg-amber-50 text-amber-800 border-amber-200' 
                  : timerPhase === 'completed' 
                  ? 'bg-purple-50 text-purple-800 border-purple-200' 
                  : 'bg-emerald-50 text-emerald-800 border-emerald-200'
              }`}>
                {timerPhase === 'upcoming' ? '⌛ Upcoming' : timerPhase === 'completed' ? '🏆 Done' : '⚡ Active'}
              </span>
            )}
          </div>
          {activeChallenge && (
            <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
              Day {activeChallenge.duration_days} ({timeElapsedPct}% done)
            </span>
          )}
        </div>

        {activeChallenge ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-xs font-bold text-slate-900 block">{activeChallenge.title}</span>
                <span className="text-[10px] text-slate-500">{formatLocalDate(activeChallenge.start_date)} to {formatLocalDate(activeChallenge.target_date)}</span>
              </div>
              <button
                type="button"
                onClick={stopAndArchiveChallenge}
                className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
              >
                Archive
              </button>
            </div>

            {hasWeightTargets && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-bold text-slate-800">
                  <span>{startW}kg → {targetW}kg</span>
                  <span>{actualWeightProgress.toFixed(1)}kg {isSprintGain ? 'gained' : 'lost'} ({kgRemaining}kg left)</span>
                </div>
                <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                  <div className="bg-emerald-600 h-full rounded-full transition-all" style={{ width: `${weightProgressPct}%` }} />
                </div>
              </div>
            )}

            {(activeChallenge.challenge_type === 'habit' || activeChallenge.challenge_type === 'unified') && (
              <div className="p-2.5 bg-indigo-50/60 border border-indigo-200 rounded-xl flex items-center justify-between text-xs">
                <span className="text-[11px] font-semibold text-indigo-950">Focus Logged: <strong>{sprintTotalFocusHours}h</strong></span>
                <span className="text-[10px] font-bold text-indigo-800 bg-white px-2 py-0.5 rounded border border-indigo-200">
                  Target: {activeChallenge.target_daily_focus_hours || 8}h/day
                </span>
              </div>
            )}

            {/* Countdown Row */}
            <div className="grid grid-cols-4 gap-1.5 text-center pt-1">
              {[
                { label: 'D', val: timeLeft.days },
                { label: 'H', val: timeLeft.hours },
                { label: 'M', val: timeLeft.minutes },
                { label: 'S', val: timeLeft.seconds },
              ].map((item) => (
                <div key={item.label} className="p-2 bg-slate-50 border border-slate-200 rounded-xl">
                  <span className="block text-sm font-black text-slate-900 font-mono">
                    {String(item.val).padStart(2, '0')}
                  </span>
                  <span className="text-[9px] font-bold uppercase text-slate-400">{item.label}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <form onSubmit={startNewCustomSprint} className="space-y-2.5">
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { id: 'unified', title: '👑 30-Day Unified OS' },
                { id: 'weight', title: transformationPhase === 'muscle_gain' ? '💪 30-Day Mass Gain' : '🏋️ 30-Day Lean Recomp' },
                { id: 'habit', title: '⚡ 30-Day Deep Focus' },
                { id: 'custom', title: '🎯 Custom Sprint' },
              ].map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => {
                    setNewChallengeType(mode.id as ChallengeType);
                    handleDurationDaysChange(30);
                  }}
                  className={`p-2.5 rounded-xl border text-left text-[11px] font-bold cursor-pointer transition-all ${
                    newChallengeType === mode.id ? 'bg-emerald-50 border-emerald-500 text-emerald-900' : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  {mode.title}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Sprint Title (Optional)"
                value={newChallengeTitle}
                onChange={(e) => setNewChallengeTitle(e.target.value)}
                className="col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none"
              />
              <input
                type="date"
                required
                value={startDateStr}
                onChange={(e) => {
                  setStartDateStr(e.target.value);
                  setTargetDateStr(addDaysToLocalDate(e.target.value, sprintDurationDays));
                }}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none"
              />
              <input
                type="date"
                required
                value={targetDateStr}
                onChange={(e) => handleTargetDateChange(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none"
              />

              {(newChallengeType === 'habit' || newChallengeType === 'unified') && (
                <div className="col-span-2">
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Target Daily Focus (Hours)</label>
                  <input
                    type="number"
                    step="0.5"
                    required
                    value={targetDailyFocusHours}
                    onChange={(e) => setTargetDailyFocusHours(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-900 outline-none"
                  />
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmittingSprint}
              className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer"
            >
              {isSubmittingSprint ? 'Launching...' : '🚀 Launch 30-Day Sprint'}
            </button>
          </form>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 6. PAST SPRINTS ARCHIVE (COMPACT COLLAPSIBLE)                              */}
      {/* ========================================================================= */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
        <div
          onClick={() => setIsChallengesExpanded(!isChallengesExpanded)}
          className="p-3.5 flex items-center justify-between cursor-pointer hover:bg-slate-50 text-xs font-bold text-slate-800 select-none"
        >
          <span>🏆 Sprints Archive ({completedChallenges.length + archivedChallenges.length})</span>
          <span className="text-slate-400">{isChallengesExpanded ? '▲' : '▼'}</span>
        </div>

        {isChallengesExpanded && (
          <div className="p-3.5 border-t border-slate-100 space-y-1.5">
            {[...completedChallenges, ...archivedChallenges].map((c) => (
              <div key={c.id} className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold text-slate-800 text-xs block">{c.title} ({c.duration_days}d)</span>
                  <span className="text-[10px] text-slate-400">{formatLocalDate(c.start_date)} - {formatLocalDate(c.target_date)}</span>
                </div>
                <button type="button" onClick={() => c.id && deleteChallenge(c.id)} className="text-rose-500 font-bold text-xs">Delete</button>
              </div>
            ))}
            {completedChallenges.length === 0 && archivedChallenges.length === 0 && (
              <p className="text-xs text-slate-400 text-center py-1">No archived sprints found.</p>
            )}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 7. ENHANCED 7-DAY CONSISTENCY & ROOT-CAUSE LAG RADAR MODAL                */}
      {/* ========================================================================= */}
      {showRadarModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-slate-900/60 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-3xl border border-slate-200 p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-black uppercase text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-md border border-emerald-200">
                  Consistency & Lag Radar
                </span>
                <h3 className="text-base font-extrabold text-slate-900 mt-1">Multi-Pillar Execution Diagnostic</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowRadarModal(false)}
                className="text-slate-400 hover:text-slate-800 font-black p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Pillar Consistency Rate Badges */}
            <div className="grid grid-cols-4 gap-1.5 text-center text-xs">
              <div className="p-2 bg-emerald-50/70 border border-emerald-200 rounded-xl">
                <span className="text-[10px] font-bold text-emerald-800 block">🥗 Fuel</span>
                <span className="text-sm font-black text-emerald-950">
                  {Math.round((pillarMetrics.dailyHistory.filter((d) => d.fuelPassed).length / 7) * 100)}%
                </span>
              </div>
              <div className="p-2 bg-amber-50/70 border border-amber-200 rounded-xl">
                <span className="text-[10px] font-bold text-amber-800 block">🏋️ Body</span>
                <span className="text-sm font-black text-amber-950">
                  {Math.round((pillarMetrics.dailyHistory.filter((d) => d.workoutPassed).length / 7) * 100)}%
                </span>
              </div>
              <div className="p-2 bg-indigo-50/70 border border-indigo-200 rounded-xl">
                <span className="text-[10px] font-bold text-indigo-800 block">⚡ Habits</span>
                <span className="text-sm font-black text-indigo-950">
                  {Math.round((pillarMetrics.dailyHistory.filter((d) => d.habitPassed).length / 7) * 100)}%
                </span>
              </div>
              <div className="p-2 bg-sky-50/70 border border-sky-200 rounded-xl">
                <span className="text-[10px] font-bold text-sky-800 block">📱 Digital</span>
                <span className="text-sm font-black text-sky-950">
                  {Math.round((pillarMetrics.dailyHistory.filter((d) => d.recoveryPassed).length / 7) * 100)}%
                </span>
              </div>
            </div>

            {/* 7-DAY VISUAL HEATMAP */}
            <div className="space-y-2 pt-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                7-Day Consistency Matrix
              </span>
              <div className="grid grid-cols-7 gap-1.5 text-center">
                {pillarMetrics.dailyHistory.map((d, i) => (
                  <div key={i} className="p-2 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
                    <span className="text-xs font-bold text-slate-700 block">{d.dayLabel}</span>
                    <div className="flex flex-col gap-1 items-center">
                      <span title="Fuel" className={`w-2.5 h-2.5 rounded-full ${d.fuelPassed ? 'bg-emerald-500' : 'bg-rose-300'}`} />
                      <span title="Workout" className={`w-2.5 h-2.5 rounded-full ${d.workoutPassed ? 'bg-amber-500' : 'bg-slate-200'}`} />
                      <span title="Habits" className={`w-2.5 h-2.5 rounded-full ${d.habitPassed ? 'bg-indigo-500' : 'bg-slate-200'}`} />
                      <span title="Recovery" className={`w-2.5 h-2.5 rounded-full ${d.recoveryPassed ? 'bg-sky-500' : 'bg-rose-400'}`} />
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-center gap-3 text-[10px] font-bold text-slate-500 pt-1">
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500 inline-block"/> Fuel</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500 inline-block"/> Workout</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-indigo-500 inline-block"/> Habits</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-sky-500 inline-block"/> Screen (&lt;3.5h)</span>
              </div>
            </div>

            {/* "WHY YOU LAGGED" ROOT CAUSE DIAGNOSTICS */}
            <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-2xl space-y-2">
              <span className="text-xs font-black uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                <span>🔍</span>
                <span>Root-Cause Lag Analysis</span>
              </span>
              {lagReasons.length > 0 ? (
                <div className="space-y-1.5">
                  {lagReasons.map((reason, idx) => (
                    <p key={idx} className="text-xs text-amber-950 font-medium leading-relaxed">
                      {reason}
                    </p>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-emerald-900 font-bold">
                  ✓ Outstanding consistency! All 4 pillars are executing on standard with no major lag factors.
                </p>
              )}
            </div>

            {/* 7-DAY AVERAGES BREAKDOWN */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl">
                <span className="text-[10px] text-slate-400 uppercase font-bold block">7d Avg Calories</span>
                <span className="font-bold text-slate-900 text-sm">{pillarMetrics.sevenDayAvgCalories} kcal/d</span>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl">
                <span className="text-[10px] text-slate-400 uppercase font-bold block">7d Avg Protein</span>
                <span className="font-bold text-slate-900 text-sm">{pillarMetrics.sevenDayAvgProtein}g/d</span>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl">
                <span className="text-[10px] text-slate-400 uppercase font-bold block">7d Workouts Done</span>
                <span className="font-bold text-slate-900 text-sm">{pillarMetrics.weeklyWorkoutsCount} Sessions</span>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl">
                <span className="text-[10px] text-slate-400 uppercase font-bold block">7d Avg Deep Focus</span>
                <span className="font-bold text-slate-900 text-sm">{pillarMetrics.sevenDayAvgFocusHours} hrs/day</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(`UyirMei Weekly Lag Radar:\n- Calories: ${pillarMetrics.sevenDayAvgCalories} kcal/d\n- Protein: ${pillarMetrics.sevenDayAvgProtein}g/d\n- Workouts: ${pillarMetrics.weeklyWorkoutsCount} sessions\n- Focus: ${pillarMetrics.sevenDayAvgFocusHours}h/d\n- Screen: ${pillarMetrics.sevenDayAvgScreenHours}h/d`);
                alert('Weekly summary copied to clipboard!');
              }}
              className="w-full py-2.5 bg-slate-900 hover:bg-black text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer transition-all"
            >
              📋 Copy Weekly Radar Summary
            </button>
          </div>
        </div>
      )}

    </div>
  );
}

export default DashboardTab;