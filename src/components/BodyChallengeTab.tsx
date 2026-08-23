import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { GoogleGenAI } from '@google/genai';
import { 
  getLocalDateString, 
  getLocalTimeString, 
  addDaysToLocalDate, 
  getUserTimezone 
} from '../lib/dateUtils';

interface BodyMetricRecord {
  id?: string;
  log_date: string;
  height_cm: number;
  weight_kg: number;
  dob: string;
  bmi: number;
  body_fat_pct: number;
  target_weight_kg: number;
  target_calorie_burn: number;
  normal_weight_min_kg?: number;
  normal_weight_max_kg?: number;
  transformation_pace?: string;
}

interface WorkoutLibraryItem {
  id?: string;
  name: string;
  category: string;
}

interface SetRow {
  set_number: number;
  reps: number | string;
  weight_kg: number | string;
}

interface DailyWorkoutItem {
  id?: string;
  log_date: string;
  workout_name: string;
  category: string;
  sets?: number;
  reps_per_set?: string;
  weight_lifted_kg?: number;
  duration_mins?: number;
  calories_burned: number;
  is_completed: boolean;
}

interface CompulsoryWorkoutItem {
  id: string;
  workout_name: string;
  category: string;
  target_details: string;
  calories_burned: number;
}

interface GeneratedExercise {
  id: string;
  name: string;
  details: string;
  category?: string;
  is_completed?: boolean;
}

interface GeneratedSession {
  session_type: string;
  duration_mins?: number;
  exercises: GeneratedExercise[];
}

interface GeneratedDayPlan {
  day_name: string;
  date_str?: string;
  focus: string;
  sessions: GeneratedSession[];
}

interface BodyAuditReport {
  generation_time_str: string;
  generation_duration_sec: number;
  alignment_score: number;
  status_headline: string;
  training_volume_diagnostic: string;
  progression_recovery_status: string;
  body_composition_burn_delta: string;
  actionable_directive: string;
}

const WORKOUT_CATEGORIES = ['Strength', 'Cardio', 'HIIT', 'Flexibility', 'Sports'] as const;

const DAILY_BODY_QUOTES = [
  { quote: "The body achieves what the mind believes. Discipline turns physical resistance into permanent power.", category: "Iron Mindset" },
  { quote: "You don't have to be extreme, just consistent. Small daily progress compounds into radical transformation.", category: "Consistency" },
  { quote: "Action breeds motivation, not the other way around. Step up to the bar and execute.", category: "Relentless Effort" },
  { quote: "Fat loss is an equation of discipline, patience, and unwavering daily standards.", category: "Metabolic Protocol" },
  { quote: "The pain of discipline weighs ounces, but the pain of regret weighs tons.", category: "Uncompromised Standards" },
  { quote: "Every rep and every stride is a deposit into your future physical sovereignty.", category: "Sovereign Body" },
  { quote: "Master the basics: progressive overload, clean fuel, and relentless daily movement.", category: "Basics First" }
];

const SPLIT_PROGRAM_PRESETS = [
  {
    id: 'arnold',
    name: 'Classic Antagonist (Chest+Tri / Back+Bi / Legs+Shoulders)',
    description: 'High-volume hypertrophy split pairing complementary muscle groups. Features dedicated arm and shoulder isolation.',
    badge: 'Classic Hypertrophy',
    recommended_days: '5-6 Days'
  },
  {
    id: 'ppl',
    name: 'Push / Pull / Legs (PPL 6-Day Protocol)',
    description: 'Evidence-based gold standard for fat loss & muscle retention. Stimulates major muscle groups 2x/week with 72h recovery.',
    badge: 'Optimal Fat Loss',
    recommended_days: '6 Days'
  },
  {
    id: 'upper_lower',
    name: 'Upper Body / Lower Body (4-Day Frequency)',
    description: 'High-intensity compound lift structure with 3 dedicated recovery/cardio days. Ideal for demanding weekly schedules.',
    badge: 'Strength & Recovery',
    recommended_days: '4 Days'
  },
  {
    id: 'full_body',
    name: 'Full Body Compound Circuit (3–4 Day Frequency)',
    description: 'Maximizes caloric burn per hour via high-density multi-joint compound movements and metabolic conditioning.',
    badge: 'High Calorie Burn',
    recommended_days: '3-4 Days'
  },
  {
    id: 'catchup_2day',
    name: '2-Day Catch-Up Blitz (Upper Density / Lower Density)',
    description: 'Missed workouts earlier this week? Compress volume into 2 high-yield sessions to reset training momentum before next week.',
    badge: '⚡ 2-Day Catch-Up',
    recommended_days: '2 Days'
  },
  {
    id: 'catchup_3day',
    name: '3-Day Re-Ignite Split (Full Body A / B / MetCon)',
    description: 'Designed for short weeks or missed cycles. Stimulates the entire physique across 3 focused days to prevent strength loss.',
    badge: '⚡ 3-Day Reset',
    recommended_days: '3 Days'
  }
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

const getDailyBodyQuote = (dateStr: string) => {
  let hash = 0;
  for (let i = 0; i < dateStr.length; i++) {
    hash = dateStr.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % DAILY_BODY_QUOTES.length;
  return DAILY_BODY_QUOTES[index];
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

export function BodyChallengeTab({ userId }: { userId: string }) {
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateString());

  // 1. Body Metrics State
  const [latestMetric, setLatestMetric] = useState<BodyMetricRecord | null>(null);
  const [metricHistory, setMetricHistory] = useState<BodyMetricRecord[]>([]);
  const [showHistoryExpansion, setShowHistoryExpansion] = useState<boolean>(false);
  const [metricLogDate, setMetricLogDate] = useState<string>(() => getLocalDateString());
  const [heightCm, setHeightCm] = useState<string>('175');
  const [weightKg, setWeightKg] = useState<string>('100.45');
  const [targetWeightCustom, setTargetWeightCustom] = useState<string>('82');
  const [dob, setDob] = useState<string>('1998-01-01');
  const [transformationPace, setTransformationPace] = useState<'light' | 'optimal' | 'aggressive'>('optimal');
  const [showMetricForm, setShowMetricForm] = useState<boolean>(false);

  // Edit Historical Baseline Metric State
  const [editingMetric, setEditingMetric] = useState<BodyMetricRecord | null>(null);
  const [editMetricDate, setEditMetricDate] = useState<string>('');
  const [editHeight, setEditHeight] = useState<string>('');
  const [editWeight, setEditWeight] = useState<string>('');
  const [editTargetWeight, setEditTargetWeight] = useState<string>('');
  const [editDob, setEditDob] = useState<string>('');
  const [editPace, setEditPace] = useState<'light' | 'optimal' | 'aggressive'>('optimal');

  // Healthy Weight Range
  const [normalWeightMin, setNormalWeightMin] = useState<number>(62);
  const [normalWeightMax, setNormalWeightMax] = useState<number>(83.4);

  // 2. Feature Section Accordions (ALL CLOSED BY DEFAULT)
  const [isAiReportExpanded, setIsAiReportExpanded] = useState<boolean>(false);
  const [isChecklistExpanded, setIsChecklistExpanded] = useState<boolean>(false);
  const [isTrackerExpanded, setIsTrackerExpanded] = useState<boolean>(false);
  const [isAiPlannerExpanded, setIsAiPlannerExpanded] = useState<boolean>(false);
  const [isLoggedWorkoutsExpanded, setIsLoggedWorkoutsExpanded] = useState<boolean>(false);

  // Rest Day Tracker State
  const [isRestDay, setIsRestDay] = useState<boolean>(false);
  const [trailingRestDaysCount, setTrailingRestDaysCount] = useState<number>(0);

  // AI Body Feedback State & Stopwatch
  const [aiBodyReport, setAiBodyReport] = useState<BodyAuditReport | null>(null);
  const [isGeneratingAudit, setIsGeneratingAudit] = useState<boolean>(false);
  const [auditSeconds, setAuditSeconds] = useState<number>(0);
  const [reportCompletedSecs, setReportCompletedSecs] = useState<number | null>(null);

  // 3. Multi-Set Weight Lifted State
  const [setRows, setSetRows] = useState<SetRow[]>([
    { set_number: 1, reps: '', weight_kg: '' },
    { set_number: 2, reps: '', weight_kg: '' },
    { set_number: 3, reps: '', weight_kg: '' },
  ]);

  // 4. AI Split Plan Generator State
  const [planFromDate, setPlanFromDate] = useState<string>(() => getLocalDateString());
  const [planToDate, setPlanToDate] = useState<string>(() => addDaysToLocalDate(getLocalDateString(), 6));
  const [selectedSplitType, setSelectedSplitType] = useState<string>('arnold');
  const [workoutLocation, setWorkoutLocation] = useState<'Gym' | 'Home'>('Gym');
  const [dailyFrequency, setDailyFrequency] = useState<'1 time' | '2 times'>('2 times');
  const [experienceLevel, setExperienceLevel] = useState<'trained' | 'beginner'>('trained');
  const [customWorkoutAdjustment, setCustomWorkoutAdjustment] = useState<string>(
    'Include 2 direct Core/Abs circuits. Tuesday only 20 min light session.'
  );
  const [selectedDayPlanIndex, setSelectedDayPlanIndex] = useState<number>(0);

  // AI Schedule Timer & Completion Note
  const [isGeneratingPlan, setIsGeneratingPlan] = useState<boolean>(false);
  const [generationSeconds, setGenerationSeconds] = useState<number>(0);
  const [planCompletedSecs, setPlanCompletedSecs] = useState<number | null>(null);
  const [aiWeeklyPlan, setAiWeeklyPlan] = useState<GeneratedDayPlan[]>([]);
  const [aiCoachingAdvice, setAiCoachingAdvice] = useState<string | null>(null);
  const [modifyingExId, setModifyingExId] = useState<string | null>(null);

  // 5. Daily Compulsory Workout Protocol State
  const [compulsoryWorkouts, setCompulsoryWorkouts] = useState<CompulsoryWorkoutItem[]>([]);
  const [completedCompulsoryIds, setCompletedCompulsoryIds] = useState<Set<string>>(new Set());
  const [showAddCompulsoryModal, setShowAddCompulsoryModal] = useState<boolean>(false);
  const [newCompulsoryName, setNewCompulsoryName] = useState<string>('');
  const [newCompulsoryCategory, setNewCompulsoryCategory] = useState<string>('Strength');
  const [newCompulsoryDetails, setNewCompulsoryDetails] = useState<string>('50 Reps');
  const [isCalculatingBurn, setIsCalculatingBurn] = useState<boolean>(false);

  // 6. Workout Library Management State
  const [workoutLibrary, setWorkoutLibrary] = useState<WorkoutLibraryItem[]>([]);
  const [showLibraryDrawer, setShowLibraryDrawer] = useState<boolean>(false);
  const [librarySearchFilter, setLibrarySearchFilter] = useState<string>('');
  const [libraryCategoryFilter, setLibraryCategoryFilter] = useState<string>('All');
  const [showNewLibraryModal, setShowNewLibraryModal] = useState<boolean>(false);
  const [newLibName, setNewLibName] = useState<string>('');
  const [newLibCategory, setNewLibCategory] = useState<string>('Strength');
  const [isSavingLibrary, setIsSavingLibrary] = useState<boolean>(false);
  const [editingLibItem, setEditingLibItem] = useState<WorkoutLibraryItem | null>(null);
  const [editLibName, setEditLibName] = useState<string>('');
  const [editLibCategory, setEditLibCategory] = useState<string>('Strength');

  // 7. Live Session Tracker Inputs
  const [workoutSearchInput, setWorkoutSearchInput] = useState<string>('');
  const [showSuggestions, setShowSuggestions] = useState<boolean>(false);
  const [workoutCategory, setWorkoutCategory] = useState<string>('Strength');
  const [durationMins, setDurationMins] = useState<string>('20');
  const [dailyWorkouts, setDailyWorkouts] = useState<DailyWorkoutItem[]>([]);
  const [targetBurnCals, setTargetBurnCals] = useState<number>(737);

  // 8. Educational "Why & How" State
  const [showWhyHowSection, setShowWhyHowSection] = useState<boolean>(false);

  const todaysQuote = getDailyBodyQuote(selectedDate);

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
    if (isGeneratingPlan) {
      interval = setInterval(() => setGenerationSeconds((s) => s + 1), 1000);
    } else {
      setGenerationSeconds(0);
      clearInterval(interval);
    }
    return () => clearInterval(interval);
  }, [isGeneratingPlan]);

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
    fetchWorkoutLibrary();
    fetchLatestBodyMetrics();
    fetchMetricHistory();
    loadCachedWeeklyPlan();
    loadCachedBodyReport(selectedDate);
  }, [userId]);

  useEffect(() => {
    fetchDailyWorkouts(selectedDate);
    fetchCompulsoryWorkouts(selectedDate);
    fetchDailyCalorieTarget(selectedDate);
    fetchRestDayStatus(selectedDate);
    fetchTrailingRestDaysCount(selectedDate);
  }, [selectedDate, userId]);

  // AUTO-CLEAN EXPIRED SCHEDULE WEEKS & SYNC CURRENT DAY
  const loadCachedWeeklyPlan = () => {
    const cached = localStorage.getItem(`zeno_ai_plan_${userId}`);
    const cachedAdvice = localStorage.getItem(`zeno_ai_coaching_${userId}`);
    const todayStr = getLocalDateString();

    if (cached) {
      try {
        const parsed: GeneratedDayPlan[] = JSON.parse(cached);
        const planDates = parsed.map((d) => d.date_str).filter(Boolean);
        const lastPlanDate = planDates[planDates.length - 1];

        if (lastPlanDate && lastPlanDate < todayStr) {
          localStorage.removeItem(`zeno_ai_plan_${userId}`);
          localStorage.removeItem(`zeno_ai_coaching_${userId}`);
          setAiWeeklyPlan([]);
          setAiCoachingAdvice(null);
          return;
        }

        setAiWeeklyPlan(parsed);
        const matchIdx = parsed.findIndex((d) => d.date_str === todayStr);
        setSelectedDayPlanIndex(matchIdx !== -1 ? matchIdx : 0);
      } catch (e) {}
    }
    if (cachedAdvice) setAiCoachingAdvice(cachedAdvice);
  };

  const loadCachedBodyReport = (dateStr: string) => {
    const cached = localStorage.getItem(`zeno_body_report_${userId}_${dateStr}`);
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        setAiBodyReport(parsed);
        setReportCompletedSecs(parsed.generation_duration_sec || null);
      } catch (e) {}
    } else {
      setAiBodyReport(null);
    }
  };

  const fetchRestDayStatus = async (dateStr: string) => {
    try {
      const { data } = await supabase
        .from('rest_day_logs')
        .select('*')
        .eq('user_id', userId)
        .eq('log_date', dateStr)
        .maybeSingle();

      if (data) {
        setIsRestDay(true);
      } else {
        const localRest = localStorage.getItem(`zeno_rest_day_${userId}_${dateStr}`);
        setIsRestDay(!!localRest);
      }
    } catch (e) {
      const localRest = localStorage.getItem(`zeno_rest_day_${userId}_${dateStr}`);
      setIsRestDay(!!localRest);
    }
  };

  const fetchTrailingRestDaysCount = async (dateStr: string) => {
    try {
      const startDate = addDaysToLocalDate(dateStr, -6);
      const { data } = await supabase
        .from('rest_day_logs')
        .select('log_date')
        .eq('user_id', userId)
        .gte('log_date', startDate)
        .lte('log_date', dateStr);

      setTrailingRestDaysCount(data ? data.length : 0);
    } catch (e) {
      setTrailingRestDaysCount(0);
    }
  };

  const toggleRestDayStatus = async () => {
    const newStatus = !isRestDay;
    setIsRestDay(newStatus);

    if (newStatus) {
      localStorage.setItem(`zeno_rest_day_${userId}_${selectedDate}`, 'true');
      try {
        await supabase.from('rest_day_logs').upsert({
          user_id: userId,
          log_date: selectedDate,
          notes: 'Active Rest & Recovery Day',
        }, { onConflict: 'user_id,log_date' });
      } catch (e) {}
    } else {
      localStorage.removeItem(`zeno_rest_day_${userId}_${selectedDate}`);
      try {
        await supabase.from('rest_day_logs').delete().eq('user_id', userId).eq('log_date', selectedDate);
      } catch (e) {}
    }
    fetchTrailingRestDaysCount(selectedDate);
  };

  const fetchWorkoutLibrary = async () => {
    const { data } = await supabase
      .from('workout_library')
      .select('*')
      .eq('user_id', userId)
      .order('name', { ascending: true });

    if (data && data.length > 0) {
      setWorkoutLibrary(data);
    } else {
      const defaultWorkouts = [
        { user_id: userId, name: 'Bench Press', category: 'Strength' },
        { user_id: userId, name: 'Incline Dumbbell Press', category: 'Strength' },
        { user_id: userId, name: 'Tricep Rope Pushdown', category: 'Strength' },
        { user_id: userId, name: 'Barbell Back Squats', category: 'Strength' },
        { user_id: userId, name: 'Lat Pulldown', category: 'Strength' },
        { user_id: userId, name: 'Barbell Bicep Curl', category: 'Strength' },
        { user_id: userId, name: 'Overhead Shoulder Press', category: 'Strength' },
        { user_id: userId, name: 'Hanging Leg Raises', category: 'Strength' },
        { user_id: userId, name: 'Treadmill Incline Walk', category: 'Cardio' },
        { user_id: userId, name: 'Badminton / Tennis Match', category: 'Sports' },
        { user_id: userId, name: 'Football / Soccer Training', category: 'Sports' },
        { user_id: userId, name: 'Burpee HIIT Circuit', category: 'HIIT' },
      ];
      await supabase.from('workout_library').insert(defaultWorkouts);
      setWorkoutLibrary(defaultWorkouts);
    }
  };

  const fetchLatestBodyMetrics = async () => {
    const { data } = await supabase
      .from('body_metrics')
      .select('*')
      .eq('user_id', userId)
      .order('log_date', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (data) {
      setLatestMetric(data);
      setHeightCm(String(data.height_cm));
      setWeightKg(String(data.weight_kg));
      setTargetWeightCustom(String(data.target_weight_kg || 82));
      setDob(data.dob);
      if (data.transformation_pace) {
        setTransformationPace(data.transformation_pace as any);
      }
      if (data.target_calorie_burn) {
        setTargetBurnCals(data.target_calorie_burn);
      }

      const hM = data.height_cm / 100;
      setNormalWeightMin(parseFloat((18.5 * hM * hM).toFixed(1)));
      setNormalWeightMax(parseFloat((24.9 * hM * hM).toFixed(1)));
    }
  };

  const fetchMetricHistory = async () => {
    const { data } = await supabase
      .from('body_metrics')
      .select('*')
      .eq('user_id', userId)
      .order('log_date', { ascending: false });

    if (data) setMetricHistory(data);
  };

  const fetchDailyWorkouts = async (dateStr: string) => {
    const { data } = await supabase
      .from('daily_workout_logs')
      .select('*')
      .eq('user_id', userId)
      .eq('log_date', dateStr)
      .order('created_at', { ascending: true });

    if (data) setDailyWorkouts(data);
    else setDailyWorkouts([]);
  };

  const fetchDailyCalorieTarget = async (dateStr: string) => {
    const { data } = await supabase
      .from('body_metrics')
      .select('target_calorie_burn')
      .eq('user_id', userId)
      .eq('log_date', dateStr)
      .maybeSingle();

    if (data && data.target_calorie_burn) {
      setTargetBurnCals(data.target_calorie_burn);
    }
  };

  const fetchCompulsoryWorkouts = async (dateStr: string) => {
    const { data: items } = await supabase
      .from('compulsory_workout_items')
      .select('*')
      .eq('user_id', userId);

    setCompulsoryWorkouts(items || []);

    const { data: logs } = await supabase
      .from('compulsory_workout_logs')
      .select('item_id')
      .eq('user_id', userId)
      .eq('log_date', dateStr)
      .eq('is_completed', true);

    if (logs) {
      setCompletedCompulsoryIds(new Set(logs.map((l) => l.item_id)));
    } else {
      setCompletedCompulsoryIds(new Set());
    }
  };

  const toggleCompulsoryWorkout = async (item: CompulsoryWorkoutItem) => {
    const isDone = completedCompulsoryIds.has(item.id);
    const updatedSet = new Set(completedCompulsoryIds);
    const autoLogName = `📌 ${item.workout_name} (${item.target_details})`;

    if (isDone) {
      updatedSet.delete(item.id);
      setDailyWorkouts((prev) => prev.filter((w) => w.workout_name !== autoLogName));

      await supabase.from('compulsory_workout_logs').delete().eq('user_id', userId).eq('item_id', item.id).eq('log_date', selectedDate);
      await supabase.from('daily_workout_logs').delete().eq('user_id', userId).eq('log_date', selectedDate).eq('workout_name', autoLogName);
    } else {
      updatedSet.add(item.id);
      const payload: DailyWorkoutItem = {
        log_date: selectedDate,
        workout_name: autoLogName,
        category: item.category,
        sets: 1,
        reps_per_set: item.target_details,
        weight_lifted_kg: 0,
        duration_mins: 15,
        calories_burned: item.calories_burned,
        is_completed: true,
      };

      setDailyWorkouts((prev) => [...prev, payload]);
      await supabase.from('compulsory_workout_logs').upsert({ user_id: userId, item_id: item.id, log_date: selectedDate, is_completed: true });
      await supabase.from('daily_workout_logs').insert({ user_id: userId, ...payload });
    }

    setCompletedCompulsoryIds(updatedSet);
    fetchDailyWorkouts(selectedDate);
  };

  const handleAddCompulsoryWorkoutItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCompulsoryName.trim()) return;

    setIsCalculatingBurn(true);
    const userW = latestMetric?.weight_kg || 100.45;
    let estimatedBurn = 80;

    try {
      const apiKey = getApiKey();
      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Estimate moderate calorie burn: Exercise: "${newCompulsoryName.trim()}" (${newCompulsoryDetails.trim()}), User Weight: ${userW} kg, Category: ${newCompulsoryCategory}.
      Return ONLY JSON: {"calories_burned": integer}`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({ model: 'gemini-3.5-flash', contents: prompt })
      );
      let text = response.text?.replace(/```json/g, '').replace(/```/g, '').trim() || '';
      const match = text.match(/\{[\s\S]*\}/);
      if (match) {
        estimatedBurn = JSON.parse(match[0]).calories_burned || 80;
      }
    } catch (err) {
      estimatedBurn = 85;
    }

    const payload = {
      user_id: userId,
      workout_name: newCompulsoryName.trim(),
      category: newCompulsoryCategory,
      target_details: newCompulsoryDetails.trim(),
      calories_burned: estimatedBurn,
    };

    const { data } = await supabase.from('compulsory_workout_items').insert(payload).select().single();
    if (data) setCompulsoryWorkouts([...compulsoryWorkouts, data]);

    setNewCompulsoryName('');
    setIsCalculatingBurn(false);
    setShowAddCompulsoryModal(false);
  };

  const handleDeleteCompulsoryWorkout = async (id: string) => {
    await supabase.from('compulsory_workout_items').delete().eq('id', id);
    fetchCompulsoryWorkouts(selectedDate);
  };

  const handleSaveBodyMetrics = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!heightCm || !weightKg || !dob) return;

    const hM = parseFloat(heightCm) / 100;
    const w = parseFloat(weightKg);
    const targetW = parseFloat(targetWeightCustom) || 82;

    const minW = parseFloat((18.5 * hM * hM).toFixed(1));
    const maxW = parseFloat((24.9 * hM * hM).toFixed(1));
    setNormalWeightMin(minW);
    setNormalWeightMax(maxW);

    const bmiVal = parseFloat((w / (hM * hM)).toFixed(1));
    const birthYear = new Date(dob).getFullYear() || 1998;
    const age = new Date().getFullYear() - birthYear;

    const estimatedBodyFat = parseFloat(Math.max(8, Math.min(45, (1.20 * bmiVal) + (0.23 * age) - 16.2)).toFixed(1));
    const paceMultiplier = transformationPace === 'light' ? 400 : transformationPace === 'aggressive' ? 750 : 550;
    const targetBurnVal = Math.round(paceMultiplier * (w / 75));

    const payload = {
      user_id: userId,
      log_date: metricLogDate,
      height_cm: parseFloat(heightCm),
      weight_kg: w,
      dob: dob,
      bmi: bmiVal,
      body_fat_pct: estimatedBodyFat,
      target_weight_kg: targetW,
      target_calorie_burn: targetBurnVal,
      transformation_pace: transformationPace,
    };

    const { error } = await supabase.from('body_metrics').upsert(payload, { onConflict: 'user_id,log_date' });

    if (!error) {
      setShowMetricForm(false);
      setTargetBurnCals(targetBurnVal);
      fetchLatestBodyMetrics();
      fetchMetricHistory();
    }
  };

  const openEditMetricModal = (record: BodyMetricRecord) => {
    setEditingMetric(record);
    setEditMetricDate(record.log_date);
    setEditHeight(String(record.height_cm));
    setEditWeight(String(record.weight_kg));
    setEditTargetWeight(String(record.target_weight_kg));
    setEditDob(record.dob);
    setEditPace((record.transformation_pace as any) || 'optimal');
  };

  const handleSaveEditedMetric = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMetric) return;

    const hM = parseFloat(editHeight) / 100;
    const w = parseFloat(editWeight);
    const targetW = parseFloat(editTargetWeight) || 82;

    const bmiVal = parseFloat((w / (hM * hM)).toFixed(1));
    const birthYear = new Date(editDob).getFullYear() || 1998;
    const age = new Date().getFullYear() - birthYear;
    const estimatedBodyFat = parseFloat(Math.max(8, Math.min(45, (1.20 * bmiVal) + (0.23 * age) - 16.2)).toFixed(1));
    const paceMultiplier = editPace === 'light' ? 400 : editPace === 'aggressive' ? 750 : 550;
    const targetBurnVal = Math.round(paceMultiplier * (w / 75));

    const payload = {
      height_cm: parseFloat(editHeight),
      weight_kg: w,
      dob: editDob,
      bmi: bmiVal,
      body_fat_pct: estimatedBodyFat,
      target_weight_kg: targetW,
      target_calorie_burn: targetBurnVal,
      transformation_pace: editPace,
    };

    if (editingMetric.id) {
      await supabase.from('body_metrics').update(payload).eq('id', editingMetric.id);
    }

    setEditingMetric(null);
    fetchLatestBodyMetrics();
    fetchMetricHistory();
  };

  const deleteMetricRecord = async (id: string) => {
    if (!window.confirm('Delete this baseline metric record?')) return;
    await supabase.from('body_metrics').delete().eq('id', id);
    fetchLatestBodyMetrics();
    fetchMetricHistory();
  };

  const handleAddSetRow = () => {
    const nextSetNumber = setRows.length + 1;
    const lastRow = setRows[setRows.length - 1] || { reps: 10, weight_kg: 40 };
    setSetRows([...setRows, { set_number: nextSetNumber, reps: lastRow.reps, weight_kg: lastRow.weight_kg }]);
  };

  const handleRemoveSetRow = (index: number) => {
    if (setRows.length <= 1) return;
    const updated = setRows.filter((_, idx) => idx !== index).map((row, idx) => ({ ...row, set_number: idx + 1 }));
    setSetRows(updated);
  };

  const handleUpdateSetRow = (index: number, field: 'reps' | 'weight_kg', value: number | string) => {
    const updated = [...setRows];
    updated[index][field] = value;
    setSetRows(updated);
  };

  const handleAddDailyWorkout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workoutSearchInput.trim()) return;

    const exerciseName = workoutSearchInput.trim();
    const resolvedCategory = workoutCategory || 'Strength';
    const userW = latestMetric?.weight_kg || 100.45;
    const duration = parseInt(durationMins, 10) || 20;

    const existsInLibrary = workoutLibrary.some((w) => w.name.toLowerCase() === exerciseName.toLowerCase());
    if (!existsInLibrary) {
      const newLibPayload = {
        user_id: userId,
        name: exerciseName,
        category: resolvedCategory,
      };
      const { data: newLibData } = await supabase.from('workout_library').insert(newLibPayload).select().single();
      if (newLibData) {
        setWorkoutLibrary((prev) => [...prev, newLibData]);
      }
    }

    let metMultiplier = 5.5;
    if (resolvedCategory === 'Cardio') metMultiplier = 8.5;
    else if (resolvedCategory === 'Sports') metMultiplier = 8.0;
    else if (resolvedCategory === 'HIIT') metMultiplier = 9.5;
    else if (resolvedCategory === 'Flexibility') metMultiplier = 3.0;

    const weightsList = setRows.map((s) => parseFloat(String(s.weight_kg)) || 0);
    const maxWeight = Math.max(...weightsList, 0);
    const weightIntensityFactor = maxWeight > 0 ? 1 + (maxWeight / 200) : 1;
    const calculatedCals = Math.round(metMultiplier * userW * (duration / 60) * weightIntensityFactor);

    const setsBreakdownStr = setRows
      .map((s) => `S${s.set_number}: ${s.reps || 0}r@${s.weight_kg || 0}kg`)
      .join(' | ');

    const payload = {
      user_id: userId,
      log_date: selectedDate,
      workout_name: exerciseName,
      category: resolvedCategory,
      sets: setRows.length,
      reps_per_set: setsBreakdownStr,
      weight_lifted_kg: maxWeight,
      duration_mins: duration,
      calories_burned: calculatedCals,
      is_completed: true,
    };

    const { error } = await supabase.from('daily_workout_logs').insert(payload);
    if (!error) {
      setWorkoutSearchInput('');
      setDurationMins('20');
      setSetRows([
        { set_number: 1, reps: '', weight_kg: '' },
        { set_number: 2, reps: '', weight_kg: '' },
        { set_number: 3, reps: '', weight_kg: '' },
      ]);
      fetchDailyWorkouts(selectedDate);
    }
  };

  const handleGenerateBodyReport = async () => {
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

      const prompt = `You are a clinical exercise physiologist and high-performance coach analyzing a trainee's physical progress.

USER PHYSIOLOGY & WORKOUT STATUS:
- Local Time: ${currentTimeLocal} (${getUserTimezone()})
- Selected Date: ${selectedDate} (Today: ${getLocalDateString()})
- Is Today Logged as Rest Day? ${isRestDay ? 'YES (Active Recovery)' : 'NO'}
- Trailing 7-Day Rest Days Count: ${trailingRestDaysCount} Rest Days logged this week.
- Body Metrics: Weight: ${latestMetric?.weight_kg || 100.45} kg | Height: ${latestMetric?.height_cm || 175} cm | Target Weight: ${latestMetric?.target_weight_kg || 82} kg
- Burn Goal: Target Burn: ${targetBurnCals} kcal | Burned Today: ${actualCaloriesBurned} kcal
- Workouts Logged Today: ${dailyWorkouts.map(w => `${w.workout_name} (${w.reps_per_set || ''} - ${w.calories_burned} kcal)`).join('; ') || (isRestDay ? 'Rest Day Protocol Active' : 'No workouts logged yet')}
- Compulsory Habits Done: ${completedCompulsoryIds.size}/${compulsoryWorkouts.length}

COACHING RULES:
1. REST DAY AWARENESS:
   - If user logged 2-3 rest days this week: Praise intentional recovery, but instruct them firmly on how to prevent detraining by hitting remaining workouts with high intensity.
   - If user has 4+ rest days this week: Call out the drop in training frequency and suggest an immediate 2-day or 3-day catch-up split.
   - If today is a Rest Day with light walking/stretching: Affirm active recovery and instruct them to focus on hydration and mobility.
2. TIMING & DIRECTIVES:
   - Provide concrete, encouraging, and clear directives to hit their target weight of ${latestMetric?.target_weight_kg || 82} kg.

Return ONLY a valid JSON object matching:
{
  "alignment_score": integer (0 to 100),
  "status_headline": "Short punchy status headline",
  "training_volume_diagnostic": "2 concise sentences evaluating physical volume, sets, or intentional rest day pacing.",
  "progression_recovery_status": "2 concise sentences addressing rest day balance (noting the ${trailingRestDaysCount} rest days this week) and training consistency.",
  "body_composition_burn_delta": "2 concise sentences correlating caloric burn with current weight (${latestMetric?.weight_kg || 100.45} kg) and path to target (${latestMetric?.target_weight_kg || 82} kg).",
  "actionable_directive": "1 immediate high-priority training or recovery directive."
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
        const report: BodyAuditReport = {
          generation_time_str: currentTimeLocal,
          generation_duration_sec: elapsedSec,
          alignment_score: Math.min(100, Math.max(0, parseInt(parsed.alignment_score, 10) || 85)),
          status_headline: parsed.status_headline || 'Physical Training Protocol Active',
          training_volume_diagnostic: parsed.training_volume_diagnostic || 'Active physical output is tracking steadily.',
          progression_recovery_status: parsed.progression_recovery_status || 'Maintain progressive overload while monitoring joint recovery.',
          body_composition_burn_delta: parsed.body_composition_burn_delta || 'Caloric expenditure supports targeted fat loss.',
          actionable_directive: parsed.actionable_directive || 'Complete your scheduled training protocol.',
        };

        setAiBodyReport(report);
        setReportCompletedSecs(elapsedSec);
        localStorage.setItem(`zeno_body_report_${userId}_${selectedDate}`, JSON.stringify(report));
      }
    } catch (err) {
      console.error('Body AI report error:', err);
    } finally {
      setIsGeneratingAudit(false);
    }
  };

  // ENHANCED PROMPT: RAW NOTE PARSING & STRICT MULTI-SESSION ENFORCEMENT
  const handleGenerateAiWorkoutPlan = async () => {
    setIsGeneratingPlan(true);
    const startTime = Date.now();

    try {
      const apiKey = getApiKey();
      if (!apiKey) {
        alert('API Key Missing: Please check your environment configuration.');
        setIsGeneratingPlan(false);
        return;
      }

      const selectedPreset = SPLIT_PROGRAM_PRESETS.find((p) => p.id === selectedSplitType) || SPLIT_PROGRAM_PRESETS[0];
      const isTwoSessions = dailyFrequency === '2 times';

      const ai = new GoogleGenAI({ apiKey });
      const prompt = `You are an elite clinical exercise physiologist and strength & conditioning director. Generate a customized workout schedule from ${planFromDate} to ${planToDate} in timezone "${getUserTimezone()}".

TRAINEE METRICS & SETTINGS:
- Current System Date: ${getLocalDateString()}
- Trainee Body Weight: ${latestMetric?.weight_kg || 100.45} kg | Target Weight: ${latestMetric?.target_weight_kg || 82} kg
- Experience Level: ${experienceLevel}
- Split Program Preset: "${selectedPreset.name}" (${selectedPreset.badge})
- Location: ${workoutLocation}
- Daily Session Frequency: ${dailyFrequency} (MANDATORY REQUIREMENT: See rule 1)

RAW USER CUSTOM DIRECTIVES & CONSTRAINTS:
"${customWorkoutAdjustment || 'Standard progressive overload'}"

CRITICAL INSTRUCTIONS:
1. SESSION COUNT RULES (MANDATORY):
   ${isTwoSessions
     ? `- Because Daily Frequency is "2 times", EVERY SINGLE DAY in the "days" array MUST contain an array of EXACTLY TWO (2) session objects in the "sessions" field:
       * Session 1 (Morning): Dedicated to Fasted Cardio / HIIT / Sports / Core & Mobility (20-30 mins).
       * Session 2 (Evening): Dedicated to Main Strength Lifting & Hypertrophy of that day's split (40-50 mins).`
     : `- Because Daily Frequency is "1 time", EVERY SINGLE DAY in the "days" array MUST contain EXACTLY ONE (1) session object in the "sessions" field: "Main Training Session".`}

2. PARSING USER'S RAW CUSTOM NOTES:
   - Read the user's custom notes: "${customWorkoutAdjustment}".
   - If the user specified constraints like "Wednesday only 20 min light session", "Friday heavy leg press", or "Sunday sports/badminton", you MUST tailor that specific day's session volume, duration, and exercise selection to obey their raw notes.

3. DATE CONSTRAINTS:
   - Generate an array covering all days from ${planFromDate} to ${planToDate}. Each day object must contain:
     * "day_name": e.g. "Day 1 (${planFromDate})"
     * "date_str": "YYYY-MM-DD"
     * "focus": "Muscle target / split focus"
     * "sessions": Array of session objects (must have ${isTwoSessions ? '2 sessions' : '1 session'})

Return ONLY a valid JSON object matching this schema:
{
  "coaching_advice": "2 concise sentences explaining why this split architecture aligns with their raw constraints and target goals.",
  "days": [
    {
      "day_name": "Day 1 (${planFromDate})",
      "date_str": "${planFromDate}",
      "focus": "Target Split Focus",
      "sessions": [
        {
          "session_type": "${isTwoSessions ? 'Morning Session: Cardio & Core' : 'Main Training Session'}",
          "duration_mins": ${isTwoSessions ? 25 : 50},
          "exercises": [
            { "id": "d1-s1-e1", "name": "Exercise Name", "details": "3 sets x 12 reps @ RPE 8 (Rest 60s)" }
          ]
        }${isTwoSessions ? `,
        {
          "session_type": "Evening Session: Heavy Strength Lifting",
          "duration_mins": 45,
          "exercises": [
            { "id": "d1-s2-e1", "name": "Primary Compound Lift", "details": "4 sets x 8 reps @ 60kg (Rest 90s)" }
          ]
        }` : ''}
      ]
    }
  ]
}`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({ model: 'gemini-3.5-flash', contents: prompt })
      );

      const elapsedSec = parseFloat(((Date.now() - startTime) / 1000).toFixed(1));
      let text = response.text?.replace(/```json/g, '').replace(/```/g, '').trim() || '';
      const jsonMatch = text.match(/\{[\s\S]*\}/);

      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        setAiWeeklyPlan(parsed.days || []);
        setAiCoachingAdvice(parsed.coaching_advice || '');
        setPlanCompletedSecs(elapsedSec);
        localStorage.setItem(`zeno_ai_plan_${userId}`, JSON.stringify(parsed.days || []));
        localStorage.setItem(`zeno_ai_coaching_${userId}`, parsed.coaching_advice || '');
        
        const todayStr = getLocalDateString();
        const matchIdx = (parsed.days || []).findIndex((d: any) => d.date_str === todayStr);
        setSelectedDayPlanIndex(matchIdx !== -1 ? matchIdx : 0);
      }
    } catch (err) {
      console.error('AI plan error:', err);
    } finally {
      setIsGeneratingPlan(false);
    }
  };

  const handleCompleteAiPlanExercise = async (dayPlan: GeneratedDayPlan, ex: GeneratedExercise) => {
    const userW = latestMetric?.weight_kg || 100.45;
    const estCals = Math.round(5.5 * userW * (15 / 60));

    const payload: DailyWorkoutItem = {
      log_date: selectedDate,
      workout_name: `⚡ ${ex.name} (${dayPlan.focus})`,
      category: 'Strength',
      sets: 3,
      reps_per_set: ex.details,
      weight_lifted_kg: 20,
      duration_mins: 15,
      calories_burned: estCals,
      is_completed: true,
    };

    setDailyWorkouts((prev) => [...prev, payload]);
    await supabase.from('daily_workout_logs').insert({ user_id: userId, ...payload });

    const updatedPlan = aiWeeklyPlan.map((d) => ({
      ...d,
      sessions: d.sessions.map((s) => ({
        ...s,
        exercises: s.exercises.map((e) => (e.id === ex.id ? { ...e, is_completed: true } : e)),
      })),
    }));
    setAiWeeklyPlan(updatedPlan);
    localStorage.setItem(`zeno_ai_plan_${userId}`, JSON.stringify(updatedPlan));
  };

  const handleRequestAlternateExercise = async (dayIndex: number, sessionIndex: number, exIndex: number, currentEx: GeneratedExercise) => {
    setModifyingExId(currentEx.id);

    try {
      const apiKey = getApiKey();
      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Provide 1 replacement for: "${currentEx.name}" (${currentEx.details}) in a ${workoutLocation} setup.
      Return ONLY JSON: { "name": "Alternate Name", "details": "Sets and reps" }`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({ model: 'gemini-3.5-flash', contents: prompt })
      );

      let text = response.text?.replace(/```json/g, '').replace(/```/g, '').trim() || '';
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const alt = JSON.parse(jsonMatch[0]);
        const updatedPlan = [...aiWeeklyPlan];
        updatedPlan[dayIndex].sessions[sessionIndex].exercises[exIndex] = {
          id: currentEx.id,
          name: alt.name || 'Alternate Exercise',
          details: alt.details || '3 sets x 12 reps',
          is_completed: false,
        };
        setAiWeeklyPlan(updatedPlan);
        localStorage.setItem(`zeno_ai_plan_${userId}`, JSON.stringify(updatedPlan));
      }
    } catch (err) {
      console.error('Alternate error:', err);
    } finally {
      setModifyingExId(null);
    }
  };

  const handleAddNewWorkoutToLibrary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLibName.trim()) return;

    setIsSavingLibrary(true);
    const payload = {
      user_id: userId,
      name: newLibName.trim(),
      category: newLibCategory,
    };

    const { data, error } = await supabase.from('workout_library').insert(payload).select().single();
    setIsSavingLibrary(false);

    if (!error && data) {
      setWorkoutLibrary((prev) => [...prev, data]);
      setNewLibName('');
      setShowNewLibraryModal(false);
    }
  };

  const openEditLibraryModal = (item: WorkoutLibraryItem) => {
    setEditingLibItem(item);
    setEditLibName(item.name);
    setEditLibCategory(item.category);
  };

  const handleSaveEditedLibraryItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLibItem) return;

    const payload = {
      name: editLibName.trim(),
      category: editLibCategory,
    };

    if (editingLibItem.id) {
      await supabase.from('workout_library').update(payload).eq('id', editingLibItem.id);
    }

    setWorkoutLibrary((prev) =>
      prev.map((item) => (item.id === editingLibItem.id ? { ...item, ...payload } : item))
    );
    setEditingLibItem(null);
  };

  const handleDeleteLibraryItem = async (id?: string) => {
    if (!id) return;
    if (!window.confirm('Delete this exercise from your library?')) return;

    await supabase.from('workout_library').delete().eq('id', id);
    setWorkoutLibrary((prev) => prev.filter((item) => item.id !== id));
  };

  const toggleWorkoutCompletion = async (workout: DailyWorkoutItem) => {
    if (!workout.id) return;
    await supabase.from('daily_workout_logs').update({ is_completed: !workout.is_completed }).eq('id', workout.id);
    fetchDailyWorkouts(selectedDate);
  };

  const deleteDailyWorkout = async (workoutToDelete: DailyWorkoutItem) => {
    const updated = dailyWorkouts.filter((w) => {
      if (workoutToDelete.id && w.id) return w.id !== workoutToDelete.id;
      return !(w.workout_name === workoutToDelete.workout_name && w.log_date === workoutToDelete.log_date);
    });

    setDailyWorkouts(updated);

    if (workoutToDelete.id) {
      await supabase.from('daily_workout_logs').delete().eq('id', workoutToDelete.id);
    } else {
      await supabase
        .from('daily_workout_logs')
        .delete()
        .eq('user_id', userId)
        .eq('log_date', selectedDate)
        .eq('workout_name', workoutToDelete.workout_name);
    }
  };

  const actualCaloriesBurned = dailyWorkouts
    .filter((w) => w.is_completed)
    .reduce((acc, w) => acc + (w.calories_burned || 0), 0);

  const burnPct = Math.min(Math.round((actualCaloriesBurned / (targetBurnCals || 1)) * 100), 100);

  const filteredWorkoutSuggestions = workoutLibrary.filter((w) =>
    w.name.toLowerCase().includes(workoutSearchInput.toLowerCase())
  );

  const filteredLibraryView = workoutLibrary.filter((w) => {
    const matchesSearch = w.name.toLowerCase().includes(librarySearchFilter.toLowerCase());
    const matchesCategory = libraryCategoryFilter === 'All' || w.category === libraryCategoryFilter;
    return matchesSearch && matchesCategory;
  });

  return (
    <div className="space-y-4 sm:space-y-6">
      
      {/* 1. DAILY FITNESS MOTIVATION BANNER */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xl shrink-0">🔥</span>
            <span className="text-xs sm:text-sm font-bold uppercase tracking-wider text-emerald-700 truncate">
              Daily Physical Mindset — {todaysQuote.category}
            </span>
          </div>
          <span className="text-xs font-semibold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200 whitespace-nowrap shrink-0 self-start sm:self-auto">
            📅 {selectedDate}
          </span>
        </div>
        <p className="text-xs sm:text-sm font-medium text-slate-800 leading-relaxed italic">
          "{todaysQuote.quote}"
        </p>
      </div>

      {/* 2. GLOBAL ACTIVE DATE & REST DAY ACTION BAR */}
      <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-slate-900">🏋️ Active Log Date:</span>
          <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
            {selectedDate}
          </span>

          <button
            type="button"
            onClick={toggleRestDayStatus}
            className={`px-3 py-1 text-xs font-semibold rounded-xl border transition-all cursor-pointer flex items-center gap-1.5 ${
              isRestDay
                ? 'bg-amber-500 text-white border-amber-600 shadow-2xs'
                : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-300'
            }`}
          >
            <span>🛌</span>
            <span>{isRestDay ? 'Rest Day Active ✓' : 'Mark as Rest Day'}</span>
          </button>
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

      {/* 3. BASELINE BODY METRICS & TARGETS */}
      <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">Baseline Body Metrics & Targets</h2>
            <p className="text-xs text-slate-500">
              Live physiology calculations based on weight, height, and target pace
            </p>
          </div>
          
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowHistoryExpansion(!showHistoryExpansion)}
              className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs rounded-xl border border-slate-300 cursor-pointer transition-all shadow-2xs"
            >
              {showHistoryExpansion ? 'Hide History ▲' : `View Log History (${metricHistory.length}) ▼`}
            </button>

            <button
              type="button"
              onClick={() => setShowMetricForm(!showMetricForm)}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl transition-all cursor-pointer shadow-xs"
            >
              {showMetricForm ? 'Close Form' : '+ Log Baseline Metrics'}
            </button>
          </div>
        </div>

        {/* LOG BASELINE ENTRY FORM */}
        {showMetricForm && (
          <form onSubmit={handleSaveBodyMetrics} className="p-4 sm:p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-700">Record Baseline Entry</span>
              <span className="text-[11px] text-slate-500">Auto-calculates daily target burn</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Log Date *
                </label>
                <input
                  type="date"
                  required
                  value={metricLogDate}
                  onChange={(e) => setMetricLogDate(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Height (cm) *
                </label>
                <input
                  type="number"
                  required
                  placeholder="e.g. 175"
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Current Weight (kg) *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  required
                  placeholder="e.g. 100.45"
                  value={weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Target Weight (kg) *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  required
                  placeholder="e.g. 82.0"
                  value={targetWeightCustom}
                  onChange={(e) => setTargetWeightCustom(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Date of Birth *
                </label>
                <input
                  type="date"
                  required
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Transformation Pace *
                </label>
                <select
                  value={transformationPace}
                  onChange={(e) => setTransformationPace(e.target.value as any)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all cursor-pointer"
                >
                  <option value="light">Light (Active Burn ~400 kcal)</option>
                  <option value="optimal">Optimal (Active Burn ~550 kcal)</option>
                  <option value="aggressive">Aggressive (Active Burn ~750 kcal)</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer"
              >
                Save & Calculate Baseline
              </button>
            </div>
          </form>
        )}

        {/* 3X2 METRIC TILES */}
        {latestMetric ? (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-3.5">
            <div className="p-3.5 sm:p-4 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col justify-between space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Current Weight</span>
              <span className="text-xl sm:text-2xl font-black text-slate-900">{latestMetric.weight_kg} kg</span>
            </div>

            <div className="p-3.5 sm:p-4 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col justify-between space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">BMI Status</span>
                <span className="text-[9px] font-bold text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded">Target: 18.5-24.9</span>
              </div>
              <span className="text-xl sm:text-2xl font-black text-slate-900">{latestMetric.bmi}</span>
            </div>

            <div className="p-3.5 sm:p-4 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col justify-between space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Body Fat %</span>
                <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">Ideal: 10-20%</span>
              </div>
              <span className="text-xl sm:text-2xl font-black text-slate-900">{latestMetric.body_fat_pct}%</span>
            </div>

            <div className="p-3.5 sm:p-4 bg-sky-50/70 border border-sky-200 rounded-2xl flex flex-col justify-between space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-sky-800">Healthy Weight Range</span>
              <span className="text-lg sm:text-xl font-black text-sky-950">
                {normalWeightMin} - {normalWeightMax} kg
              </span>
            </div>

            <div className="p-3.5 sm:p-4 bg-emerald-50/70 border border-emerald-200 rounded-2xl flex flex-col justify-between space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">Your Target Weight</span>
              <span className="text-xl sm:text-2xl font-black text-emerald-950">{latestMetric.target_weight_kg} kg</span>
            </div>

            <div className="p-3.5 sm:p-4 bg-amber-50/70 border border-amber-200 rounded-2xl flex flex-col justify-between space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800">Daily Burn Target</span>
              <span className="text-xl sm:text-2xl font-black text-amber-950">{targetBurnCals} kcal</span>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-400 text-center py-2">
            No body metrics logged yet. Click "+ Log Baseline Metrics" above.
          </p>
        )}

        {/* EXPANDABLE LOG HISTORY */}
        {showHistoryExpansion && (
          <div className="pt-3 border-t border-slate-200 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              📊 Baseline Weight & Metric Log History
            </h3>

            {metricHistory.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border border-slate-200 rounded-xl overflow-hidden">
                  <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px]">
                    <tr>
                      <th className="p-2.5">Log Date</th>
                      <th className="p-2.5">Weight</th>
                      <th className="p-2.5">BMI</th>
                      <th className="p-2.5">Body Fat %</th>
                      <th className="p-2.5">Target</th>
                      <th className="p-2.5">Burn Goal</th>
                      <th className="p-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {metricHistory.map((m) => (
                      <tr key={m.id || m.log_date} className="hover:bg-slate-50">
                        <td className="p-2.5 font-semibold text-slate-900">{m.log_date}</td>
                        <td className="p-2.5 text-slate-900 font-bold">{m.weight_kg} kg</td>
                        <td className="p-2.5 text-slate-700">{m.bmi}</td>
                        <td className="p-2.5 text-slate-700">{m.body_fat_pct}%</td>
                        <td className="p-2.5 text-emerald-800 font-semibold">{m.target_weight_kg} kg</td>
                        <td className="p-2.5 text-amber-800 font-semibold">{m.target_calorie_burn} kcal</td>
                        <td className="p-2.5 text-right space-x-2">
                          <button
                            type="button"
                            onClick={() => openEditMetricModal(m)}
                            className="text-emerald-600 hover:text-emerald-800 font-semibold cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => m.id && deleteMetricRecord(m.id)}
                            className="text-rose-500 hover:text-rose-700 font-semibold cursor-pointer"
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-slate-400 text-center py-2">No historical records available.</p>
            )}
          </div>
        )}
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
                <span className="font-medium">⚖️ Current Body Weight:</span>
                <span className="font-semibold text-slate-800">{latestMetric?.weight_kg || 100.45} kg</span>
                <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                  Target: {latestMetric?.target_weight_kg || 82} kg
                </span>
              </div>

              <button
                type="button"
                onClick={handleGenerateBodyReport}
                disabled={isGeneratingAudit}
                className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                {isGeneratingAudit ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Analyzing ({auditSeconds}s)...</span>
                  </>
                ) : (
                  <span>⚡ {aiBodyReport ? 'Refresh AI Report' : 'Generate AI Report'}</span>
                )}
              </button>
            </div>

            {aiBodyReport ? (
              <div className="p-4 bg-slate-50/80 border border-slate-200/90 rounded-2xl space-y-3.5 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 bg-emerald-100 text-emerald-900 font-bold rounded-xl flex items-center justify-center text-xs shadow-2xs">
                      {aiBodyReport.alignment_score}%
                    </span>
                    <div>
                      <span className="text-xs sm:text-sm font-bold text-slate-900 block">{aiBodyReport.status_headline}</span>
                      <span className="text-[10px] font-medium text-emerald-800">
                        🕒 Generated at {aiBodyReport.generation_time_str} • Generated in {aiBodyReport.generation_duration_sec}s
                      </span>
                    </div>
                  </div>

                  <span className="text-[10px] font-semibold bg-emerald-100/70 text-emerald-900 border border-emerald-200 px-2.5 py-1 rounded-lg self-start sm:self-auto uppercase tracking-wide">
                    Physical Synthesis
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <div className="p-3.5 bg-white border border-slate-200 border-l-4 border-l-emerald-500 rounded-xl space-y-1 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 block">
                      1. Training Volume & Output
                    </span>
                    <p className="text-xs text-slate-700 leading-relaxed font-normal">
                      {aiBodyReport.training_volume_diagnostic}
                    </p>
                  </div>

                  <div className="p-3.5 bg-white border border-slate-200 border-l-4 border-l-indigo-500 rounded-xl space-y-1 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-800 block">
                      2. Discipline & Rest Days ({trailingRestDaysCount} Days)
                    </span>
                    <p className="text-xs text-slate-700 leading-relaxed font-normal">
                      {aiBodyReport.progression_recovery_status}
                    </p>
                  </div>

                  <div className="p-3.5 bg-white border border-slate-200 border-l-4 border-l-teal-500 rounded-xl space-y-1 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-teal-800 block">
                      3. Body Composition & Burn Delta
                    </span>
                    <p className="text-xs text-slate-700 leading-relaxed font-normal">
                      {aiBodyReport.body_composition_burn_delta}
                    </p>
                  </div>

                  <div className="p-3.5 bg-white border border-slate-200 border-l-4 border-l-amber-500 rounded-xl space-y-1 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 block">
                      4. Actionable Directive
                    </span>
                    <p className="text-xs text-slate-700 leading-relaxed font-normal">
                      {aiBodyReport.actionable_directive}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-center space-y-1">
                <p className="text-xs font-semibold text-slate-800">No report generated yet for today.</p>
                <p className="text-[11px] text-slate-500">Tap "Generate AI Report" above to review volume diagnostics, rest day balance, and training directives.</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* SECTION 2: DAILY COMPULSORY WORKOUT PROTOCOL */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div
          onClick={() => setIsChecklistExpanded(!isChecklistExpanded)}
          className="p-3.5 sm:p-4 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-all select-none"
        >
          <div className="flex items-center gap-2 min-w-0">
            <svg
              className={`w-4 h-4 text-slate-500 shrink-0 transition-transform duration-200 ${isChecklistExpanded ? 'rotate-0 text-emerald-700' : '-rotate-90'}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
            </svg>
            <span className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-1.5 truncate">
              <span>📌</span>
              <span>Daily Compulsory Workout Protocol</span>
            </span>
            <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200 shrink-0">
              {completedCompulsoryIds.size}/{compulsoryWorkouts.length} Done
            </span>
          </div>
        </div>

        {isChecklistExpanded && (
          <div className="p-3.5 sm:p-5 pt-0 space-y-3 border-t border-slate-100">
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowAddCompulsoryModal(true)}
                className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer transition-all shrink-0"
              >
                + Add Daily Protocol
              </button>
            </div>

            {compulsoryWorkouts.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 pt-1">
                {compulsoryWorkouts.map((item) => {
                  const isDone = completedCompulsoryIds.has(item.id);

                  return (
                    <div
                      key={item.id}
                      onClick={() => toggleCompulsoryWorkout(item)}
                      className={`p-3 rounded-xl border transition-all flex items-center justify-between cursor-pointer ${
                        isDone
                          ? 'bg-emerald-50/60 border-emerald-300 text-emerald-950'
                          : 'bg-slate-50 border-slate-200 text-slate-800 hover:border-emerald-400'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={isDone}
                          onChange={() => {}}
                          className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500 cursor-pointer shrink-0"
                        />
                        <div className="min-w-0">
                          <span className={`text-xs font-semibold block truncate ${isDone ? 'line-through text-slate-500' : 'text-slate-900'}`}>
                            {item.workout_name}
                          </span>
                          <span className="text-[10px] font-medium text-emerald-800 block truncate">
                            {item.target_details} • 🔥 {item.calories_burned} kcal
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCompulsoryWorkout(item.id);
                        }}
                        className="text-slate-300 hover:text-rose-600 text-xs font-bold p-1 cursor-pointer shrink-0"
                      >
                        ✕
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-400 py-3 text-center">
                No compulsory workout protocols added. Click "+ Add Daily Protocol" above.
              </p>
            )}
          </div>
        )}
      </div>

      {/* SECTION 3: LIVE WORKOUT & REP LOGGER */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div
          onClick={() => setIsTrackerExpanded(!isTrackerExpanded)}
          className="p-3.5 sm:p-4 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-all select-none"
        >
          <div className="flex items-center gap-2">
            <svg
              className={`w-4 h-4 text-slate-500 transition-transform duration-200 ${isTrackerExpanded ? 'rotate-0 text-emerald-700' : '-rotate-90'}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
            </svg>
            <span className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-1.5">
              <span>🏋️</span>
              <span>Live Workout & Rep Logger</span>
            </span>
          </div>

          <span className="text-xs font-semibold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
            {actualCaloriesBurned} / {targetBurnCals} kcal
          </span>
        </div>

        {isTrackerExpanded && (
          <div className="p-3.5 sm:p-5 pt-0 space-y-4 border-t border-slate-100">
            <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden mt-3">
              <div
                className="bg-emerald-600 h-full transition-all duration-500 rounded-full"
                style={{ width: `${burnPct}%` }}
              />
            </div>

            {showLibraryDrawer && (
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    📚 Exercise Library ({filteredLibraryView.length})
                  </span>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Filter exercises..."
                      value={librarySearchFilter}
                      onChange={(e) => setLibrarySearchFilter(e.target.value)}
                      className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded-lg bg-white outline-none focus:border-emerald-600"
                    />

                    <select
                      value={libraryCategoryFilter}
                      onChange={(e) => setLibraryCategoryFilter(e.target.value)}
                      className="px-2 py-1 text-xs font-medium border border-slate-300 rounded-lg bg-white outline-none"
                    >
                      <option value="All">All Categories</option>
                      {WORKOUT_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
                  {filteredLibraryView.map((item) => (
                    <div
                      key={item.id || item.name}
                      className="p-2.5 bg-white border border-slate-200 rounded-xl flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="text-xs font-semibold text-slate-900 block truncate">{item.name}</span>
                        <span className="text-[9px] font-bold text-slate-400 uppercase">{item.category}</span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setWorkoutSearchInput(item.name);
                            setWorkoutCategory(item.category);
                            setShowLibraryDrawer(false);
                          }}
                          className="px-2 py-0.5 text-[10px] font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded cursor-pointer"
                        >
                          Pick
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditLibraryModal(item)}
                          className="px-1.5 py-0.5 text-[10px] text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteLibraryItem(item.id)}
                          className="px-1.5 py-0.5 text-[10px] text-rose-500 hover:text-rose-700 cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleAddDailyWorkout} className="p-3.5 sm:p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="relative">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Exercise / Movement Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Bench Press, Squat..."
                    value={workoutSearchInput}
                    onChange={(e) => {
                      setWorkoutSearchInput(e.target.value);
                      setShowSuggestions(true);
                    }}
                    onFocus={() => setShowSuggestions(true)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                  />

                  {showSuggestions && workoutSearchInput.length >= 2 && (
                    <div className="absolute top-full left-0 right-0 z-20 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-40 overflow-y-auto">
                      {filteredWorkoutSuggestions.length > 0 ? (
                        filteredWorkoutSuggestions.map((item) => (
                          <div
                            key={item.id || item.name}
                            onClick={() => {
                              setWorkoutSearchInput(item.name);
                              setWorkoutCategory(item.category);
                              setShowSuggestions(false);
                            }}
                            className="p-2 hover:bg-emerald-50 text-xs font-semibold text-slate-800 cursor-pointer flex items-center justify-between"
                          >
                            <span>{item.name}</span>
                            <span className="text-[9px] text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">
                              {item.category}
                            </span>
                          </div>
                        ))
                      ) : (
                        <div className="p-2 text-xs text-slate-500 font-medium">
                          Auto-adds to library: <strong>"{workoutSearchInput}"</strong>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Category *
                  </label>
                  <select
                    value={workoutCategory}
                    required
                    onChange={(e) => setWorkoutCategory(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all cursor-pointer"
                  >
                    {WORKOUT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Duration (Mins) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={durationMins}
                    onChange={(e) => setDurationMins(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                  />
                </div>
              </div>

              {/* DYNAMIC SETS TABLE */}
              <div className="space-y-2 pt-2 border-t border-slate-200">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Set Breakdown ({setRows.length} Sets)
                  </span>
                  <button
                    type="button"
                    onClick={handleAddSetRow}
                    className="text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-lg cursor-pointer transition-all"
                  >
                    + Add Set
                  </button>
                </div>

                <div className="space-y-2">
                  {setRows.map((set, idx) => (
                    <div key={idx} className="flex items-center gap-2 p-2.5 bg-white rounded-xl border border-slate-200">
                      <span className="text-xs font-bold text-slate-700 w-12 shrink-0">Set {set.set_number}</span>

                      <div className="flex-1 grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[9px] font-medium text-slate-400 uppercase">Reps</label>
                          <input
                            type="number"
                            step="any"
                            min="1"
                            placeholder="10"
                            value={set.reps}
                            onChange={(e) => handleUpdateSetRow(idx, 'reps', e.target.value)}
                            className="w-full bg-transparent border-b border-slate-300 focus:border-emerald-600 py-0.5 text-xs font-semibold text-slate-900 outline-none"
                          />
                        </div>

                        <div>
                          <label className="block text-[9px] font-medium text-slate-400 uppercase">Weight (kg)</label>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            placeholder="40"
                            value={set.weight_kg}
                            onChange={(e) => handleUpdateSetRow(idx, 'weight_kg', e.target.value)}
                            className="w-full bg-transparent border-b border-slate-300 focus:border-emerald-600 py-0.5 text-xs font-semibold text-slate-900 outline-none"
                          />
                        </div>
                      </div>

                      {setRows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveSetRow(idx)}
                          className="text-rose-500 hover:text-rose-700 text-xs font-bold p-1 cursor-pointer shrink-0"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowLibraryDrawer(!showLibraryDrawer)}
                  className="w-full py-2.5 px-3 bg-white hover:bg-slate-100 text-slate-800 font-semibold text-xs rounded-xl border border-slate-300 cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs transition-all"
                >
                  <span>📖</span>
                  <span>Browse Workout Library</span>
                </button>

                <button
                  type="submit"
                  className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer flex items-center justify-center gap-1.5 transition-all"
                >
                  <span>+</span>
                  <span>Log Workout & Calculate Burn</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      {/* SECTION 4: AI WORKOUT SCHEDULE GENERATOR */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div
          onClick={() => setIsAiPlannerExpanded(!isAiPlannerExpanded)}
          className="p-3.5 sm:p-4 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-all select-none"
        >
          <div className="flex items-center gap-2">
            <svg
              className={`w-4 h-4 text-slate-500 transition-transform duration-200 ${isAiPlannerExpanded ? 'rotate-0 text-emerald-700' : '-rotate-90'}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
            </svg>
            <span className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-1.5">
              <span>🤖</span>
              <span>AI Workout Schedule Generator</span>
            </span>
          </div>

          {planCompletedSecs !== null && (
            <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
              ⚡ Generated in {planCompletedSecs}s
            </span>
          )}
        </div>

        {isAiPlannerExpanded && (
          <div className="p-3.5 sm:p-5 pt-0 space-y-4 border-t border-slate-100">
            <div className="p-3.5 sm:p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3.5 mt-3">
              
              {/* SPLIT PRESET CARDS */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    Select Split Protocol (Full Week or Short Catch-Up) *
                  </label>
                  <span className="text-[10px] font-medium text-slate-500">
                    {trailingRestDaysCount > 3 ? `⚠️ ${trailingRestDaysCount} rest days detected: Try a Catch-Up split!` : ''}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                  {SPLIT_PROGRAM_PRESETS.map((preset) => (
                    <div
                      key={preset.id}
                      onClick={() => setSelectedSplitType(preset.id)}
                      className={`p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between space-y-1.5 ${
                        selectedSplitType === preset.id
                          ? 'bg-emerald-50 border-emerald-500 shadow-2xs'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold text-slate-900 truncate">{preset.name}</span>
                        <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0">
                          {preset.badge}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-500 font-normal leading-relaxed">
                        {preset.description}
                      </p>
                      <span className="text-[9px] font-semibold text-emerald-800">
                        🗓️ Recommended Window: {preset.recommended_days}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* DATE RANGE AND PREFERENCES */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3 pt-1 border-t border-slate-200">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Start Date (From) *
                  </label>
                  <input
                    type="date"
                    required
                    value={planFromDate}
                    onChange={(e) => setPlanFromDate(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    End Date (To) *
                  </label>
                  <input
                    type="date"
                    required
                    value={planToDate}
                    onChange={(e) => setPlanToDate(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Location *
                  </label>
                  <select
                    value={workoutLocation}
                    onChange={(e) => setWorkoutLocation(e.target.value as any)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all cursor-pointer"
                  >
                    <option value="Gym">Gym (Barbells, Machines)</option>
                    <option value="Home">Home (Bands, Bodyweight)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Daily Frequency *
                  </label>
                  <select
                    value={dailyFrequency}
                    onChange={(e) => setDailyFrequency(e.target.value as any)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all cursor-pointer"
                  >
                    <option value="1 time">1 Session / Day</option>
                    <option value="2 times">2 Sessions / Day (Cardio + Lifting)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Experience *
                  </label>
                  <select
                    value={experienceLevel}
                    onChange={(e) => setExperienceLevel(e.target.value as any)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all cursor-pointer"
                  >
                    <option value="trained">Consistent Lifter</option>
                    <option value="beginner">Beginner Phase</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Custom Adjustments (e.g. "Focus on chest & core", "Include sports conditioning")
                </label>
                <input
                  type="text"
                  value={customWorkoutAdjustment}
                  onChange={(e) => setCustomWorkoutAdjustment(e.target.value)}
                  placeholder="e.g. Include direct core circuits"
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                />
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={handleGenerateAiWorkoutPlan}
                  disabled={isGeneratingPlan}
                  className="w-full sm:w-auto px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isGeneratingPlan ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Synthesizing ({generationSeconds}s)...</span>
                    </>
                  ) : (
                    '⚡ Generate Split Schedule'
                  )}
                </button>
              </div>
            </div>

            {aiCoachingAdvice && (
              <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 block">
                  💡 Gemini AI Protocol Recommendation
                </span>
                <p className="text-xs font-medium text-slate-800 leading-relaxed italic">
                  "{aiCoachingAdvice}"
                </p>
              </div>
            )}

            {aiWeeklyPlan.length > 0 ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                  {aiWeeklyPlan.map((dayPlan, idx) => (
                    <button
                      key={dayPlan.day_name || idx}
                      type="button"
                      onClick={() => setSelectedDayPlanIndex(idx)}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all border cursor-pointer shrink-0 ${
                        selectedDayPlanIndex === idx
                          ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      {dayPlan.day_name || `Day ${idx + 1}`}
                    </button>
                  ))}
                </div>

                {aiWeeklyPlan[selectedDayPlanIndex] && (
                  <div className="p-3.5 sm:p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                      <span className="text-sm font-bold text-slate-900">
                        {aiWeeklyPlan[selectedDayPlanIndex].day_name}
                      </span>
                      <span className="text-xs font-semibold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-lg">
                        Focus: {aiWeeklyPlan[selectedDayPlanIndex].focus}
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {aiWeeklyPlan[selectedDayPlanIndex].sessions.map((session, sIdx) => (
                        <div key={sIdx} className="bg-white p-3 rounded-xl border border-slate-200 space-y-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                            📌 {session.session_type}
                          </span>

                          <div className="space-y-2">
                            {session.exercises.map((ex, exIdx) => (
                              <div
                                key={ex.id || exIdx}
                                className={`p-2.5 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                                  ex.is_completed ? 'bg-emerald-50/50 border-emerald-200 opacity-70' : 'bg-slate-50 border-slate-200'
                                }`}
                              >
                                <div className="min-w-0">
                                  <span className="text-xs font-bold text-slate-900 block truncate">{ex.name}</span>
                                  <span className="text-[11px] text-slate-500 block">
                                    • {ex.details}
                                  </span>
                                </div>

                                <div className="flex items-center gap-1.5 self-start sm:self-auto shrink-0">
                                  {!ex.is_completed ? (
                                    <button
                                      type="button"
                                      onClick={() => handleCompleteAiPlanExercise(aiWeeklyPlan[selectedDayPlanIndex], ex)}
                                      className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px] rounded-lg shadow-2xs cursor-pointer transition-all"
                                    >
                                      ✓ Complete
                                    </button>
                                  ) : (
                                    <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-md">
                                      Logged ✓
                                    </span>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => handleRequestAlternateExercise(selectedDayPlanIndex, sIdx, exIdx, ex)}
                                    disabled={modifyingExId === ex.id}
                                    className="text-[10px] font-semibold text-slate-600 hover:bg-slate-200 border border-slate-200 px-2 py-1 rounded-lg transition-all cursor-pointer"
                                  >
                                    {modifyingExId === ex.id ? 'Swapping...' : '🔄 Swap'}
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-400 py-4 text-center">
                Select your preferred split above and tap "Generate Split Schedule".
              </p>
            )}
          </div>
        )}
      </div>

      {/* SECTION 5: LOGGED WORKOUTS */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div
          onClick={() => setIsLoggedWorkoutsExpanded(!isLoggedWorkoutsExpanded)}
          className="p-3.5 sm:p-4 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-all select-none"
        >
          <div className="flex items-center gap-2">
            <svg
              className={`w-4 h-4 text-slate-500 transition-transform duration-200 ${isLoggedWorkoutsExpanded ? 'rotate-0 text-emerald-700' : '-rotate-90'}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
            </svg>
            <span className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-1.5">
              <span>📋</span>
              <span>Logged Workouts</span>
            </span>
            <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200">
              {dailyWorkouts.length} Sessions
            </span>
          </div>

          <span className="text-xs font-semibold text-emerald-900 bg-emerald-100/90 px-2.5 py-1 rounded-lg">
            {actualCaloriesBurned} kcal
          </span>
        </div>

        {isLoggedWorkoutsExpanded && (
          <div className="p-3.5 sm:p-5 pt-0 space-y-2.5 border-t border-slate-100">
            {dailyWorkouts.length > 0 ? (
              dailyWorkouts.map((workout) => (
                <div
                  key={workout.id || workout.workout_name}
                  className={`p-3 rounded-xl border transition-all flex items-center justify-between gap-2.5 mt-2.5 ${
                    workout.is_completed ? 'bg-emerald-50/30 border-emerald-200' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="min-w-0">
                    <span className={`text-xs sm:text-sm font-semibold block truncate ${workout.is_completed ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                      {workout.workout_name}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span className="text-[9px] font-bold text-slate-600 bg-slate-200/60 px-1.5 py-0.5 rounded">
                        {workout.category}
                      </span>
                      <span className="text-[9px] font-medium text-slate-700 bg-slate-200/60 px-1.5 py-0.5 rounded">
                        {workout.reps_per_set} | {workout.duration_mins}m
                      </span>
                      <span className="text-[9px] font-semibold text-emerald-800 bg-emerald-100/80 px-1.5 py-0.5 rounded">
                        🔥 {workout.calories_burned} kcal
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleWorkoutCompletion(workout)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer ${
                        workout.is_completed
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-white border-slate-300 text-slate-700 hover:border-emerald-500'
                      }`}
                    >
                      {workout.is_completed ? 'Done ✓' : 'Mark Done'}
                    </button>

                    <button
                      type="button"
                      onClick={() => deleteDailyWorkout(workout)}
                      className="text-xs font-semibold text-rose-500 hover:text-rose-700 p-1 cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <p className="text-xs text-slate-400 py-3 text-center">
                {isRestDay ? '🛌 Day logged as a Rest & Recovery Day.' : 'No workouts logged for this date.'}
              </p>
            )}
          </div>
        )}
      </div>

      {/* SECTION 6: UNDERSTAND THE TRAINING PROTOCOL */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div
          onClick={() => setShowWhyHowSection(!showWhyHowSection)}
          className="flex items-center justify-between gap-3 cursor-pointer select-none"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="text-lg shrink-0">💡</span>
            <h3 className="text-xs sm:text-sm font-semibold text-slate-800 leading-snug">
              Understand the Training Protocol: Why It Matters & How to Win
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
                1. Step 1: Execute Daily Protocol
              </span>
              <p className="text-xs text-slate-600 font-normal leading-relaxed">
                Check off your <strong>Daily Compulsory Protocol</strong> or log an intentional <strong>Rest Day</strong> to balance metabolic output with central nervous system recovery.
              </p>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-800 block">
                2. Step 2: Progressive Overload & Logging
              </span>
              <p className="text-xs text-slate-600 font-normal leading-relaxed">
                Use the <strong>Live Workout & Rep Logger</strong> across Strength, Cardio, or Sports. Increase weight or repetition volume steadily to avoid adaptation plateaus.
              </p>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-800 block">
                3. The 'Why': Physical Sovereignty
              </span>
              <p className="text-xs text-slate-600 font-normal leading-relaxed">
                Targeting a consistent calorie burn and matching it with optimal nutrition guarantees that your weight loss from {latestMetric?.weight_kg || 100.45} kg to {latestMetric?.target_weight_kg || 82} kg preserves lean active muscle.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* MODAL 1: EDIT BASELINE METRIC RECORD */}
      {editingMetric && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-slate-900 border-b border-slate-100 pb-2">
              Edit Baseline Metric Entry
            </h3>

            <form onSubmit={handleSaveEditedMetric} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Log Date
                  </label>
                  <input
                    type="date"
                    required
                    value={editMetricDate}
                    onChange={(e) => setEditMetricDate(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1 text-xs font-semibold text-slate-900 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Height (cm)
                  </label>
                  <input
                    type="number"
                    required
                    value={editHeight}
                    onChange={(e) => setEditHeight(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1 text-xs font-semibold text-slate-900 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Weight (kg)
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={editWeight}
                    onChange={(e) => setEditWeight(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1 text-xs font-semibold text-slate-900 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Target Weight (kg)
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={editTargetWeight}
                    onChange={(e) => setEditTargetWeight(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1 text-xs font-semibold text-slate-900 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Date of Birth
                  </label>
                  <input
                    type="date"
                    required
                    value={editDob}
                    onChange={(e) => setEditDob(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1 text-xs font-semibold text-slate-900 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Pace
                  </label>
                  <select
                    value={editPace}
                    onChange={(e) => setEditPace(e.target.value as any)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1 text-xs font-semibold text-slate-900 outline-none cursor-pointer"
                  >
                    <option value="light">Light</option>
                    <option value="optimal">Optimal</option>
                    <option value="aggressive">Aggressive</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingMetric(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: ADD COMPULSORY WORKOUT PROTOCOL */}
      {showAddCompulsoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xl space-y-4">
            <div className="border-b border-slate-100 pb-2">
              <h3 className="text-base font-bold text-slate-900">
                Add Daily Compulsory Protocol
              </h3>
              <p className="text-xs text-slate-500">
                AI estimates moderate calorie burn for daily sets.
              </p>
            </div>

            <form onSubmit={handleAddCompulsoryWorkoutItem} className="space-y-3.5">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Exercise Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 50 Pushups / 10,000 Steps"
                  value={newCompulsoryName}
                  onChange={(e) => setNewCompulsoryName(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Category *
                  </label>
                  <select
                    value={newCompulsoryCategory}
                    onChange={(e) => setNewCompulsoryCategory(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none cursor-pointer"
                  >
                    {WORKOUT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Target Volume *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 50 Reps / 30 Mins"
                    value={newCompulsoryDetails}
                    onChange={(e) => setNewCompulsoryDetails(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddCompulsoryModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCalculatingBurn}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {isCalculatingBurn ? 'Estimating...' : 'Save Protocol'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: ADD WORKOUT LIBRARY ITEM */}
      {showNewLibraryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-slate-900 border-b border-slate-100 pb-2">
              Add Exercise to Library
            </h3>
            <form onSubmit={handleAddNewWorkoutToLibrary} className="space-y-3.5">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Exercise Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Hammer Curls / Romanian Deadlift"
                  value={newLibName}
                  onChange={(e) => setNewLibName(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Category *
                </label>
                <select
                  value={newLibCategory}
                  onChange={(e) => setNewLibCategory(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none cursor-pointer"
                >
                  {WORKOUT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowNewLibraryModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingLibrary}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {isSavingLibrary ? 'Saving...' : 'Save to Library'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: EDIT WORKOUT LIBRARY ITEM */}
      {editingLibItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-slate-900 border-b border-slate-100 pb-2">
              Edit Library Exercise
            </h3>

            <form onSubmit={handleSaveEditedLibraryItem} className="space-y-3.5">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Exercise Name *
                </label>
                <input
                  type="text"
                  required
                  value={editLibName}
                  onChange={(e) => setEditLibName(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Category *
                </label>
                <select
                  value={editLibCategory}
                  onChange={(e) => setEditLibCategory(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none cursor-pointer"
                >
                  {WORKOUT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingLibItem(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}

export default BodyChallengeTab;