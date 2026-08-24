import { useState, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { GoogleGenAI } from '@google/genai';
import { 
  getLocalDateString, 
  getLocalTimeString,
  addDaysToLocalDate, 
  getUserTimezone 
} from '../lib/dateUtils';

export type ChallengeType = 'weight' | 'habit' | 'unified';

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
  workoutsCompleted: number;
  caloriesBurned: number;
  burnTarget: number;
  isRestDay: boolean;
  sleepHoursLogged: number;
  screenTimeLogged: number;
  isSleepFromYesterdayFallback: boolean;
  lastDataLoggedTimestamp: number;
}

interface StreakState {
  currentStreak: number;
  bestStreak: number;
  graceShields: number;
  graceShieldActive: boolean;
  lastActiveDate: string;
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
  progressAppreciation: string;
  crossPillarSynergy: string;
  courseOfAction: string;
  actionProtocol: string[];
  circadianGuidance: string;
  generated_at_time_str: string;
  generated_at_timestamp: number;
  generation_sec?: number;
}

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

export function DashboardTab({ userId }: { userId: string }) {
  const [selectedDate] = useState<string>(() => getLocalDateString());

  // User Profile Coaching Persona
  const [aiPersona, setAiPersona] = useState<string>('Stoic / No-Excuses');

  // Cross-Pillar Momentum Score & Metrics
  const [pillarMetrics, setPillarMetrics] = useState<CrossPillarMetrics>({
    dietScore: 0,
    workoutScore: 0,
    habitScore: 0,
    recoveryScore: 0,
    momentumScore: 0,
    caloriesConsumed: 0,
    caloriesTarget: 2199,
    proteinConsumed: 0,
    proteinTarget: 201,
    workoutsCompleted: 0,
    caloriesBurned: 0,
    burnTarget: 737,
    isRestDay: false,
    sleepHoursLogged: 0,
    screenTimeLogged: 0,
    isSleepFromYesterdayFallback: false,
    lastDataLoggedTimestamp: Date.now(),
  });

  // Floor Day Mode State
  const [isFloorMode, setIsFloorMode] = useState<boolean>(false);

  // Streak & Grace Shield Engine
  const [streakState, setStreakState] = useState<StreakState>({
    currentStreak: 1,
    bestStreak: 1,
    graceShields: 1,
    graceShieldActive: false,
    lastActiveDate: getLocalDateString(),
  });

  // Sprint / Challenge State
  const [activeChallenge, setActiveChallenge] = useState<Challenge | null>(null);
  const [completedChallenges, setCompletedChallenges] = useState<Challenge[]>([]);
  const [archivedChallenges, setArchivedChallenges] = useState<Challenge[]>([]);
  
  // Responsive Sprint Configurator State
  const [newChallengeType, setNewChallengeType] = useState<ChallengeType>('weight');
  const [newChallengeTitle, setNewChallengeTitle] = useState<string>('');
  const [startDateStr, setStartDateStr] = useState<string>(() => getLocalDateString());
  const [targetDateStr, setTargetDateStr] = useState<string>(() => addDaysToLocalDate(getLocalDateString(), 30));
  const [sprintDurationDays, setSprintDurationDays] = useState<number>(30);
  
  // Optional Weight Targets
  const [startWeightInput, setStartWeightInput] = useState<string>('');
  const [targetWeightInput, setTargetWeightInput] = useState<string>('');
  const [targetDailyFocusHours, setTargetDailyFocusHours] = useState<string>('8.0');
  const [commitmentNotes, setCommitmentNotes] = useState<string>('');

  // Live Telemetry & Countdown
  const [timerPhase, setTimerPhase] = useState<'upcoming' | 'active' | 'completed'>('active');
  const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0 });
  const [currentWeightKg, setCurrentWeightKg] = useState<number>(100.45);
  const [sprintTotalFocusHours, setSprintTotalFocusHours] = useState<number>(0);

  // AI Daily Synthesis State
  const [isGeneratingSynthesis, setIsGeneratingSynthesis] = useState<boolean>(false);
  const [aiSynthesis, setAiSynthesis] = useState<AiSynthesisResult | null>(null);
  const [synthesisSeconds, setSynthesisSeconds] = useState<number>(0);
  const [synthesisElapsedSecs, setSynthesisElapsedSecs] = useState<number | null>(null);

  // Weekly Progress Summary Modal
  const [showWeeklyModal, setShowWeeklyModal] = useState<boolean>(false);
  const [weeklyDigest, setWeeklyDigest] = useState<WeeklyDigest | null>(null);

  // Accordion Section States
  const [isSprintExpanded, setIsSprintExpanded] = useState<boolean>(false);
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

  // Window Focus Listener for Live Cross-Tab Sync
  useEffect(() => {
    const handleSync = () => {
      calculateCrossPillarMetrics(selectedDate);
      fetchChallenges();
    };
    window.addEventListener('focus', handleSync);
    return () => window.removeEventListener('focus', handleSync);
  }, [selectedDate, userId]);

  useEffect(() => {
    fetchUserPersona();
    fetchChallenges();
    fetchLatestBodyWeight();
    loadStreakData();
    loadFloorModeStatus();
    initCrossPillarEngine();
  }, [userId, selectedDate]);

  // Countdown Ticker with Auto-Completion Transition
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

  const fetchUserPersona = async () => {
    const { data } = await supabase
      .from('profiles')
      .select('ai_coaching_persona')
      .eq('id', userId)
      .maybeSingle();

    if (data?.ai_coaching_persona) {
      setAiPersona(data.ai_coaching_persona);
    }
  };

  const loadFloorModeStatus = () => {
    const isFloor = localStorage.getItem(`zeno_floor_mode_${userId}_${selectedDate}`) === 'true';
    setIsFloorMode(isFloor);
  };

  const toggleFloorMode = () => {
    const next = !isFloorMode;
    setIsFloorMode(next);
    localStorage.setItem(`zeno_floor_mode_${userId}_${selectedDate}`, String(next));
    calculateCrossPillarMetrics(selectedDate);
  };

  const fetchLatestBodyWeight = async () => {
    const { data } = await supabase
      .from('body_metrics')
      .select('weight_kg, target_weight_kg')
      .eq('user_id', userId)
      .order('log_date', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (data) {
      const w = parseFloat(String(data.weight_kg));
      if (!isNaN(w)) {
        setCurrentWeightKg(w);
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
    }

    if (!autoRunTriggered.current && selectedDate === getLocalDateString()) {
      autoRunTriggered.current = true;
      runDailySynthesis(metrics);
    }
  };

  // Cross-Pillar Metrics Aggregation
  const calculateCrossPillarMetrics = async (dateStr: string): Promise<CrossPillarMetrics> => {
    const yesterdayStr = addDaysToLocalDate(dateStr, -1);

    const [
      { data: dietTargetsDb },
      { data: foodLogsDb },
      { data: bodyMetricsDb },
      { data: workoutsDb },
      { data: restDayLogsDb },
      { data: habitsDb },
      { data: habitLogsDb },
      { data: todayDailyLogsDb },
      { data: yesterdayDailyLogsDb }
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
    ]);

    const localFoodLogsRaw = localStorage.getItem(`zeno_daily_food_logs_${userId}_${dateStr}`);
    const localFoodLogs: any[] = localFoodLogsRaw ? JSON.parse(localFoodLogsRaw) : [];
    const mergedFoodLogs = (foodLogsDb && foodLogsDb.length > 0) ? foodLogsDb : localFoodLogs;

    // Diet Adherence
    const targetCals = dietTargetsDb?.daily_calories || 2199;
    const targetProtein = Number(dietTargetsDb?.protein_grams) || 201;
    const consumedCals = mergedFoodLogs.reduce((acc, i) => acc + (Number(i.calories) || 0), 0);
    const consumedProtein = mergedFoodLogs.reduce((acc, i) => acc + (Number(i.protein_g) || 0), 0);

    let dietScore = 0;
    if (consumedCals > 0) {
      const calRatio = Math.min(1.0, consumedCals / targetCals);
      const proteinRatio = Math.min(1.0, consumedProtein / targetProtein);
      dietScore = Math.round((calRatio * 0.5 + proteinRatio * 0.5) * 100);
    }

    // Physical Output
    const isRestDayActive = !!restDayLogsDb || localStorage.getItem(`zeno_rest_day_${userId}_${dateStr}`) === 'true';
    const targetBurn = bodyMetricsDb?.target_calorie_burn || 737;
    const actualBurn = (workoutsDb || []).filter((w) => w.is_completed).reduce((acc, w) => acc + (w.calories_burned || 0), 0);
    const workoutsCount = (workoutsDb || []).filter((w) => w.is_completed).length;

    let workoutScore = 0;
    if (isRestDayActive || isFloorMode) {
      workoutScore = 100;
    } else if (actualBurn > 0) {
      workoutScore = Math.min(100, Math.round((actualBurn / targetBurn) * 100));
    }

    // Habit Discipline
    const totalHabits = habitsDb?.length || 0;
    const completedHabits = (habitLogsDb || []).filter((h) => h.is_completed).length;
    const totalFocusMins = (habitLogsDb || []).reduce((acc, h) => acc + (h.logged_duration_mins || 0), 0);

    let habitScore = 0;
    if (totalHabits > 0 || totalFocusMins > 0) {
      const checklistRatio = totalHabits > 0 ? completedHabits / totalHabits : 0;
      const focusRatio = Math.min(1.0, totalFocusMins / (8 * 60));
      habitScore = Math.round((checklistRatio * 0.6 + focusRatio * 0.4) * 100);
    }

    // Sleep & Recovery
    let sleepHours = todayDailyLogsDb?.sleep_hours || 0;
    let screenHours = todayDailyLogsDb?.screen_time_hours || 0;
    let isSleepFallback = false;

    if (sleepHours <= 0 && yesterdayDailyLogsDb?.sleep_hours && yesterdayDailyLogsDb.sleep_hours > 0) {
      sleepHours = yesterdayDailyLogsDb.sleep_hours;
      isSleepFallback = true;
    }

    const sleepScore = Math.min(100, Math.round((sleepHours / 7.5) * 100));
    const screenPenalty = screenHours > 3 ? (screenHours - 3) * 10 : 0;
    const recoveryScore = Math.max(0, Math.round(sleepScore - screenPenalty));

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
      workoutsCompleted: workoutsCount,
      caloriesBurned: actualBurn,
      burnTarget: targetBurn,
      isRestDay: isRestDayActive,
      sleepHoursLogged: sleepHours,
      screenTimeLogged: screenHours,
      isSleepFromYesterdayFallback: isSleepFallback,
      lastDataLoggedTimestamp: Date.now(),
    };

    setPillarMetrics(calculated);
    updateStreakEngine(compositeMomentum);
    return calculated;
  };

  const updateStreakEngine = (momentum: number) => {
    const today = getLocalDateString();
    let state = { ...streakState };

    if (state.lastActiveDate !== today) {
      if (momentum >= 40 || isFloorMode) {
        state.currentStreak += 1;
        state.bestStreak = Math.max(state.bestStreak, state.currentStreak);
        state.graceShieldActive = false;
        state.lastActiveDate = today;
      } else if (state.graceShields > 0 && !state.graceShieldActive) {
        state.graceShields -= 1;
        state.graceShieldActive = true;
        state.lastActiveDate = today;
      } else if (!state.graceShieldActive) {
        state.currentStreak = 1;
        state.lastActiveDate = today;
      }
      setStreakState(state);
      localStorage.setItem(`zeno_streak_state_${userId}`, JSON.stringify(state));
    }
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

  // Concise Persona-Driven AI Synthesis
  const runDailySynthesis = async (metricsToUse?: CrossPillarMetrics) => {
    setIsGeneratingSynthesis(true);
    const startTime = Date.now();
    const metrics = metricsToUse || pillarMetrics;
    const currentTimeStr = formatTo12Hour(getLocalTimeString());

    try {
      const apiKey = getApiKey();
      if (!apiKey) {
        setIsGeneratingSynthesis(false);
        return;
      }

      const ai = new GoogleGenAI({ apiKey });
      const prompt = `You are Zeno's Executive Performance Coach with persona "${aiPersona}".
Analyze today's performance for ${selectedDate} in timezone "${getUserTimezone()}".

METRICS REALITY:
- Nutrition: ${metrics.caloriesConsumed} / ${metrics.caloriesTarget} kcal (${metrics.proteinConsumed}g / ${metrics.proteinTarget}g Protein)
- Workout Output: ${metrics.isRestDay ? 'Active Rest Day' : `${metrics.workoutsCompleted} workouts, ${metrics.caloriesBurned} / ${metrics.burnTarget} kcal burned`}
- Habit Discipline: ${metrics.habitScore}%
- Sleep: ${metrics.sleepHoursLogged} hrs ${metrics.isSleepFromYesterdayFallback ? '(Night Before Baseline)' : ''} | Screen Time: ${metrics.screenTimeLogged} hrs
- Floor Day Active: ${isFloorMode ? 'YES' : 'NO'}

COACHING STYLE & RULES:
- Persona Voice: ${aiPersona}.
- Structure: Keep each field to 1 tight, high-impact sentence. No fluff.
- Commands: Exactly 3 brief action steps (<10 words each).

Return ONLY JSON:
{
  "conditionStatus": "Peak Condition" | "Moderate Momentum" | "Needs Realignment",
  "readinessScore": integer (0 to 100),
  "progressAppreciation": "1 punchy sentence validating what they logged today.",
  "crossPillarSynergy": "1 concise sentence connecting diet/sleep to physical and focus capacity.",
  "courseOfAction": "1 concise sentence stating how to close remaining targets.",
  "actionProtocol": ["Action 1", "Action 2", "Action 3"],
  "circadianGuidance": "1 sentence directive for current circadian timing."
}`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-flash',
          contents: prompt,
        })
      );

      const elapsedSec = parseFloat(((Date.now() - startTime) / 1000).toFixed(1));
      let cleanText = response.text || '';
      cleanText = cleanText.replace(/```json/g, '').replace(/```/g, '').trim();
      const match = cleanText.match(/\{[\s\S]*\}/);

      if (match) {
        const result = JSON.parse(match[0]);
        const finalObj: AiSynthesisResult = {
          conditionStatus: result.conditionStatus || 'Moderate Momentum',
          readinessScore: result.readinessScore || metrics.momentumScore,
          progressAppreciation: result.progressAppreciation || `Strong start with ${metrics.caloriesConsumed} kcal and ${metrics.proteinConsumed}g protein logged.`,
          crossPillarSynergy: result.crossPillarSynergy || 'Adequate fuel and sleep directly support scheduled physical sets and focus windows.',
          courseOfAction: result.courseOfAction || `Target your remaining protein (${metrics.proteinTarget - metrics.proteinConsumed}g) in your next meal.`,
          actionProtocol: result.actionProtocol || ['Hit remaining protein goal', 'Execute planned physical movement', 'Power down screens 60m before bed'],
          circadianGuidance: result.circadianGuidance || 'Prioritize hydration and clean protein to maintain steady afternoon energy.',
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
      if (active) {
        setIsSprintExpanded(true);
      }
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

  // Bidirectional Days / Date Handlers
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

    if (activeChallenge?.id) {
      await supabase
        .from('challenges')
        .update({ is_active: false, status: 'archived' })
        .eq('id', activeChallenge.id);
    }

    let title = newChallengeTitle.trim();
    if (!title) {
      title = newChallengeType === 'weight'
        ? (startWeightInput && targetWeightInput)
          ? `Weight Recomposition: ${startWeightInput}kg → ${targetWeightInput}kg`
          : `Weight Recomposition Sprint (${sprintDurationDays} Days)`
        : newChallengeType === 'habit'
        ? `Deep Focus Sprint (${sprintDurationDays} Days)`
        : `Unified Sovereignty Protocol (${sprintDurationDays} Days)`;
    }

    const newChallengePayload: Partial<Challenge> = {
      user_id: userId,
      challenge_type: newChallengeType,
      title,
      start_date: new Date(startDateStr).toISOString(),
      target_date: new Date(targetDateStr).toISOString(),
      duration_days: sprintDurationDays,
      start_weight_kg: startWeightInput ? parseFloat(startWeightInput) : undefined,
      target_weight_kg: targetWeightInput ? parseFloat(targetWeightInput) : undefined,
      target_daily_focus_hours: parseFloat(targetDailyFocusHours) || 8,
      commitment_notes: commitmentNotes.trim() || undefined,
      is_active: true,
      status: 'active',
    };

    const { error } = await supabase.from('challenges').insert(newChallengePayload);
    if (!error) {
      setNewChallengeTitle('');
      setStartWeightInput('');
      setTargetWeightInput('');
      setCommitmentNotes('');
      fetchChallenges();
      setIsSprintExpanded(true);
    }
  };

  const stopAndArchiveChallenge = async () => {
    if (!activeChallenge?.id) return;
    await supabase.from('challenges').update({ is_active: false, status: 'archived' }).eq('id', activeChallenge.id);
    fetchChallenges();
  };

  const deleteChallenge = async (id: string) => {
    if (!confirm('Permanently delete this challenge record?')) return;
    await supabase.from('challenges').delete().eq('id', id);
    fetchChallenges();
  };

  // Weight Sprint Calculations
  const startW = activeChallenge?.start_weight_kg;
  const targetW = activeChallenge?.target_weight_kg;
  const hasWeightTargets = typeof startW === 'number' && typeof targetW === 'number';
  const totalWeightToLose = hasWeightTargets ? Math.max(0.1, startW - targetW) : 0;
  const actualWeightLost = hasWeightTargets ? Math.max(0, startW - currentWeightKg) : 0;
  const weightProgressPct = hasWeightTargets ? Math.min(100, Math.round((actualWeightLost / totalWeightToLose) * 100)) : 0;
  const kgRemaining = hasWeightTargets ? Math.max(0, parseFloat((currentWeightKg - targetW).toFixed(2))) : 0;

  // Time Elapsed Calculation
  let timeElapsedPct = 0;
  if (activeChallenge?.start_date && activeChallenge?.target_date) {
    const sMs = new Date(activeChallenge.start_date).getTime();
    const eMs = new Date(activeChallenge.target_date).getTime();
    const nowMs = Date.now();
    timeElapsedPct = Math.min(100, Math.max(0, Math.round(((nowMs - sMs) / (eMs - sMs)) * 100)));
  }

  const getPaceBadge = () => {
    if (activeChallenge?.challenge_type === 'weight' && hasWeightTargets) {
      if (weightProgressPct >= timeElapsedPct + 5) return { label: '🚀 Ahead of Target Pace', style: 'bg-emerald-100 text-emerald-900 border-emerald-300' };
      if (weightProgressPct >= timeElapsedPct - 5) return { label: '⚡ On Track with Goal', style: 'bg-indigo-100 text-indigo-900 border-indigo-300' };
      return { label: '⚠️ Behind Target Pace', style: 'bg-amber-100 text-amber-900 border-amber-300' };
    }
    return { label: '⚡ Sprint Active', style: 'bg-emerald-100 text-emerald-900 border-emerald-300' };
  };

  const sprintPace = getPaceBadge();

  // Freshness calculation
  const hasNewLogsSinceReport = aiSynthesis?.generated_at_timestamp 
    ? pillarMetrics.lastDataLoggedTimestamp > aiSynthesis.generated_at_timestamp 
    : false;

  return (
    <div className="space-y-4 sm:space-y-6">
      
      {/* 1. TOP MOMENTUM & STREAK BANNER */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 bg-emerald-100 text-emerald-900 rounded-2xl flex items-center justify-center text-xl font-black shrink-0 shadow-2xs">
              {pillarMetrics.momentumScore}%
            </div>
            <div className="min-w-0">
              <span className="text-xs sm:text-sm font-bold text-slate-900 block truncate">
                Daily Momentum: {pillarMetrics.momentumScore >= 80 ? 'Peak Discipline 🔥' : pillarMetrics.momentumScore >= 40 ? 'Steady Flow ⚡' : 'Building Up 🌱'}
              </span>
              <span className="text-[10px] sm:text-[11px] text-slate-500 font-medium block truncate">
                Diet ({pillarMetrics.dietScore}%) • Training ({pillarMetrics.workoutScore}%) • Habits ({pillarMetrics.habitScore}%)
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleFloorMode}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all self-start sm:self-auto cursor-pointer ${
              isFloorMode
                ? 'bg-amber-100 text-amber-950 border-amber-300 shadow-2xs'
                : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-300'
            }`}
          >
            {isFloorMode ? '🛡️ Floor Day Active' : '⚡ Full Target Mode'}
          </button>
        </div>

        {/* RESPONSIVE STREAK & REPORT PILLS */}
        <div className="grid grid-cols-3 gap-2 text-center text-xs pt-1 border-t border-slate-100">
          <div className="p-2 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-center gap-1 font-semibold text-slate-800 shadow-2xs">
            <span>🔥</span>
            <span className="truncate">{streakState.currentStreak}d Streak</span>
          </div>

          <div className={`p-2 rounded-xl flex items-center justify-center gap-1 font-semibold border shadow-2xs ${
            streakState.graceShieldActive
              ? 'bg-amber-50 text-amber-900 border-amber-300 animate-pulse'
              : 'bg-emerald-50 text-emerald-900 border-emerald-200'
          }`}>
            <span>🛡️</span>
            <span className="truncate">{streakState.graceShieldActive ? 'Shield Active' : `${streakState.graceShields} Shield`}</span>
          </div>

          <button
            type="button"
            onClick={() => setShowWeeklyModal(true)}
            className="p-2 bg-slate-900 hover:bg-black text-white rounded-xl flex items-center justify-center gap-1 font-semibold cursor-pointer shadow-2xs transition-all"
          >
            <span>📊</span>
            <span className="truncate">7d Report</span>
          </button>
        </div>
      </div>

      {/* 2. DAILY PERFORMANCE DIAGNOSTIC HUB */}
      <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">Daily Performance Diagnostic</h2>
            <p className="text-xs text-slate-500">Cross-pillar triangulation across Diet, Training, Focus, and Sleep</p>
          </div>

          <div className="flex items-center gap-2">
            {synthesisElapsedSecs !== null && (
              <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                ⚡ Generated in {synthesisElapsedSecs}s
              </span>
            )}

            <button
              type="button"
              onClick={() => runDailySynthesis()}
              disabled={isGeneratingSynthesis}
              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50 transition-all flex items-center gap-1 shrink-0"
            >
              <span>⚡</span>
              <span>{isGeneratingSynthesis ? `Analyzing (${synthesisSeconds}s)...` : 'Refresh Diagnostic'}</span>
            </button>
          </div>
        </div>

        {/* LOG FRESHNESS AWARENESS BANNER */}
        {aiSynthesis && (
          <div className={`p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            hasNewLogsSinceReport 
              ? 'bg-amber-50 border-amber-300 text-amber-950 font-semibold' 
              : 'bg-slate-50 border-slate-200 text-slate-600 font-medium'
          }`}>
            <span className="truncate">
              {hasNewLogsSinceReport 
                ? `⚡ New logs detected across tabs since ${aiSynthesis.generated_at_time_str}. Tap Refresh Diagnostic to update.`
                : `✓ Report generated at ${aiSynthesis.generated_at_time_str}. Up to date (No new logs recorded).`}
            </span>
          </div>
        )}

        {/* 4-PILLAR PROGRESS MATRIX (BALANCED 2-ROW NON-TRUNCATING LAYOUT) */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-semibold text-slate-700 truncate">🥗 Diet Adherence</span>
              <span className="text-xs font-bold text-slate-900 shrink-0">{pillarMetrics.dietScore}%</span>
            </div>
            <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
              <div className="bg-emerald-600 h-full rounded-full transition-all" style={{ width: `${pillarMetrics.dietScore}%` }} />
            </div>
            <span className="text-[10px] text-slate-500 font-medium block truncate">
              {pillarMetrics.caloriesConsumed}/{pillarMetrics.caloriesTarget} kcal ({pillarMetrics.proteinConsumed}g P)
            </span>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-semibold text-slate-700 truncate">🏋️ Physical Training</span>
              <span className="text-xs font-bold text-slate-900 shrink-0">{pillarMetrics.workoutScore}%</span>
            </div>
            <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
              <div className="bg-amber-600 h-full rounded-full transition-all" style={{ width: `${pillarMetrics.workoutScore}%` }} />
            </div>
            <span className="text-[10px] text-slate-500 font-medium block truncate">
              {pillarMetrics.isRestDay ? '🛌 Active Rest Day' : `${pillarMetrics.caloriesBurned}/${pillarMetrics.burnTarget} kcal`}
            </span>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-semibold text-slate-700 truncate">⚡ Habit Discipline</span>
              <span className="text-xs font-bold text-slate-900 shrink-0">{pillarMetrics.habitScore}%</span>
            </div>
            <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
              <div className="bg-indigo-600 h-full rounded-full transition-all" style={{ width: `${pillarMetrics.habitScore}%` }} />
            </div>
            <span className="text-[10px] text-slate-500 font-medium block truncate">
              Non-negotiables & focus blocks
            </span>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-semibold text-slate-700 truncate">
                🛌 Sleep ({pillarMetrics.sleepHoursLogged}h {pillarMetrics.isSleepFromYesterdayFallback ? 'Prior' : ''})
              </span>
              <span className="text-xs font-bold text-slate-900 shrink-0">{pillarMetrics.recoveryScore}%</span>
            </div>
            <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
              <div className="bg-sky-600 h-full rounded-full transition-all" style={{ width: `${pillarMetrics.recoveryScore}%` }} />
            </div>
            <span className="text-[10px] text-slate-500 font-medium block truncate">
              Target: 7.5h sleep / day
            </span>
          </div>
        </div>

        {/* SCAN-FRIENDLY ACTIONABLE AI SYNTHESIS */}
        {aiSynthesis && (
          <div className="p-4 bg-slate-50/90 border border-slate-200 rounded-2xl space-y-3 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  📌 Daily Executive Briefing
                </span>
                <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded">
                  Persona: {aiPersona}
                </span>
              </div>

              <span className={`text-[10px] font-semibold uppercase px-2.5 py-0.5 rounded-lg border self-start sm:self-auto ${
                aiSynthesis.conditionStatus === 'Peak Condition' ? 'bg-emerald-100 text-emerald-900 border-emerald-300' :
                aiSynthesis.conditionStatus === 'Needs Realignment' ? 'bg-amber-100 text-amber-900 border-amber-300' :
                'bg-indigo-100 text-indigo-900 border-indigo-300'
              }`}>
                {aiSynthesis.conditionStatus}
              </span>
            </div>

            {/* APPRECIATION & SYNERGY */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
              <div className="p-2.5 bg-white border border-slate-200 border-l-4 border-l-emerald-500 rounded-xl space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-900 block">
                  👏 Execution Acknowledgment
                </span>
                <p className="text-slate-700 leading-relaxed font-normal">
                  {aiSynthesis.progressAppreciation}
                </p>
              </div>

              <div className="p-2.5 bg-white border border-slate-200 border-l-4 border-l-indigo-500 rounded-xl space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-900 block">
                  ⚡ Cross-Pillar Synergy
                </span>
                <p className="text-slate-700 leading-relaxed font-normal">
                  {aiSynthesis.crossPillarSynergy}
                </p>
              </div>
            </div>

            {/* ACTION PROTOCOL (3 BULLETS) */}
            <div className="space-y-1 pt-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                Next Steps to Close the Day
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {aiSynthesis.actionProtocol.map((cmd, i) => (
                  <div key={i} className="p-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 flex items-center gap-1.5 shadow-2xs">
                    <span className="text-emerald-600 font-bold shrink-0">✓</span>
                    <span className="truncate">{cmd}</span>
                  </div>
                ))}
              </div>
            </div>

            {aiSynthesis.circadianGuidance && (
              <div className="p-2.5 bg-sky-50/70 border border-sky-200 rounded-xl text-xs text-sky-950 font-medium">
                🕒 <strong>Circadian Sync:</strong> {aiSynthesis.circadianGuidance}
              </div>
            )}
          </div>
        )}
      </div>

      {/* SECTION 3: DISCIPLINE SPRINT COUNTDOWN */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div
          onClick={() => setIsSprintExpanded(!isSprintExpanded)}
          className="p-3.5 sm:p-4 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-all select-none"
        >
          <div className="flex items-center gap-2">
            <svg
              className={`w-4 h-4 text-slate-500 transition-transform duration-200 ${isSprintExpanded ? 'rotate-0 text-emerald-700' : '-rotate-90'}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
            </svg>
            <span className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-1.5">
              <span>⚡</span>
              <span>Discipline Sprint: {activeChallenge ? activeChallenge.title : 'Configure Sprints'}</span>
            </span>
          </div>

          {activeChallenge && (
            <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
              {activeChallenge.duration_days} Days ({timeElapsedPct}% elapsed)
            </span>
          )}
        </div>

        {isSprintExpanded && (
          <div className="p-3.5 sm:p-5 pt-0 space-y-4 border-t border-slate-100">
            {activeChallenge ? (
              <div className="space-y-4 mt-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-xs font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${
                        timerPhase === 'upcoming' 
                          ? 'bg-amber-50 text-amber-800 border-amber-200' 
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}>
                        {timerPhase === 'upcoming' ? '⌛ Pending Start' : `⚡ ${activeChallenge.duration_days}-Day Sprint Active`}
                      </span>
                      <span className={`text-xs font-bold uppercase px-2 py-0.5 rounded border ${sprintPace.style}`}>
                        {sprintPace.label}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 mt-1.5 text-xs text-slate-500 font-medium">
                      <span>Start: <strong>{formatLocalDate(activeChallenge.start_date)}</strong></span>
                      <span>•</span>
                      <span>Target: <strong>{formatLocalDate(activeChallenge.target_date)}</strong></span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={stopAndArchiveChallenge}
                    className="text-xs font-semibold text-rose-600 hover:bg-rose-50 px-3 py-1.5 rounded-xl border border-rose-200 cursor-pointer transition-all self-start sm:self-auto"
                  >
                    Stop & Archive Sprint
                  </button>
                </div>

                {activeChallenge.commitment_notes && (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                      📌 Sprint Non-Negotiable Commitment
                    </span>
                    <p className="text-xs font-medium text-slate-800 italic leading-relaxed">
                      "{activeChallenge.commitment_notes}"
                    </p>
                  </div>
                )}

                {/* OPTIONAL WEIGHT PROGRESSION BAR */}
                {activeChallenge.challenge_type === 'weight' && hasWeightTargets && (
                  <div className="p-3.5 bg-emerald-50/60 border border-emerald-200 rounded-2xl space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-emerald-950">Scale Weight Progression</span>
                      <span className="font-semibold text-emerald-800">
                        {actualWeightLost.toFixed(1)}kg lost / {totalWeightToLose.toFixed(1)}kg target ({weightProgressPct}%)
                      </span>
                    </div>
                    <div className="w-full bg-emerald-200/80 rounded-full h-2.5 overflow-hidden">
                      <div className="bg-emerald-600 h-full rounded-full transition-all" style={{ width: `${weightProgressPct}%` }} />
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-600 font-medium pt-0.5">
                      <span>Start: {startW}kg</span>
                      <span className="font-bold text-slate-900">Current: {currentWeightKg}kg</span>
                      <span>Target: {targetW}kg ({kgRemaining}kg to go)</span>
                    </div>
                  </div>
                )}

                {activeChallenge.challenge_type === 'habit' && (
                  <div className="p-3.5 bg-indigo-50/60 border border-indigo-200 rounded-2xl space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-indigo-950">Sprint Deep Focus Hours</span>
                      <span className="font-semibold text-indigo-800">
                        {sprintTotalFocusHours} hrs logged
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 font-medium">
                      Daily commitment: <strong>{activeChallenge.target_daily_focus_hours || 8} hrs/day</strong> focus window.
                    </div>
                  </div>
                )}

                {/* COUNTDOWN TICKER */}
                <div className="grid grid-cols-4 gap-2.5 text-center">
                  {[
                    { label: 'Days', val: timeLeft.days },
                    { label: 'Hours', val: timeLeft.hours },
                    { label: 'Minutes', val: timeLeft.minutes },
                    { label: 'Seconds', val: timeLeft.seconds },
                  ].map((item) => (
                    <div key={item.label} className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl">
                      <span className="block text-xl sm:text-2xl font-black text-slate-900 font-mono">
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
              <form onSubmit={startNewCustomSprint} className="space-y-4 mt-3">
                <div className="space-y-2">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    1. Select Challenge Mode *
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {[
                      { id: 'weight', title: '🏋️ Weight Recomp Sprint', desc: 'Optional baseline & target weight reduction' },
                      { id: 'habit', title: '⚡ Habit & Focus Sprint', desc: 'Target daily deep focus hours & streaks' },
                      { id: 'unified', title: '👑 Unified Protocol', desc: 'Both weight loss and habit execution combined' },
                    ].map((mode) => (
                      <div
                        key={mode.id}
                        onClick={() => setNewChallengeType(mode.id as ChallengeType)}
                        className={`p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between space-y-1 ${
                          newChallengeType === mode.id
                            ? 'bg-emerald-50 border-emerald-500 shadow-2xs'
                            : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <span className="text-xs font-bold text-slate-900">{mode.title}</span>
                        <p className="text-[10px] text-slate-500 font-normal leading-relaxed">{mode.desc}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pt-1 border-t border-slate-100">
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                      Custom Challenge Title (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. 30-Day Lean Recomp Sprint"
                      value={newChallengeTitle}
                      onChange={(e) => setNewChallengeTitle(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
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
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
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
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                      Target End Date (Auto-Sync) *
                    </label>
                    <input
                      type="date"
                      required
                      value={targetDateStr}
                      onChange={(e) => handleTargetDateChange(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                    />
                  </div>

                  {newChallengeType !== 'habit' && (
                    <>
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                          Start Weight (kg) - Optional
                        </label>
                        <input
                          type="number"
                          step="any"
                          placeholder="e.g. 100.45"
                          value={startWeightInput}
                          onChange={(e) => setStartWeightInput(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                          Target Weight (kg) - Optional
                        </label>
                        <input
                          type="number"
                          step="any"
                          placeholder="e.g. 85.0"
                          value={targetWeightInput}
                          onChange={(e) => setTargetWeightInput(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                        />
                      </div>
                    </>
                  )}

                  {newChallengeType === 'habit' && (
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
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

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Sprint Commitment & Non-Negotiables (Optional)
                  </label>
                  <textarea
                    rows={2}
                    placeholder="e.g. Zero cheat meals on weekdays, minimum 7.5h sleep, train 5x/week."
                    value={commitmentNotes}
                    onChange={(e) => setCommitmentNotes(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 outline-none focus:border-emerald-600 bg-white resize-y"
                  />
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    className="w-full sm:w-auto px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl transition-all shadow-xs cursor-pointer"
                  >
                    🚀 Launch {sprintDurationDays}-Day Live Sprint
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>

      {/* SECTION 4: PAST SPRINTS ARCHIVE */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div
          onClick={() => setIsChallengesExpanded(!isChallengesExpanded)}
          className="p-3.5 sm:p-4 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-all select-none"
        >
          <div className="flex items-center gap-2">
            <svg
              className={`w-4 h-4 text-slate-500 transition-transform duration-200 ${isChallengesExpanded ? 'rotate-0 text-emerald-700' : '-rotate-90'}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
            </svg>
            <span className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-1.5">
              <span>🏆</span>
              <span>Past Sprints Archive</span>
            </span>
          </div>

          <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200">
            {completedChallenges.length + archivedChallenges.length} Total
          </span>
        </div>

        {isChallengesExpanded && (
          <div className="p-3.5 sm:p-5 pt-0 space-y-4 border-t border-slate-100">
            <div className="space-y-2 mt-3">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 block">
                🏆 Completed Victories ({completedChallenges.length})
              </span>
              {completedChallenges.length > 0 ? (
                completedChallenges.map((c) => (
                  <div
                    key={c.id}
                    className="p-3 bg-emerald-50/60 border border-emerald-200 rounded-xl flex items-center justify-between text-xs"
                  >
                    <div>
                      <span className="font-semibold text-emerald-950 block">{c.title} ({c.duration_days} Days) ✓</span>
                      <span className="text-[10px] text-slate-500">{formatLocalDate(c.start_date)} to {formatLocalDate(c.target_date)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => c.id && deleteChallenge(c.id)}
                      className="text-rose-600 font-semibold hover:underline text-xs cursor-pointer p-1"
                    >
                      Delete
                    </button>
                  </div>
                ))
              ) : (
                <p className="text-xs text-slate-400 py-1 italic">No completed sprints recorded yet.</p>
              )}
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-100">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                📁 Stopped / Archived Sprints ({archivedChallenges.length})
              </span>
              {archivedChallenges.length > 0 ? (
                archivedChallenges.map((c) => (
                  <div
                    key={c.id}
                    className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-800 block">{c.title} ({c.duration_days} Days - Stopped)</span>
                      <span className="text-[10px] text-slate-500">{formatLocalDate(c.start_date)} to {formatLocalDate(c.target_date)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => c.id && deleteChallenge(c.id)}
                      className="text-rose-600 font-semibold hover:underline text-xs cursor-pointer p-1"
                    >
                      Delete
                    </button>
                  </div>
                ))
              ) : (
                <p className="text-xs text-slate-400 py-1 italic">No archived sprints.</p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* MODAL: 1-PAGE SHAREABLE PROGRESS CARD */}
      {showWeeklyModal && weeklyDigest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 p-6 shadow-2xl space-y-4 text-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                  Weekly Protocol Digest
                </span>
                <h3 className="text-base font-bold text-slate-900 mt-1">7-Day Execution Report</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowWeeklyModal(false)}
                className="text-slate-400 hover:text-slate-700 font-bold p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">Weekly Discipline Tier</span>
                <span className="px-2.5 py-0.5 bg-purple-100 text-purple-950 border border-purple-300 font-bold text-xs rounded-lg">
                  {weeklyDigest.rankBadge} Tier ({weeklyDigest.compositeScore}%)
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 bg-white border border-slate-200 rounded-xl">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Avg Daily Intake</span>
                  <span className="font-bold text-slate-900">{weeklyDigest.avgCalories} kcal</span>
                </div>
                <div className="p-2.5 bg-white border border-slate-200 rounded-xl">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Avg Daily Protein</span>
                  <span className="font-bold text-slate-900">{weeklyDigest.avgProtein}g / day</span>
                </div>
                <div className="p-2.5 bg-white border border-slate-200 rounded-xl">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Workouts Done</span>
                  <span className="font-bold text-slate-900">{weeklyDigest.totalWorkouts} Sessions</span>
                </div>
                <div className="p-2.5 bg-white border border-slate-200 rounded-xl">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Deep Focus Hours</span>
                  <span className="font-bold text-slate-900">{weeklyDigest.totalFocusHours} hrs total</span>
                </div>
              </div>

              <div className="text-[11px] text-slate-500 font-medium text-center pt-1 border-t border-slate-200">
                Window: {weeklyDigest.startDate} to {weeklyDigest.endDate}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(`Zeno Weekly Execution:\n- Discipline: ${weeklyDigest.rankBadge} (${weeklyDigest.compositeScore}%)\n- Avg Calories: ${weeklyDigest.avgCalories} kcal\n- Protein: ${weeklyDigest.avgProtein}g\n- Workouts: ${weeklyDigest.totalWorkouts}\n- Focus Hours: ${weeklyDigest.totalFocusHours} hrs`);
                  alert('Weekly report copied to clipboard!');
                }}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer transition-all"
              >
                📋 Copy Summary to Share
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

export default DashboardTab;