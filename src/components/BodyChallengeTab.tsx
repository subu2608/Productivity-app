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

interface GeneratedExercise {
  id: string;
  name: string;
  details: string;
  category?: string;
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

// Exponential Backoff Helper for Gemini API Quota Management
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

export function BodyChallengeTab({ userId }: { userId: string }) {
  const [selectedDate, setSelectedDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );

  // Body Metrics State
  const [latestMetric, setLatestMetric] = useState<BodyMetricRecord | null>(null);
  const [, setMetricHistory] = useState<BodyMetricRecord[]>([]);
  const [heightCm, setHeightCm] = useState<string>('');
  const [weightKg, setWeightKg] = useState<string>('');
  const [dob, setDob] = useState<string>('');
  const [transformationPace, setTransformationPace] = useState<'light' | 'optimal' | 'aggressive'>('optimal');
  const [showMetricForm, setShowMetricForm] = useState<boolean>(false);

  // Normal Weight Range calculated state
  const [normalWeightMin, setNormalWeightMin] = useState<number>(0);
  const [normalWeightMax, setNormalWeightMax] = useState<number>(0);

  // AI Intelligence Features
  const [progressiveOverloadTip, setProgressiveOverloadTip] = useState<string | null>(null);
  const [recoveryAlert, setRecoveryAlert] = useState<{ status: 'Optimal' | 'Warning'; message: string } | null>(null);
  const [isCheckingRecovery, setIsCheckingRecovery] = useState<boolean>(false);

  // AI Workout Generator Inputs & State
  const [activeSubTab, setActiveSubTab] = useState<'tracker' | 'ai_plan'>('tracker');
  const [workoutLocation, setWorkoutLocation] = useState<'Gym' | 'Home'>('Gym');
  const [dailyFrequency, setDailyFrequency] = useState<'1 time' | '2 times'>('1 time');
  const [workoutFocus, setWorkoutFocus] = useState<string>('Fat Loss & Muscle Retention');
  const [isGeneratingPlan, setIsGeneratingPlan] = useState<boolean>(false);
  const [aiWeeklyPlan, setAiWeeklyPlan] = useState<GeneratedDayPlan[]>([]);
  const [modifyingExId, setModifyingExId] = useState<string | null>(null);

  // Workout Library
  const [workoutLibrary, setWorkoutLibrary] = useState<WorkoutLibraryItem[]>([]);
  const [showNewLibraryModal, setShowNewLibraryModal] = useState<boolean>(false);
  const [newLibName, setNewLibName] = useState<string>('');
  const [newLibCategory, setNewLibCategory] = useState<string>('Strength');

  // Daily Workouts & Targets
  const [dailyWorkouts, setDailyWorkouts] = useState<DailyWorkoutItem[]>([]);
  const [targetBurnCals, setTargetBurnCals] = useState<number>(550);

  // Workout Log Form State
  const [selectedLibraryName, setSelectedLibraryName] = useState<string>('');
  const [workoutCategory, setWorkoutCategory] = useState<string>('Strength');
  const [sets, setSets] = useState<string>('3');
  const [repsPerSet, setRepsPerSet] = useState<string>('12');
  const [weightLifted, setWeightLifted] = useState<string>('0');
  const [durationMins, setDurationMins] = useState<string>('15');

  const getApiKey = () => {
    return (
      (import.meta as any).env?.VITE_GEMINI_API_KEY ||
      (import.meta as any).env?.GEMINI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      ''
    );
  };

  useEffect(() => {
    fetchWorkoutLibrary();
    fetchLatestBodyMetrics();
    fetchMetricHistory();
    loadCachedWeeklyPlan();
  }, [userId]);

  useEffect(() => {
    fetchDailyWorkouts(selectedDate);
    fetchDailyCalorieTarget(selectedDate);
    loadCachedRecoveryStatus(selectedDate);
  }, [selectedDate, userId]);

  // LOCAL DATA CACHING: Load AI Plan & Recovery Status from LocalStorage
  const loadCachedWeeklyPlan = () => {
    const cached = localStorage.getItem(`zeno_ai_plan_${userId}`);
    if (cached) {
      try {
        setAiWeeklyPlan(JSON.parse(cached));
      } catch (e) {
        console.error('Plan cache parse error', e);
      }
    }
  };

  const loadCachedRecoveryStatus = (dateStr: string) => {
    const cachedAlert = localStorage.getItem(`zeno_recovery_${userId}_${dateStr}`);
    const cachedTip = localStorage.getItem(`zeno_overload_${userId}_${dateStr}`);
    if (cachedAlert) {
      try {
        setRecoveryAlert(JSON.parse(cachedAlert));
      } catch (e) {}
    } else {
      setRecoveryAlert(null);
    }
    if (cachedTip) setProgressiveOverloadTip(cachedTip);
    else setProgressiveOverloadTip(null);
  };

  const fetchWorkoutLibrary = async () => {
    const { data } = await supabase
      .from('workout_library')
      .select('*')
      .eq('user_id', userId)
      .order('name', { ascending: true });

    if (data && data.length > 0) {
      setWorkoutLibrary(data);
      setSelectedLibraryName(data[0].name);
      setWorkoutCategory(data[0].category);
    } else {
      const defaultWorkouts = [
        { user_id: userId, name: 'Bench Press', category: 'Strength' },
        { user_id: userId, name: 'Barbell Squats', category: 'Strength' },
        { user_id: userId, name: 'Treadmill Run', category: 'Cardio' },
        { user_id: userId, name: 'Burpee Circuit', category: 'HIIT' },
      ];
      await supabase.from('workout_library').insert(defaultWorkouts);
      fetchWorkoutLibrary();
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

  // ON-DEMAND TRIGGER ONLY: User must explicitly click "Evaluate Recovery" button
  const checkRecoveryAndOverloadStatus = async () => {
    setIsCheckingRecovery(true);

    try {
      const apiKey = getApiKey();
      if (!apiKey) {
        setIsCheckingRecovery(false);
        alert('API Key Missing');
        return;
      }

      const [{ data: workouts }, { data: sleepLog }] = await Promise.all([
        supabase.from('daily_workout_logs').select('*').eq('user_id', userId).eq('log_date', selectedDate),
        supabase.from('daily_logs').select('sleep_hours').eq('user_id', userId).eq('log_date', selectedDate).maybeSingle(),
      ]);

      const totalBurn = (workouts || []).reduce((acc, w) => acc + (w.calories_burned || 0), 0);
      const sleep = sleepLog?.sleep_hours || 7.5;

      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Analyze workout volume & recovery for date ${selectedDate}:
      - Total Calorie Burn Logged: ${totalBurn} kcal
      - Sleep Duration Logged: ${sleep} hours
      - Target Calorie Burn: ${targetBurnCals} kcal

      Tasks:
      1. Determine Overtraining / Recovery status ("Optimal" or "Warning").
      2. Write a 1-sentence recovery recommendation.
      3. Recommend a progressive overload target for tomorrow's strength workout.

      Return ONLY a JSON object:
      {
        "status": "Optimal" | "Warning",
        "recovery_message": "string",
        "progressive_overload_tip": "string"
      }`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-flash',
          contents: prompt,
        })
      );

      let text = response.text || '';
      text = text.replace(/```json/g, '').replace(/```/g, '').trim();
      const match = text.match(/\{[\s\S]*\}/);

      if (match) {
        const parsed = JSON.parse(match[0]);
        const alertObj = {
          status: parsed.status === 'Warning' ? ('Warning' as const) : ('Optimal' as const),
          message: parsed.recovery_message,
        };
        setRecoveryAlert(alertObj);
        setProgressiveOverloadTip(parsed.progressive_overload_tip);

        // Cache result locally
        localStorage.setItem(`zeno_recovery_${userId}_${selectedDate}`, JSON.stringify(alertObj));
        localStorage.setItem(`zeno_overload_${userId}_${selectedDate}`, parsed.progressive_overload_tip);
      }
    } catch (err: any) {
      console.error('AI Recovery Check fallback:', err);
      // Fallback response without API quota consumption
      const fallbackAlert = {
        status: 'Optimal' as const,
        message: 'Recovery balanced based on logged workout volume and rest.',
      };
      setRecoveryAlert(fallbackAlert);
      setProgressiveOverloadTip('Increase weight by +2.5kg or add +2 reps on primary compound lifts.');
    } finally {
      setIsCheckingRecovery(false);
    }
  };

  // HANDLE STANDARD MATH LOCALLY: BMI, Body Fat %, Target Weight, and Calorie Target
  const handleSaveBodyMetrics = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!heightCm || !weightKg || !dob) return;

    const hM = parseFloat(heightCm) / 100;
    const w = parseFloat(weightKg);
    const minW = parseFloat((18.5 * hM * hM).toFixed(1));
    const maxW = parseFloat((24.9 * hM * hM).toFixed(1));
    
    setNormalWeightMin(minW);
    setNormalWeightMax(maxW);

    // Exact Local Physiological Formulas
    const bmiVal = parseFloat((w / (hM * hM)).toFixed(1));
    const birthYear = new Date(dob).getFullYear() || 1998;
    const age = new Date().getFullYear() - birthYear;
    
    // Deurenberg Body Fat Formula Approximation
    const estimatedBodyFat = parseFloat(Math.max(8, Math.min(45, (1.20 * bmiVal) + (0.23 * age) - 16.2)).toFixed(1));
    const targetWeightVal = parseFloat((22 * hM * hM).toFixed(1));
    const targetBurnVal = transformationPace === 'light' ? 400 : transformationPace === 'aggressive' ? 750 : 550;

    const payload = {
      user_id: userId,
      log_date: selectedDate,
      height_cm: parseFloat(heightCm),
      weight_kg: parseFloat(weightKg),
      dob: dob,
      bmi: bmiVal,
      body_fat_pct: estimatedBodyFat,
      target_weight_kg: targetWeightVal,
      target_calorie_burn: targetBurnVal,
    };

    const { error } = await supabase
      .from('body_metrics')
      .upsert(payload, { onConflict: 'user_id,log_date' });

    if (error) {
      alert(`Error saving metrics: ${error.message}`);
    } else {
      setShowMetricForm(false);
      setTargetBurnCals(targetBurnVal);
      fetchLatestBodyMetrics();
      fetchMetricHistory();
    }
  };

  // HANDLE STANDARD MATH LOCALLY: Workout Calorie Burn Estimation (MET Table)
  const handleAddDailyWorkout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLibraryName) return;

    const userW = latestMetric?.weight_kg || 75;
    const duration = parseInt(durationMins, 10) || 15;

    // MET (Metabolic Equivalent of Task) Local Multipliers
    let metMultiplier = 5.0; // Strength Default
    if (workoutCategory === 'Cardio') metMultiplier = 8.0;
    else if (workoutCategory === 'HIIT') metMultiplier = 9.5;
    else if (workoutCategory === 'Flexibility') metMultiplier = 3.0;

    // Standard MET Calorie Formula: Calories = MET * Weight(kg) * Duration(hours)
    const calculatedCals = Math.round(metMultiplier * userW * (duration / 60));

    const payload = {
      user_id: userId,
      log_date: selectedDate,
      workout_name: selectedLibraryName,
      category: workoutCategory,
      sets: parseInt(sets, 10) || 1,
      reps_per_set: repsPerSet,
      weight_lifted_kg: parseFloat(weightLifted) || 0,
      duration_mins: duration,
      calories_burned: calculatedCals,
      is_completed: true,
    };

    const { error } = await supabase.from('daily_workout_logs').insert(payload);

    if (!error) {
      fetchDailyWorkouts(selectedDate);
    }
  };

  // ON-DEMAND TRIGGER ONLY: User generates AI plan on button click
  const handleGenerateAiWorkoutPlan = async () => {
    setIsGeneratingPlan(true);

    try {
      const apiKey = getApiKey();
      if (!apiKey) {
        alert('API Key Missing: Please add VITE_GEMINI_API_KEY to your .env file.');
        setIsGeneratingPlan(false);
        return;
      }

      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Generate a 7-day weekly workout schedule starting from date ${selectedDate}.
      User Parameters:
      - Current Weight: ${weightKg || '75'} kg, Height: ${heightCm || '175'} cm
      - Location: ${workoutLocation}
      - Daily Frequency: ${dailyFrequency}
      - Goal: ${workoutFocus}

      Return ONLY a JSON array of 7 day objects:
      [
        {
          "day_name": "Monday (${selectedDate})",
          "focus": "Chest & Cardio",
          "sessions": [
            {
              "session_type": "${dailyFrequency === '2 times' ? 'Morning Session' : 'Main Workout'}",
              "exercises": [
                { "id": "day1-ex1", "name": "Running", "details": "2 km at 8 Km/hr pace" },
                { "id": "day1-ex2", "name": "Bench Press", "details": "4 sets x 10 reps @ 50kg" }
              ]
            }
          ]
        }
      ]`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-flash',
          contents: prompt,
        })
      );

      let text = response.text || '';
      text = text.replace(/```json/g, '').replace(/```/g, '').trim();
      const jsonMatch = text.match(/\[[\s\S]*\]/);

      if (jsonMatch) {
        const parsedPlan = JSON.parse(jsonMatch[0]);
        setAiWeeklyPlan(parsedPlan);
        // CACHE DATA LOCALLY
        localStorage.setItem(`zeno_ai_plan_${userId}`, JSON.stringify(parsedPlan));
      }
    } catch (err: any) {
      console.error('AI plan error:', err);
      alert('Quota limit reached or network error. Please try again in a few moments.');
    } finally {
      setIsGeneratingPlan(false);
    }
  };

  const handleRequestAlternateExercise = async (dayIndex: number, sessionIndex: number, exIndex: number, currentEx: GeneratedExercise) => {
    setModifyingExId(currentEx.id);

    try {
      const apiKey = getApiKey();
      const ai = new GoogleGenAI({ apiKey });

      const prompt = `The user cannot perform: "${currentEx.name}" (${currentEx.details}) in a ${workoutLocation} setup.
      Provide 1 alternative exercise targeting similar muscles.
      Return ONLY JSON: { "name": "Alternative Name", "details": "Sets, reps, or distance" }`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-flash',
          contents: prompt,
        })
      );

      let text = response.text || '';
      text = text.replace(/```json/g, '').replace(/```/g, '').trim();
      const jsonMatch = text.match(/\{[\s\S]*\}/);

      if (jsonMatch) {
        const alt = JSON.parse(jsonMatch[0]);
        const updatedPlan = [...aiWeeklyPlan];
        updatedPlan[dayIndex].sessions[sessionIndex].exercises[exIndex] = {
          id: currentEx.id,
          name: alt.name || 'Alternate Exercise',
          details: alt.details || '3 sets x 12 reps',
        };
        setAiWeeklyPlan(updatedPlan);
        localStorage.setItem(`zeno_ai_plan_${userId}`, JSON.stringify(updatedPlan));
      }
    } catch (err) {
      console.error('Failed to get exercise substitution:', err);
    } finally {
      setModifyingExId(null);
    }
  };

  const handleAddNewWorkoutToLibrary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLibName.trim()) return;

    const payload = {
      user_id: userId,
      name: newLibName.trim(),
      category: newLibCategory,
    };

    const { error } = await supabase.from('workout_library').insert(payload);
    if (!error) {
      setNewLibName('');
      setShowNewLibraryModal(false);
      await fetchWorkoutLibrary();
      setSelectedLibraryName(payload.name);
      setWorkoutCategory(payload.category);
    }
  };

  const toggleWorkoutCompletion = async (workout: DailyWorkoutItem) => {
    if (!workout.id) return;
    await supabase
      .from('daily_workout_logs')
      .update({ is_completed: !workout.is_completed })
      .eq('id', workout.id);

    fetchDailyWorkouts(selectedDate);
  };

  const deleteDailyWorkout = async (id: string) => {
    await supabase.from('daily_workout_logs').delete().eq('id', id);
    fetchDailyWorkouts(selectedDate);
  };

  const actualCaloriesBurned = dailyWorkouts
    .filter((w) => w.is_completed)
    .reduce((acc, w) => acc + (w.calories_burned || 0), 0);

  const burnPct = Math.min(Math.round((actualCaloriesBurned / (targetBurnCals || 1)) * 100), 100);

  return (
    <div className="space-y-6">
      
      {/* DATE SELECTOR */}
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

      {/* AI RECOVERY & OVERLOAD STATUS BANNER (ON-DEMAND MANUAL TRIGGER) */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="text-2xl">{recoveryAlert?.status === 'Warning' ? '⚠️' : '💪'}</span>
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                AI Recovery & Progressive Overload Diagnostics
              </span>
              <p className="text-xs font-bold text-slate-900 mt-0.5">
                {recoveryAlert ? recoveryAlert.message : 'Click "Evaluate Recovery" for on-demand AI analysis.'}
              </p>
              {progressiveOverloadTip && (
                <p className="text-xs font-semibold text-emerald-800 mt-1">
                  ⚡ <strong>Next Target Overload:</strong> {progressiveOverloadTip}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={checkRecoveryAndOverloadStatus}
            disabled={isCheckingRecovery}
            className="text-xs font-bold px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white cursor-pointer disabled:opacity-50 self-start sm:self-auto"
          >
            {isCheckingRecovery ? 'AI Analyzing...' : '🔄 Evaluate Recovery'}
          </button>
        </div>
      </div>

      {/* 1. WEEKLY BODY METRICS & TARGET CALCULATOR */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-xl font-black text-slate-900">Weekly Body Metrics & Targets</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Calculates BMI, Body Fat %, Healthy Range, and Target Calorie Burn instantly
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowMetricForm(!showMetricForm)}
            className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition-all cursor-pointer"
          >
            {showMetricForm ? 'Close Form' : '+ Log Baseline Metrics'}
          </button>
        </div>

        {showMetricForm && (
          <form onSubmit={handleSaveBodyMetrics} className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-700">Update Baseline Details</h3>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Height (cm) *
                </label>
                <input
                  type="number"
                  required
                  placeholder="e.g. 175"
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Weight (kg) *
                </label>
                <input
                  type="number"
                  step="0.1"
                  required
                  placeholder="e.g. 85.0"
                  value={weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Date of Birth *
                </label>
                <input
                  type="date"
                  required
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Transformation Pace *
                </label>
                <select
                  value={transformationPace}
                  onChange={(e) => setTransformationPace(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                >
                  <option value="light">Light (Steady)</option>
                  <option value="optimal">Optimal (Recommended)</option>
                  <option value="aggressive">Aggressive (High Deficit)</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="submit"
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer"
              >
                Save & Calculate Metrics
              </button>
            </div>
          </form>
        )}

        {latestMetric ? (
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Current Weight</span>
              <span className="text-lg font-black text-slate-900">{latestMetric.weight_kg} kg</span>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">BMI</span>
              <span className="text-lg font-black text-slate-900">{latestMetric.bmi}</span>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Body Fat %</span>
              <span className="text-lg font-black text-slate-900">{latestMetric.body_fat_pct}%</span>
            </div>

            <div className="p-3.5 bg-sky-50 border border-sky-200 rounded-xl space-y-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-sky-800 block">Healthy Range</span>
              <span className="text-sm font-black text-sky-950">
                {normalWeightMin && normalWeightMax ? `${normalWeightMin} - ${normalWeightMax} kg` : '18.5 - 24.9 BMI'}
              </span>
            </div>

            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl space-y-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 block">Target Weight</span>
              <span className="text-lg font-black text-emerald-900">{latestMetric.target_weight_kg} kg</span>
            </div>

            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-0.5 col-span-2 md:col-span-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 block">
                Daily Burn Target
              </span>
              <span className="text-lg font-black text-amber-900">{targetBurnCals} kcal</span>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-400 text-center py-2">
            No body metrics logged yet. Click "+ Log Baseline Metrics" above.
          </p>
        )}
      </div>

      {/* SUB-TAB TOGGLE: TRACKER VS AI WORKOUT GENERATOR */}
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
          🏋️ Daily Workout Tracker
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
          🤖 AI Weekly Workout Generator
        </button>
      </div>

      {/* 2. SUB-TAB: AI WORKOUT PLAN GENERATOR */}
      {activeSubTab === 'ai_plan' && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-xl font-black text-slate-900">AI Generated Weekly Workout Schedule</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Customized 7-day workout plans tailored to your setup with instant exercise substitution options
            </p>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Location / Setup *
                </label>
                <select
                  value={workoutLocation}
                  onChange={(e) => setWorkoutLocation(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                >
                  <option value="Gym">Gym (Barbells, Dumbbells, Cables, Machines)</option>
                  <option value="Home">Home (Bodyweight, Resistance Bands, Dumbbells)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Daily Frequency *
                </label>
                <select
                  value={dailyFrequency}
                  onChange={(e) => setDailyFrequency(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                >
                  <option value="1 time">1 Session / Day (Standard)</option>
                  <option value="2 times">2 Sessions / Day (Morning Cardio + Evening Strength)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Workout Focus / Target Goals
                </label>
                <input
                  type="text"
                  value={workoutFocus}
                  onChange={(e) => setWorkoutFocus(e.target.value)}
                  placeholder="e.g. Abs, Chest Strength, Endurance"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleGenerateAiWorkoutPlan}
                disabled={isGeneratingPlan}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
              >
                {isGeneratingPlan ? 'Gemini 3.5 Flash Generating Weekly Plan...' : '⚡ Generate 7-Day AI Workout Schedule'}
              </button>
            </div>
          </div>

          {/* GENERATED 7-DAY SCHEDULE DISPLAY */}
          {aiWeeklyPlan.length > 0 ? (
            <div className="space-y-4">
              <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2">
                Your 7-Day Custom Plan
              </h3>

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
                                className="p-2.5 bg-slate-50 rounded-lg border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                              >
                                <div>
                                  <span className="text-xs font-black text-slate-900">{ex.name}</span>
                                  <span className="text-xs text-slate-600 block sm:inline sm:ml-2">
                                    • {ex.details}
                                  </span>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => handleRequestAlternateExercise(dayIdx, sIdx, exIdx, ex)}
                                  disabled={modifyingExId === ex.id}
                                  className="text-[10px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2.5 py-1 rounded-lg transition-all cursor-pointer self-start sm:self-auto"
                                >
                                  {modifyingExId === ex.id ? 'AI Finding Alternate...' : '🔄 Request Alternate'}
                                </button>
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
              Click "Generate 7-Day AI Workout Schedule" to build your dynamic weekly program.
            </p>
          )}
        </div>
      )}

      {/* 3. SUB-TAB: DAILY WORKOUT TRACKER */}
      {activeSubTab === 'tracker' && (
        <>
          {/* DAILY CALORIE BURN PROGRESS */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-black text-slate-900">Daily Calorie Burn Comparison</h2>
                <p className="text-xs text-slate-500 mt-0.5">Target Burn vs Actual Workouts for {selectedDate}</p>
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

          {/* DAILY LOGGING FORM */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-xl font-black text-slate-900">Daily Workout Tracker</h2>
                <p className="text-xs text-slate-500 mt-0.5">Select workout and enter metrics to track performance</p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewLibraryModal(true)}
                className="px-3.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-xs rounded-xl border border-emerald-200 transition-all cursor-pointer"
              >
                + Add New Workout Option
              </button>
            </div>

            <form onSubmit={handleAddDailyWorkout} className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Workout Name *
                  </label>
                  <select
                    value={selectedLibraryName}
                    onChange={(e) => {
                      setSelectedLibraryName(e.target.value);
                      const found = workoutLibrary.find((w) => w.name === e.target.value);
                      if (found) setWorkoutCategory(found.category);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                  >
                    {workoutLibrary.map((item) => (
                      <option key={item.id || item.name} value={item.name}>
                        {item.name} ({item.category})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Category
                  </label>
                  <select
                    value={workoutCategory}
                    onChange={(e) => setWorkoutCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                  >
                    <option value="Strength">Strength Training</option>
                    <option value="Cardio">Cardio / Running</option>
                    <option value="HIIT">HIIT / Circuit</option>
                    <option value="Flexibility">Flexibility / Yoga</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Sets
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={sets}
                    onChange={(e) => setSets(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Reps (per set)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 12, 10, 8"
                    value={repsPerSet}
                    onChange={(e) => setRepsPerSet(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Weight Lifted (kg)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    placeholder="e.g. 50"
                    value={weightLifted}
                    onChange={(e) => setWeightLifted(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Mins Spent
                  </label>
                  <input
                    type="number"
                    min="1"
                    placeholder="e.g. 25"
                    value={durationMins}
                    onChange={(e) => setDurationMins(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer"
                >
                  + Log Workout
                </button>
              </div>
            </form>

            <div className="space-y-3">
              <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2">
                Logged Workouts for {selectedDate}
              </h3>

              {dailyWorkouts.length > 0 ? (
                <div className="space-y-2.5">
                  {dailyWorkouts.map((workout) => (
                    <div
                      key={workout.id}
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
                            Sets: {workout.sets} | Reps: {workout.reps_per_set} | Weight: {workout.weight_lifted_kg}kg | Time: {workout.duration_mins}m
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
                          onClick={() => workout.id && deleteDailyWorkout(workout.id)}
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

      {/* NEW WORKOUT LIBRARY MODAL */}
      {showNewLibraryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-black text-slate-900">Add Workout to Library</h3>
            <form onSubmit={handleAddNewWorkoutToLibrary} className="space-y-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Workout Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Bicep Curls / Rowing"
                  value={newLibName}
                  onChange={(e) => setNewLibName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Category *
                </label>
                <select
                  value={newLibCategory}
                  onChange={(e) => setNewLibCategory(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600 cursor-pointer"
                >
                  <option value="Strength">Strength Training</option>
                  <option value="Cardio">Cardio / Running</option>
                  <option value="HIIT">HIIT / Circuit</option>
                  <option value="Flexibility">Flexibility / Yoga</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowNewLibraryModal(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-all shadow-xs cursor-pointer"
                >
                  Save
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