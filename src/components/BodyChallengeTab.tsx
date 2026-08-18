import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { GoogleGenAI } from '@google/genai';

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
  exercises: GeneratedExercise[];
}

interface GeneratedDayPlan {
  day_name: string;
  focus: string;
  sessions: GeneratedSession[];
}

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
    badge: 'Classic Hypertrophy'
  },
  {
    id: 'ppl',
    name: 'Push / Pull / Legs (PPL 6-Day Protocol)',
    description: 'Evidence-based gold standard for fat loss & muscle retention. Stimulates every major muscle group 2x/week with optimal 72h recovery.',
    badge: 'Optimal Fat Loss'
  },
  {
    id: 'upper_lower',
    name: 'Upper Body / Lower Body (4-Day Frequency)',
    description: 'High-intensity compound lift structure with 3 dedicated recovery/cardio days. Ideal for demanding weekly schedules.',
    badge: 'Strength & Recovery'
  },
  {
    id: 'full_body',
    name: 'Full Body Compound Circuit (3–4 Day Frequency)',
    description: 'Maximizes caloric burn per hour via high-density multi-joint compound movements and metabolic conditioning.',
    badge: 'High Calorie Burn'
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

export function BodyChallengeTab({ userId }: { userId: string }) {
  const [selectedDate, setSelectedDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );

  // 1. Body Metrics & Healthy Ranges State
  const [latestMetric, setLatestMetric] = useState<BodyMetricRecord | null>(null);
  const [metricHistory, setMetricHistory] = useState<BodyMetricRecord[]>([]);
  const [showHistoryExpansion, setShowHistoryExpansion] = useState<boolean>(false);
  const [metricLogDate, setMetricLogDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [heightCm, setHeightCm] = useState<string>('175');
  const [weightKg, setWeightKg] = useState<string>('100.45');
  const [targetWeightCustom, setTargetWeightCustom] = useState<string>('85');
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

  // Healthy Ranges
  const [normalWeightMin, setNormalWeightMin] = useState<number>(62);
  const [normalWeightMax, setNormalWeightMax] = useState<number>(83.4);

  // 2. Multi-Set Weight Lifted State
  const [setRows, setSetRows] = useState<SetRow[]>([
    { set_number: 1, reps: '', weight_kg: '' },
    { set_number: 2, reps: '', weight_kg: '' },
    { set_number: 3, reps: '', weight_kg: '' },
  ]);

  // 3. Sub-Tabs: Live Session Tracker vs AI Schedule Generator
  const [activeSubTab, setActiveSubTab] = useState<'tracker' | 'ai_plan'>('tracker');
  const [planFromDate, setPlanFromDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [planToDate, setPlanToDate] = useState<string>(
    new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
  );
  const [selectedSplitType, setSelectedSplitType] = useState<string>('arnold');
  const [workoutLocation, setWorkoutLocation] = useState<'Gym' | 'Home'>('Gym');
  const [dailyFrequency, setDailyFrequency] = useState<'1 time' | '2 times'>('1 time');
  const [experienceLevel, setExperienceLevel] = useState<'trained' | 'beginner'>('trained');
  const [customWorkoutAdjustment, setCustomWorkoutAdjustment] = useState<string>('Include 2 direct Core/Abs circuits');

  // AI Generation Loading Timer State
  const [isGeneratingPlan, setIsGeneratingPlan] = useState<boolean>(false);
  const [generationSeconds, setGenerationSeconds] = useState<number>(0);
  const [aiWeeklyPlan, setAiWeeklyPlan] = useState<GeneratedDayPlan[]>([]);
  const [aiCoachingAdvice, setAiCoachingAdvice] = useState<string | null>(null);
  const [modifyingExId, setModifyingExId] = useState<string | null>(null);

  // 4. Daily Compulsory Workout Protocol State
  const [compulsoryWorkouts, setCompulsoryWorkouts] = useState<CompulsoryWorkoutItem[]>([]);
  const [completedCompulsoryIds, setCompletedCompulsoryIds] = useState<Set<string>>(new Set());
  const [showAddCompulsoryModal, setShowAddCompulsoryModal] = useState<boolean>(false);
  const [newCompulsoryName, setNewCompulsoryName] = useState<string>('');
  const [newCompulsoryCategory, setNewCompulsoryCategory] = useState<string>('Strength');
  const [newCompulsoryDetails, setNewCompulsoryDetails] = useState<string>('50 Reps');
  const [isCalculatingBurn, setIsCalculatingBurn] = useState<boolean>(false);

  // 5. Workout Library Management State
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

  // 6. Live Session Tracker Inputs
  const [workoutSearchInput, setWorkoutSearchInput] = useState<string>('');
  const [showSuggestions, setShowSuggestions] = useState<boolean>(false);
  const [workoutCategory, setWorkoutCategory] = useState<string>('');
  const [durationMins, setDurationMins] = useState<string>('');
  const [dailyWorkouts, setDailyWorkouts] = useState<DailyWorkoutItem[]>([]);
  const [targetBurnCals, setTargetBurnCals] = useState<number>(1005);

  // 7. Educational "Why & How" Expansion State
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
    fetchWorkoutLibrary();
    fetchLatestBodyMetrics();
    fetchMetricHistory();
    loadCachedWeeklyPlan();
  }, [userId]);

  useEffect(() => {
    fetchDailyWorkouts(selectedDate);
    fetchCompulsoryWorkouts(selectedDate);
    fetchDailyCalorieTarget(selectedDate);
  }, [selectedDate, userId]);

  const loadCachedWeeklyPlan = () => {
    const cached = localStorage.getItem(`zeno_ai_plan_${userId}`);
    const cachedAdvice = localStorage.getItem(`zeno_ai_coaching_${userId}`);
    if (cached) {
      try {
        setAiWeeklyPlan(JSON.parse(cached));
      } catch (e) {}
    }
    if (cachedAdvice) setAiCoachingAdvice(cachedAdvice);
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
      setTargetWeightCustom(String(data.target_weight_kg || 85));
      setDob(data.dob);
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
    const userW = latestMetric?.weight_kg || 80;
    let estimatedBurn = 80;

    try {
      const apiKey = getApiKey();
      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Estimate realistic moderate calorie burn for intermittent daily sets:
      - Exercise: "${newCompulsoryName.trim()}" (${newCompulsoryDetails.trim()})
      - User Weight: ${userW} kg, Category: ${newCompulsoryCategory}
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
    const targetW = parseFloat(targetWeightCustom) || parseFloat((22 * hM * hM).toFixed(1));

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
    const targetW = parseFloat(editTargetWeight) || 80;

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

  // LIVE SESSION TRACKER: AUTOMATIC LIBRARY INSERTION & LOCAL MATH
  const handleAddDailyWorkout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workoutSearchInput.trim()) return;

    const exerciseName = workoutSearchInput.trim();
    const resolvedCategory = workoutCategory || 'Strength';
    const userW = latestMetric?.weight_kg || 80;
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
      setWorkoutCategory('');
      setDurationMins('');
      setSetRows([
        { set_number: 1, reps: '', weight_kg: '' },
        { set_number: 2, reps: '', weight_kg: '' },
        { set_number: 3, reps: '', weight_kg: '' },
      ]);
      fetchDailyWorkouts(selectedDate);
    }
  };

  // AI SCHEDULE GENERATION WITH 2-SESSION PROMPT RULES
  const handleGenerateAiWorkoutPlan = async () => {
    setIsGeneratingPlan(true);

    try {
      const apiKey = getApiKey();
      if (!apiKey) {
        alert('API Key Missing: Please check your environment configuration.');
        setIsGeneratingPlan(false);
        return;
      }

      const selectedPreset = SPLIT_PROGRAM_PRESETS.find((p) => p.id === selectedSplitType) || SPLIT_PROGRAM_PRESETS[0];

      const ai = new GoogleGenAI({ apiKey });
      const prompt = `You are an elite strength coach. Generate a tailored daily workout schedule from ${planFromDate} to ${planToDate}.

USER PROFILE & METRICS:
- Height: ${heightCm || '175'} cm | Current Weight: ${weightKg || '100.45'} kg | Target Weight: ${targetWeightCustom || '85'} kg
- Experience Level: ${experienceLevel === 'trained' ? 'Consistent Lifter (>30 Days Active)' : 'Beginner (Progressive Adaptation Phase)'}
- Selected Split Program: "${selectedPreset.name}" (${selectedPreset.badge})
- Location: ${workoutLocation}
- Daily Frequency: ${dailyFrequency === '2 times' ? '2 Sessions/Day (Morning Cardio/HIIT + Core & Evening Strength Lifting)' : '1 Session/Day (Strength + Core)'}
- Custom Adjustments: "${customWorkoutAdjustment}"

CRITICAL PROGRAMMING INSTRUCTIONS:
1. If Daily Frequency is "2 times":
   - "Morning Session" MUST be dedicated to Fasted/Zone-2 Cardio or HIIT (20–30 mins) + Direct Core/Abs training (Hanging Leg Raises, Cable Crunches, Planks).
   - "Evening Session" MUST be dedicated to the primary Strength Lifting exercises of that day's split.
2. If Daily Frequency is "1 time":
   - Include the complete strength workout plus 1 core/abs exercise at the end.
3. Integrate 2 to 3 direct abs/core sessions and 1 to 2 HIIT sessions across the week.
4. If Beginner: prescribe 2-3 sets per exercise (RPE 6-7). If Trained: prescribe progressive overload (3-4 sets, RPE 8-9).
5. If custom adjustments request more exercises, append complementary movements.

Return ONLY a JSON object:
{
  "coaching_advice": "2 concise sentences explaining why this split architecture optimizes their fat loss, muscle retention, and cardiovascular conditioning.",
  "days": [
    {
      "day_name": "Monday (${planFromDate})",
      "focus": "Chest & Triceps",
      "sessions": [
        {
          "session_type": "${dailyFrequency === '2 times' ? 'Morning Cardio & Core' : 'Main Workout'}",
          "exercises": [
            { "id": "d1-ex1", "name": "Incline Dumbbell Press", "details": "4 sets x 10 reps @ 24kg" },
            { "id": "d1-ex2", "name": "Cable Tricep Pushdown", "details": "3 sets x 12 reps" }
          ]
        }
      ]
    }
  ]
}`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({ model: 'gemini-3.5-flash', contents: prompt })
      );

      let text = response.text?.replace(/```json/g, '').replace(/```/g, '').trim() || '';
      const jsonMatch = text.match(/\{[\s\S]*\}/);

      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        setAiWeeklyPlan(parsed.days || []);
        setAiCoachingAdvice(parsed.coaching_advice || '');
        localStorage.setItem(`zeno_ai_plan_${userId}`, JSON.stringify(parsed.days || []));
        localStorage.setItem(`zeno_ai_coaching_${userId}`, parsed.coaching_advice || '');
      }
    } catch (err) {
      console.error('AI plan error:', err);
    } finally {
      setIsGeneratingPlan(false);
    }
  };

  const handleCompleteAiPlanExercise = async (dayPlan: GeneratedDayPlan, ex: GeneratedExercise) => {
    const userW = latestMetric?.weight_kg || 80;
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

  // INLINE WORKOUT LIBRARY ACTIONS (ADD / EDIT / DELETE)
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
    <div className="space-y-6">
      
      {/* 1. DAILY FITNESS MOTIVATION BANNER */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-2">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <div className="flex items-center gap-2">
            <span className="text-xl">🔥</span>
            <span className="text-xs font-black uppercase tracking-wider text-emerald-700">
              Daily Physical Mindset — {todaysQuote.category}
            </span>
          </div>
          <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-lg border border-emerald-200">
            📅 {selectedDate}
          </span>
        </div>
        <p className="text-xs sm:text-sm font-semibold text-slate-800 leading-relaxed italic">
          "{todaysQuote.quote}"
        </p>
      </div>

      {/* GLOBAL DATE SELECTOR */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-black text-slate-900">🏋️ Active Log Date:</span>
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

      {/* 2. BASELINE METRIC CARDS MATRIX (CLEAN 3X2 GRID ALIGNMENT) */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-xl font-black text-slate-900">Baseline Body Metrics & Targets</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Live physiology calculations based on weight, height, and target pace
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowHistoryExpansion(!showHistoryExpansion)}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl border border-slate-200 cursor-pointer transition-all"
            >
              {showHistoryExpansion ? 'Hide History ▲' : `View Log History (${metricHistory.length}) ▼`}
            </button>

            <button
              type="button"
              onClick={() => setShowMetricForm(!showMetricForm)}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-all cursor-pointer shadow-xs"
            >
              {showMetricForm ? 'Close Form' : '+ Log Baseline Metrics'}
            </button>
          </div>
        </div>

        {/* LOG BASELINE ENTRY FORM WITH INTERACTIVE LINE DESIGN */}
        {showMetricForm && (
          <form onSubmit={handleSaveBodyMetrics} className="p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <span className="text-xs font-black uppercase tracking-wider text-slate-700">Record Baseline Entry</span>
              <span className="text-[11px] font-bold text-slate-500">Physiological calorie burn calculation</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Log Date *
                </label>
                <input
                  type="date"
                  required
                  value={metricLogDate}
                  onChange={(e) => setMetricLogDate(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Height (cm) *
                </label>
                <input
                  type="number"
                  required
                  placeholder="e.g. 175"
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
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
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Custom Target Weight (kg) *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  required
                  placeholder="e.g. 85.0"
                  value={targetWeightCustom}
                  onChange={(e) => setTargetWeightCustom(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Date of Birth *
                </label>
                <input
                  type="date"
                  required
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Transformation Pace *
                </label>
                <select
                  value={transformationPace}
                  onChange={(e) => setTransformationPace(e.target.value as any)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all cursor-pointer"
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
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer"
              >
                Save & Calculate Baseline
              </button>
            </div>
          </form>
        )}

        {/* 3X2 CLEAN METRIC TILES GRID */}
        {latestMetric ? (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3.5">
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col justify-between space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Current Weight</span>
              <span className="text-2xl font-black text-slate-900">{latestMetric.weight_kg} kg</span>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col justify-between space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">BMI Status</span>
                <span className="text-[10px] font-bold text-sky-700 bg-sky-50 px-2 py-0.5 rounded">Target: 18.5 - 24.9</span>
              </div>
              <span className="text-2xl font-black text-slate-900">{latestMetric.bmi}</span>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col justify-between space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Body Fat %</span>
                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">Ideal: 10% - 20%</span>
              </div>
              <span className="text-2xl font-black text-slate-900">{latestMetric.body_fat_pct}%</span>
            </div>

            <div className="p-4 bg-sky-50/70 border border-sky-200 rounded-2xl flex flex-col justify-between space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-sky-800">Healthy Weight Range</span>
              <span className="text-xl font-black text-sky-950">
                {normalWeightMin} - {normalWeightMax} kg
              </span>
            </div>

            <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-2xl flex flex-col justify-between space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800">Your Target Weight</span>
              <span className="text-2xl font-black text-emerald-950">{latestMetric.target_weight_kg} kg</span>
            </div>

            <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-2xl flex flex-col justify-between space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-amber-800">Daily Burn Target</span>
              <span className="text-2xl font-black text-amber-950">{targetBurnCals} kcal</span>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-400 text-center py-2">
            No body metrics logged yet. Click "+ Log Baseline Metrics" above.
          </p>
        )}

        {/* EXPANDABLE LOG HISTORY WITH EDIT & DELETE BUTTONS */}
        {showHistoryExpansion && (
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
              📊 Baseline Weight & Metric Log History
            </h3>

            {metricHistory.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border border-slate-200 rounded-xl overflow-hidden">
                  <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px]">
                    <tr>
                      <th className="p-3">Log Date</th>
                      <th className="p-3">Weight</th>
                      <th className="p-3">BMI</th>
                      <th className="p-3">Body Fat %</th>
                      <th className="p-3">Target Weight</th>
                      <th className="p-3">Daily Burn</th>
                      <th className="p-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {metricHistory.map((m) => (
                      <tr key={m.id || m.log_date} className="hover:bg-slate-50">
                        <td className="p-3 font-bold text-slate-900">{m.log_date}</td>
                        <td className="p-3 text-slate-900 font-black">{m.weight_kg} kg</td>
                        <td className="p-3 text-slate-700">{m.bmi}</td>
                        <td className="p-3 text-slate-700">{m.body_fat_pct}%</td>
                        <td className="p-3 text-emerald-800 font-bold">{m.target_weight_kg} kg</td>
                        <td className="p-3 text-amber-800 font-bold">{m.target_calorie_burn} kcal</td>
                        <td className="p-3 text-right space-x-2">
                          <button
                            type="button"
                            onClick={() => openEditMetricModal(m)}
                            className="text-emerald-600 hover:text-emerald-800 font-bold cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => m.id && deleteMetricRecord(m.id)}
                            className="text-rose-500 hover:text-rose-700 font-bold cursor-pointer"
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

      {/* 3. DAILY COMPULSORY WORKOUT PROTOCOL CHECKLIST */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
              <span>📌</span>
              <span>Daily Compulsory Workout Protocol</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Ticking an item auto-logs moderate calorie burn into today's workouts ({completedCompulsoryIds.size} / {compulsoryWorkouts.length} Completed)
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowAddCompulsoryModal(true)}
            className="px-3.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 font-bold text-xs rounded-xl cursor-pointer"
          >
            + Add Daily Protocol
          </button>
        </div>

        {compulsoryWorkouts.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {compulsoryWorkouts.map((item) => {
              const isDone = completedCompulsoryIds.has(item.id);

              return (
                <div
                  key={item.id}
                  onClick={() => toggleCompulsoryWorkout(item)}
                  className={`p-3.5 rounded-xl border transition-all flex items-center justify-between cursor-pointer ${
                    isDone
                      ? 'bg-emerald-50/60 border-emerald-300 text-emerald-950'
                      : 'bg-slate-50 border-slate-200 text-slate-800 hover:border-emerald-400'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={isDone}
                      onChange={() => {}}
                      className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500 cursor-pointer"
                    />
                    <div>
                      <span className={`text-xs font-bold block ${isDone ? 'line-through text-slate-500' : 'text-slate-900'}`}>
                        {item.workout_name}
                      </span>
                      <span className="text-[10px] font-bold text-emerald-800 block">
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
                    className="text-slate-300 hover:text-rose-600 text-xs font-bold p-1 cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-400 py-3 text-center">
            No compulsory workout protocols added. Click "+ Add Daily Protocol" above to build your checklist.
          </p>
        )}
      </div>

      {/* SUB-TAB TOGGLE: LIVE SESSION TRACKER VS AI GENERATOR */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setActiveSubTab('tracker')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeSubTab === 'tracker'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          🏋️ Live Session & Rep Tracker
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('ai_plan')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeSubTab === 'ai_plan'
              ? 'bg-emerald-600 text-white shadow-xs'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          🤖 AI Schedule Generator (Custom Splits)
        </button>
      </div>

      {/* 4. SUB-TAB: AI WORKOUT PLAN GENERATOR */}
      {activeSubTab === 'ai_plan' && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-xl font-black text-slate-900">AI Workout Schedule Generator</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Choose your workout split architecture and generate an exact scheduled program with one-tap exercise logging
            </p>
          </div>

          <div className="p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-5">
            
            {/* SPLIT PRESET SELECTOR CARDS */}
            <div className="space-y-2">
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-600">
                1. Select Workout Split Architecture *
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {SPLIT_PROGRAM_PRESETS.map((preset) => (
                  <div
                    key={preset.id}
                    onClick={() => {
                      setSelectedSplitType(preset.id);
                    }}
                    className={`p-3.5 rounded-xl border transition-all cursor-pointer flex flex-col justify-between space-y-1.5 ${
                      selectedSplitType === preset.id
                        ? 'bg-emerald-50 border-emerald-500 shadow-xs'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">{preset.name}</span>
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                        {preset.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 font-medium leading-relaxed">
                      {preset.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* DATE RANGE AND EXPERIENCE LEVEL */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-4 pt-2 border-t border-slate-200/80">
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Start Date (From) *
                </label>
                <input
                  type="date"
                  required
                  value={planFromDate}
                  onChange={(e) => setPlanFromDate(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  End Date (To) *
                </label>
                <input
                  type="date"
                  required
                  value={planToDate}
                  onChange={(e) => setPlanToDate(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Location / Setup *
                </label>
                <select
                  value={workoutLocation}
                  onChange={(e) => setWorkoutLocation(e.target.value as any)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all cursor-pointer"
                >
                  <option value="Gym">Gym (Barbells, Machines)</option>
                  <option value="Home">Home (Bands, Bodyweight, Dumbbells)</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Daily Frequency *
                </label>
                <select
                  value={dailyFrequency}
                  onChange={(e) => setDailyFrequency(e.target.value as any)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all cursor-pointer"
                >
                  <option value="1 time">1 Session / Day (Strength + Core)</option>
                  <option value="2 times">2 Sessions / Day (Cardio/Abs + Lifting)</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Experience Level *
                </label>
                <select
                  value={experienceLevel}
                  onChange={(e) => setExperienceLevel(e.target.value as any)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all cursor-pointer"
                >
                  <option value="trained">Consistent (&gt;30 Days Active)</option>
                  <option value="beginner">Beginner (Adaptation Phase)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                Custom Focus / Specific Additions (e.g. "Add 2 more chest exercises", "Focus on lower abs")
              </label>
              <input
                type="text"
                value={customWorkoutAdjustment}
                onChange={(e) => setCustomWorkoutAdjustment(e.target.value)}
                placeholder="e.g. Add 2 more tricep movements, incorporate extra mobility"
                className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
              />
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={handleGenerateAiWorkoutPlan}
                disabled={isGeneratingPlan}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50 flex items-center gap-2"
              >
                {isGeneratingPlan ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Gemini 3.5 synthesizing schedule... ({generationSeconds}s)</span>
                  </>
                ) : (
                  '⚡ Generate Split Schedule'
                )}
              </button>
            </div>
          </div>

          {aiCoachingAdvice && (
            <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 block">
                💡 Gemini AI Protocol Recommendation & Comparison
              </span>
              <p className="text-xs font-semibold text-slate-800 leading-relaxed italic">
                "{aiCoachingAdvice}"
              </p>
            </div>
          )}

          {aiWeeklyPlan.length > 0 ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-sm font-black uppercase tracking-wider text-slate-800">
                  Active Weekly Program ({planFromDate} → {planToDate})
                </h3>
                <span className="text-xs font-bold text-slate-500">Static for this date window</span>
              </div>

              <div className="grid grid-cols-1 gap-4">
                {aiWeeklyPlan.map((dayPlan, dayIdx) => (
                  <div key={dayIdx} className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                      <span className="text-sm font-black text-slate-900">{dayPlan.day_name}</span>
                      <span className="text-xs font-bold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-lg">
                        Focus: {dayPlan.focus}
                      </span>
                    </div>

                    <div className="space-y-3">
                      {dayPlan.sessions.map((session, sIdx) => (
                        <div key={sIdx} className="bg-white p-3 rounded-xl border border-slate-200 space-y-2">
                          <span className="text-xs font-black uppercase tracking-wider text-slate-500 block">
                            📌 {session.session_type}
                          </span>

                          <div className="space-y-2">
                            {session.exercises.map((ex, exIdx) => (
                              <div
                                key={ex.id || exIdx}
                                className={`p-3 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                                  ex.is_completed ? 'bg-emerald-50/50 border-emerald-200 opacity-70' : 'bg-slate-50 border-slate-200/80'
                                }`}
                              >
                                <div>
                                  <span className="text-xs font-black text-slate-900">{ex.name}</span>
                                  <span className="text-xs text-slate-600 block sm:inline sm:ml-2">
                                    • {ex.details}
                                  </span>
                                </div>

                                <div className="flex items-center gap-2 self-start sm:self-auto">
                                  {!ex.is_completed ? (
                                    <button
                                      type="button"
                                      onClick={() => handleCompleteAiPlanExercise(dayPlan, ex)}
                                      className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] rounded-lg shadow-2xs cursor-pointer transition-all"
                                    >
                                      ✓ Mark Completed
                                    </button>
                                  ) : (
                                    <span className="text-[11px] font-bold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-md">
                                      Logged ✓
                                    </span>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => handleRequestAlternateExercise(dayIdx, sIdx, exIdx, ex)}
                                    disabled={modifyingExId === ex.id}
                                    className="text-[10px] font-bold text-slate-600 hover:bg-slate-200 border border-slate-200 px-2.5 py-1 rounded-lg transition-all cursor-pointer"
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
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400 py-6 text-center">
              Select your preferred split above and click "Generate Split Schedule" to create your tailored workout routine.
            </p>
          )}
        </div>
      )}

      {/* 5. SUB-TAB: LIVE SESSION & REP TRACKER */}
      {activeSubTab === 'tracker' && (
        <>
          {/* DAILY CALORIE BURN PROGRESS */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-black text-slate-900">Daily Calorie Burn Target</h2>
                <p className="text-xs text-slate-500 mt-0.5">Target Burn vs Actual Logged Workouts for {selectedDate}</p>
              </div>
              <span className="text-sm font-black text-emerald-700 bg-emerald-50 px-3 py-1 rounded-xl border border-emerald-200">
                {actualCaloriesBurned} / {targetBurnCals} kcal ({burnPct}%)
              </span>
            </div>

            <div className="w-full bg-slate-100 rounded-full h-3 overflow-hidden">
              <div
                className="bg-emerald-600 h-full transition-all duration-500 rounded-full"
                style={{ width: `${burnPct}%` }}
              />
            </div>
          </div>

          {/* LIVE SESSION & REP TRACKER FORM */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-xl font-black text-slate-900">Live Session & Rep Tracker</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Type 2 letters for instant workout autocomplete. Any custom typed exercise is automatically added to your library.
                </p>
              </div>
              
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowLibraryDrawer(!showLibraryDrawer)}
                  className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl border border-slate-200 transition-all cursor-pointer"
                >
                  {showLibraryDrawer ? 'Hide Library ▲' : `📚 View Library (${workoutLibrary.length}) ▼`}
                </button>

                <button
                  type="button"
                  onClick={() => setShowNewLibraryModal(true)}
                  className="px-3.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-xs rounded-xl border border-emerald-200 transition-all cursor-pointer"
                >
                  + Add to Library
                </button>
              </div>
            </div>

            {/* INLINE WORKOUT LIBRARY DRAWER */}
            {showLibraryDrawer && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                    📚 Saved Exercise Library ({filteredLibraryView.length})
                  </span>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Filter library..."
                      value={librarySearchFilter}
                      onChange={(e) => setLibrarySearchFilter(e.target.value)}
                      className="px-3 py-1 text-xs font-bold border border-slate-300 rounded-lg bg-white outline-none focus:border-emerald-600"
                    />

                    <select
                      value={libraryCategoryFilter}
                      onChange={(e) => setLibraryCategoryFilter(e.target.value)}
                      className="px-2 py-1 text-xs font-bold border border-slate-300 rounded-lg bg-white outline-none"
                    >
                      <option value="All">All Categories</option>
                      <option value="Strength">Strength</option>
                      <option value="Cardio">Cardio</option>
                      <option value="HIIT">HIIT</option>
                      <option value="Flexibility">Flexibility</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 max-h-60 overflow-y-auto pr-1">
                  {filteredLibraryView.map((item) => (
                    <div
                      key={item.id || item.name}
                      className="p-3 bg-white border border-slate-200 rounded-xl flex items-center justify-between gap-2"
                    >
                      <div>
                        <span className="text-xs font-bold text-slate-900 block">{item.name}</span>
                        <span className="text-[10px] font-bold text-slate-400 uppercase">{item.category}</span>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setWorkoutSearchInput(item.name);
                            setWorkoutCategory(item.category);
                            setShowLibraryDrawer(false);
                          }}
                          className="px-2 py-0.5 text-[10px] font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded cursor-pointer"
                        >
                          Select
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditLibraryModal(item)}
                          className="px-2 py-0.5 text-[10px] font-bold text-slate-600 hover:text-slate-900 rounded cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteLibraryItem(item.id)}
                          className="px-2 py-0.5 text-[10px] font-bold text-rose-500 hover:text-rose-700 rounded cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleAddDailyWorkout} className="p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                
                {/* AUTOCOMPLETE EXERCISE SEARCH INPUT */}
                <div className="relative">
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                    Exercise / Movement Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Type e.g. Bench, Squat, Pullup..."
                    value={workoutSearchInput}
                    onChange={(e) => {
                      setWorkoutSearchInput(e.target.value);
                      setShowSuggestions(true);
                    }}
                    onFocus={() => setShowSuggestions(true)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
                  />

                  {/* AUTOCOMPLETE SUGGESTIONS POPUP */}
                  {showSuggestions && workoutSearchInput.length >= 2 && (
                    <div className="absolute top-full left-0 right-0 z-20 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-48 overflow-y-auto">
                      {filteredWorkoutSuggestions.length > 0 ? (
                        filteredWorkoutSuggestions.map((item) => (
                          <div
                            key={item.id || item.name}
                            onClick={() => {
                              setWorkoutSearchInput(item.name);
                              setWorkoutCategory(item.category);
                              setShowSuggestions(false);
                            }}
                            className="p-2.5 hover:bg-emerald-50 text-xs font-bold text-slate-800 cursor-pointer flex items-center justify-between"
                          >
                            <span>{item.name}</span>
                            <span className="text-[10px] font-medium text-slate-400 bg-slate-100 px-2 py-0.5 rounded">
                              {item.category}
                            </span>
                          </div>
                        ))
                      ) : (
                        <div className="p-2.5 text-xs text-slate-500 font-medium">
                          ✨ Auto-save as new library exercise: <strong className="text-slate-900">"{workoutSearchInput}"</strong>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                    Category *
                  </label>
                  <select
                    value={workoutCategory}
                    required
                    onChange={(e) => setWorkoutCategory(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all cursor-pointer"
                  >
                    <option value="">Select Category</option>
                    <option value="Strength">Strength Training</option>
                    <option value="Cardio">Cardio / Running</option>
                    <option value="HIIT">HIIT / Circuit</option>
                    <option value="Flexibility">Flexibility / Yoga</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                    Total Time Spent (Mins) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    placeholder="e.g. 20"
                    value={durationMins}
                    onChange={(e) => setDurationMins(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
                  />
                </div>
              </div>

              {/* DYNAMIC SETS TABLE WITH LINE INPUTS */}
              <div className="space-y-2 pt-3 border-t border-slate-200">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                    Individual Set Breakdown ({setRows.length} Sets)
                  </span>
                  <button
                    type="button"
                    onClick={handleAddSetRow}
                    className="text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 px-2.5 py-1 rounded-lg cursor-pointer transition-all"
                  >
                    + Add Set
                  </button>
                </div>

                <div className="space-y-2">
                  {setRows.map((set, idx) => (
                    <div key={idx} className="flex items-center gap-3 p-3 bg-white rounded-xl border border-slate-200">
                      <span className="text-xs font-black text-slate-700 w-14">Set {set.set_number}</span>

                      <div className="flex-1 flex items-center gap-4">
                        <div className="flex-1">
                          <label className="block text-[9px] font-bold text-slate-400 uppercase">Reps</label>
                          <input
                            type="number"
                            step="any"
                            min="1"
                            placeholder="e.g. 10"
                            value={set.reps}
                            onChange={(e) => handleUpdateSetRow(idx, 'reps', e.target.value)}
                            className="w-full bg-transparent border-b border-slate-300 focus:border-emerald-600 py-0.5 text-xs font-bold text-slate-900 outline-none"
                          />
                        </div>

                        <div className="flex-1">
                          <label className="block text-[9px] font-bold text-slate-400 uppercase">Weight Lifted (kg)</label>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            placeholder="e.g. 45"
                            value={set.weight_kg}
                            onChange={(e) => handleUpdateSetRow(idx, 'weight_kg', e.target.value)}
                            className="w-full bg-transparent border-b border-slate-300 focus:border-emerald-600 py-0.5 text-xs font-bold text-slate-900 outline-none"
                          />
                        </div>
                      </div>

                      {setRows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveSetRow(idx)}
                          className="text-rose-500 hover:text-rose-700 text-xs font-bold p-1 cursor-pointer"
                          title="Remove set"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer"
                >
                  + Log Session & Reps (Local Math)
                </button>
              </div>
            </form>

            {/* LOGGED WORKOUTS LIST */}
            <div className="space-y-3">
              <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2">
                Logged Workouts for {selectedDate}
              </h3>

              {dailyWorkouts.length > 0 ? (
                <div className="space-y-2.5">
                  {dailyWorkouts.map((workout) => (
                    <div
                      key={workout.id || workout.workout_name}
                      className={`p-4 rounded-xl border transition-all flex items-center justify-between gap-3 ${
                        workout.is_completed ? 'bg-emerald-50/30 border-emerald-200' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div>
                        <span className={`text-sm font-bold block ${workout.is_completed ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                          {workout.workout_name}
                        </span>
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          <span className="text-[10px] font-bold text-slate-600 bg-slate-200/60 px-2 py-0.5 rounded">
                            {workout.category}
                          </span>
                          <span className="text-[10px] font-bold text-slate-700 bg-slate-200/60 px-2 py-0.5 rounded">
                            {workout.reps_per_set} | Max: {workout.weight_lifted_kg}kg | {workout.duration_mins}m
                          </span>
                          <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded">
                            🔥 Burn: {workout.calories_burned} kcal
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleWorkoutCompletion(workout)}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-all cursor-pointer ${
                            workout.is_completed
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'bg-white border-slate-300 text-slate-700 hover:border-emerald-500'
                          }`}
                        >
                          {workout.is_completed ? 'Completed ✓' : 'Mark Done'}
                        </button>

                        <button
                          type="button"
                          onClick={() => deleteDailyWorkout(workout)}
                          className="text-xs font-bold text-rose-500 hover:text-rose-700 px-2 py-1.5 hover:bg-rose-50 rounded-lg cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400 py-3 text-center">No workouts logged for this date.</p>
              )}
            </div>
          </div>
        </>
      )}

      {/* 6. EDUCATIONAL "WHY & HOW" EXPANSION SECTION */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div
          onClick={() => setShowWhyHowSection(!showWhyHowSection)}
          className="flex items-center justify-between cursor-pointer select-none"
        >
          <div className="flex items-center gap-2">
            <span className="text-lg">💡</span>
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-800">
              Understand the Challenge: Why It Matters & How to Win
            </h3>
          </div>
          <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-xl border border-emerald-200">
            {showWhyHowSection ? 'Hide Guide ▲' : 'Read Guide ▼'}
          </span>
        </div>

        {showWhyHowSection && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-100">
            {/* Card 1: The 'Why' */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
              <span className="text-xs font-black uppercase tracking-wider text-emerald-800 block">
                1. The 'Why' — Why Prioritize Fitness?
              </span>
              <p className="text-xs text-slate-600 font-medium leading-relaxed">
                Your body is your primary engine. Consistent conditioning regulates metabolic health, sharpens focus through neurochemical release, protects joint mechanics, and builds systemic resistance to fatigue.
              </p>
            </div>

            {/* Card 2: The Purpose */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
              <span className="text-xs font-black uppercase tracking-wider text-indigo-800 block">
                2. The Purpose — Why Use This Challenge?
              </span>
              <p className="text-xs text-slate-600 font-medium leading-relaxed">
                Unstructured workouts cause plateaus. This challenge enforces progressive overload, structured pacing, and accountability—removing daily decision fatigue so you focus purely on execution.
              </p>
            </div>

            {/* Card 3: The 'How' */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
              <span className="text-xs font-black uppercase tracking-wider text-amber-800 block">
                3. The 'How' — How to Use Effectively
              </span>
              <p className="text-xs text-slate-600 font-medium leading-relaxed">
                • <strong>Log in Real-Time:</strong> Record weights and reps immediately after each set.<br />
                • <strong>Track Progression:</strong> Review volume and weekly milestones.<br />
                • <strong>Prioritize Recovery:</strong> Pair training with scheduled rest.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* MODAL 1: EDIT HISTORICAL BASELINE METRIC RECORD */}
      {editingMetric && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-black text-slate-900 border-b border-slate-100 pb-2">
              Edit Baseline Metric Entry
            </h3>

            <form onSubmit={handleSaveEditedMetric} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                    Log Date
                  </label>
                  <input
                    type="date"
                    required
                    value={editMetricDate}
                    onChange={(e) => setEditMetricDate(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1 text-xs font-bold text-slate-900 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                    Height (cm)
                  </label>
                  <input
                    type="number"
                    required
                    value={editHeight}
                    onChange={(e) => setEditHeight(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1 text-xs font-bold text-slate-900 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                    Weight (kg)
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={editWeight}
                    onChange={(e) => setEditWeight(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1 text-xs font-bold text-slate-900 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                    Target Weight (kg)
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={editTargetWeight}
                    onChange={(e) => setEditTargetWeight(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1 text-xs font-bold text-slate-900 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                    Date of Birth
                  </label>
                  <input
                    type="date"
                    required
                    value={editDob}
                    onChange={(e) => setEditDob(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1 text-xs font-bold text-slate-900 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                    Pace
                  </label>
                  <select
                    value={editPace}
                    onChange={(e) => setEditPace(e.target.value as any)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1 text-xs font-bold text-slate-900 outline-none cursor-pointer"
                  >
                    <option value="light">Light</option>
                    <option value="optimal">Optimal</option>
                    <option value="aggressive">Aggressive</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingMetric(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer"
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
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4">
            <div className="border-b border-slate-100 pb-2">
              <h3 className="text-lg font-black text-slate-900">
                Add Daily Compulsory Protocol
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Gemini AI estimates moderate calorie burn for spaced, non-continuous daily sets.
              </p>
            </div>

            <form onSubmit={handleAddCompulsoryWorkoutItem} className="space-y-4">
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Movement / Exercise Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 50 Pushups / 10,000 Steps / Pullup Ladder"
                  value={newCompulsoryName}
                  onChange={(e) => setNewCompulsoryName(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                    Category *
                  </label>
                  <select
                    value={newCompulsoryCategory}
                    onChange={(e) => setNewCompulsoryCategory(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none cursor-pointer"
                  >
                    <option value="Strength">Strength</option>
                    <option value="Cardio">Cardio</option>
                    <option value="HIIT">HIIT</option>
                    <option value="Flexibility">Flexibility</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                    Target Volume / Details *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 50 Reps / 30 Mins"
                    value={newCompulsoryDetails}
                    onChange={(e) => setNewCompulsoryDetails(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddCompulsoryModal(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCalculatingBurn}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {isCalculatingBurn ? 'AI Estimating Burn...' : '⚡ Calculate Burn & Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: ADD WORKOUT LIBRARY ITEM */}
      {showNewLibraryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-black text-slate-900 border-b border-slate-100 pb-2">
              Add Exercise to Library
            </h3>
            <form onSubmit={handleAddNewWorkoutToLibrary} className="space-y-4">
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Exercise Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Hammer Curls / Romanian Deadlift"
                  value={newLibName}
                  onChange={(e) => setNewLibName(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Category *
                </label>
                <select
                  value={newLibCategory}
                  onChange={(e) => setNewLibCategory(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none cursor-pointer"
                >
                  <option value="Strength">Strength Training</option>
                  <option value="Cardio">Cardio / Running</option>
                  <option value="HIIT">HIIT / Circuit</option>
                  <option value="Flexibility">Flexibility / Yoga</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowNewLibraryModal(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingLibrary}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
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
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-black text-slate-900 border-b border-slate-100 pb-2">
              Edit Library Exercise
            </h3>

            <form onSubmit={handleSaveEditedLibraryItem} className="space-y-4">
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Exercise Name *
                </label>
                <input
                  type="text"
                  required
                  value={editLibName}
                  onChange={(e) => setEditLibName(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Category *
                </label>
                <select
                  value={editLibCategory}
                  onChange={(e) => setEditLibCategory(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none cursor-pointer"
                >
                  <option value="Strength">Strength Training</option>
                  <option value="Cardio">Cardio / Running</option>
                  <option value="HIIT">HIIT / Circuit</option>
                  <option value="Flexibility">Flexibility / Yoga</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingLibItem(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer"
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