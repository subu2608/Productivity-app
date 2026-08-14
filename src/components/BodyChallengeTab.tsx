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
  reps: number;
  weight_kg: number;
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

  // 1. Body Metrics State
  const [latestMetric, setLatestMetric] = useState<BodyMetricRecord | null>(null);
  const [metricHistory, setMetricHistory] = useState<BodyMetricRecord[]>([]);
  const [showHistoryExpansion, setShowHistoryExpansion] = useState<boolean>(false);
  const [metricLogDate, setMetricLogDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [heightCm, setHeightCm] = useState<string>('175');
  const [weightKg, setWeightKg] = useState<string>('80');
  const [targetWeightCustom, setTargetWeightCustom] = useState<string>('72');
  const [dob, setDob] = useState<string>('1998-01-01');
  const [transformationPace, setTransformationPace] = useState<'light' | 'optimal' | 'aggressive'>('optimal');
  const [showMetricForm, setShowMetricForm] = useState<boolean>(false);

  // Healthy Ranges
  const [normalWeightMin, setNormalWeightMin] = useState<number>(0);
  const [normalWeightMax, setNormalWeightMax] = useState<number>(0);

  // 2. Multi-Set State for Weight Lifted
  const [setRows, setSetRows] = useState<SetRow[]>([
    { set_number: 1, reps: 12, weight_kg: 40 },
    { set_number: 2, reps: 10, weight_kg: 45 },
    { set_number: 3, reps: 8, weight_kg: 50 },
  ]);

  // 3. AI Generated Weekly Schedule State with Date Range (From - To)
  const [activeSubTab, setActiveSubTab] = useState<'tracker' | 'ai_plan'>('tracker');
  const [planFromDate, setPlanFromDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [planToDate, setPlanToDate] = useState<string>(
    new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
  );
  const [workoutLocation, setWorkoutLocation] = useState<'Gym' | 'Home'>('Gym');
  const [dailyFrequency, setDailyFrequency] = useState<'1 time' | '2 times'>('1 time');
  const [workoutFocus, setWorkoutFocus] = useState<string>('Hypertrophy & Fat Loss');
  const [isGeneratingPlan, setIsGeneratingPlan] = useState<boolean>(false);
  const [aiWeeklyPlan, setAiWeeklyPlan] = useState<GeneratedDayPlan[]>([]);
  const [modifyingExId, setModifyingExId] = useState<string | null>(null);

  // 4. Daily Compulsory Workout Protocol State
  const [compulsoryWorkouts, setCompulsoryWorkouts] = useState<CompulsoryWorkoutItem[]>([]);
  const [completedCompulsoryIds, setCompletedCompulsoryIds] = useState<Set<string>>(new Set());
  const [showAddCompulsoryModal, setShowAddCompulsoryModal] = useState<boolean>(false);
  const [newCompulsoryName, setNewCompulsoryName] = useState<string>('');
  const [newCompulsoryCategory, setNewCompulsoryCategory] = useState<string>('Strength');
  const [newCompulsoryDetails, setNewCompulsoryDetails] = useState<string>('50 Reps');
  const [isCalculatingBurn, setIsCalculatingBurn] = useState<boolean>(false);

  // Workout Library & Daily Workouts
  const [workoutLibrary, setWorkoutLibrary] = useState<WorkoutLibraryItem[]>([]);
  const [showNewLibraryModal, setShowNewLibraryModal] = useState<boolean>(false);
  const [newLibName, setNewLibName] = useState<string>('');
  const [newLibCategory, setNewLibCategory] = useState<string>('Strength');

  const [dailyWorkouts, setDailyWorkouts] = useState<DailyWorkoutItem[]>([]);
  const [targetBurnCals, setTargetBurnCals] = useState<number>(550);
  const [selectedLibraryName, setSelectedLibraryName] = useState<string>('');
  const [workoutCategory, setWorkoutCategory] = useState<string>('Strength');
  const [durationMins, setDurationMins] = useState<string>('20');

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
    fetchCompulsoryWorkouts(selectedDate);
    fetchDailyCalorieTarget(selectedDate);
  }, [selectedDate, userId]);

  const loadCachedWeeklyPlan = () => {
    const cached = localStorage.getItem(`zeno_ai_plan_${userId}`);
    if (cached) {
      try {
        setAiWeeklyPlan(JSON.parse(cached));
      } catch (e) {}
    }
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
        { user_id: userId, name: 'Deadlift', category: 'Strength' },
        { user_id: userId, name: 'Treadmill Run', category: 'Cardio' },
        { user_id: userId, name: 'Burpee HIIT', category: 'HIIT' },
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
      setTargetWeightCustom(String(data.target_weight_kg || 70));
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

  // DAILY COMPULSORY WORKOUT PROTOCOL FETCH & SYNC
  const fetchCompulsoryWorkouts = async (dateStr: string) => {
    const { data: items } = await supabase
      .from('compulsory_workout_items')
      .select('*')
      .eq('user_id', userId);

    const activeList = items || [];
    setCompulsoryWorkouts(activeList);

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

  // TICK/UNTICK COMPULSORY ITEM: AUTO-LOGS CALORIES & UPDATES LOGGED INTAKE
  const toggleCompulsoryWorkout = async (item: CompulsoryWorkoutItem) => {
    const isDone = completedCompulsoryIds.has(item.id);
    const updatedSet = new Set(completedCompulsoryIds);
    const autoLogName = `📌 ${item.workout_name} (${item.target_details})`;

    if (isDone) {
      updatedSet.delete(item.id);
      setDailyWorkouts((prev) => prev.filter((w) => w.workout_name !== autoLogName));

      await supabase
        .from('compulsory_workout_logs')
        .delete()
        .eq('user_id', userId)
        .eq('item_id', item.id)
        .eq('log_date', selectedDate);

      await supabase
        .from('daily_workout_logs')
        .delete()
        .eq('user_id', userId)
        .eq('log_date', selectedDate)
        .eq('workout_name', autoLogName);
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

      await supabase.from('compulsory_workout_logs').upsert({
        user_id: userId,
        item_id: item.id,
        log_date: selectedDate,
        is_completed: true,
      });

      await supabase.from('daily_workout_logs').insert({
        user_id: userId,
        ...payload,
      });
    }

    setCompletedCompulsoryIds(updatedSet);
    await fetchDailyWorkouts(selectedDate);
  };

  // ADD COMPULSORY WORKOUT WITH GEMINI AI MODERATE CALORIE BURN ESTIMATION
  const handleAddCompulsoryWorkoutItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCompulsoryName.trim()) return;

    setIsCalculatingBurn(true);

    const userW = latestMetric?.weight_kg || 75;
    let estimatedBurn = 80;

    try {
      const apiKey = getApiKey();
      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Estimate the realistic, moderate calorie burn for a daily workout task:
- Exercise/Movement: "${newCompulsoryName.trim()}"
- Target Volume/Reps: "${newCompulsoryDetails.trim()}"
- Category: "${newCompulsoryCategory}"
- User Body Weight: ${userW} kg
- Note: The user completes these sets/reps intermittently throughout the day with rest periods (non-continuous pacing). Provide a realistic, moderate total calorie burn integer estimate.

Return ONLY JSON:
{"calories_burned": integer}`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-flash',
          contents: prompt,
        })
      );

      let cleanText = response.text || '';
      cleanText = cleanText.replace(/```json/g, '').replace(/```/g, '').trim();

      const jsonMatch = cleanText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        estimatedBurn = parseInt(parsed.calories_burned, 10) || 80;
      }
    } catch (err) {
      console.error('AI Compulsory Workout burn estimation fallback:', err);
      estimatedBurn = newCompulsoryCategory === 'Cardio' ? 120 : 75;
    }

    const payload = {
      user_id: userId,
      workout_name: newCompulsoryName.trim(),
      category: newCompulsoryCategory,
      target_details: newCompulsoryDetails.trim(),
      calories_burned: estimatedBurn,
    };

    const { data } = await supabase
      .from('compulsory_workout_items')
      .insert(payload)
      .select()
      .single();

    if (data) {
      setCompulsoryWorkouts([...compulsoryWorkouts, data]);
    }

    setNewCompulsoryName('');
    setNewCompulsoryDetails('50 Reps');
    setIsCalculatingBurn(false);
    setShowAddCompulsoryModal(false);
  };

  const handleDeleteCompulsoryWorkout = async (id: string) => {
    await supabase.from('compulsory_workout_items').delete().eq('id', id);
    fetchCompulsoryWorkouts(selectedDate);
  };

  // SAVE BASELINE WITH USER'S LOG DATE & CUSTOM TARGET WEIGHT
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

    const { error } = await supabase
      .from('body_metrics')
      .upsert(payload, { onConflict: 'user_id,log_date' });

    if (!error) {
      setShowMetricForm(false);
      setTargetBurnCals(targetBurnVal);
      fetchLatestBodyMetrics();
      fetchMetricHistory();
    }
  };

  const deleteMetricRecord = async (id: string) => {
    if (!window.confirm('Delete this baseline metric log?')) return;
    await supabase.from('body_metrics').delete().eq('id', id);
    fetchLatestBodyMetrics();
    fetchMetricHistory();
  };

  // MULTI-SET ROW HANDLERS
  const handleAddSetRow = () => {
    const nextSetNumber = setRows.length + 1;
    const lastRow = setRows[setRows.length - 1] || { reps: 10, weight_kg: 40 };
    setSetRows([...setRows, { set_number: nextSetNumber, reps: lastRow.reps, weight_kg: lastRow.weight_kg }]);
  };

  const handleRemoveSetRow = (index: number) => {
    if (setRows.length <= 1) return;
    const updated = setRows.filter((_, idx) => idx !== index).map((row, idx) => ({
      ...row,
      set_number: idx + 1,
    }));
    setSetRows(updated);
  };

  const handleUpdateSetRow = (index: number, field: 'reps' | 'weight_kg', value: number) => {
    const updated = [...setRows];
    updated[index][field] = value;
    setSetRows(updated);
  };

  // LOG MULTI-SET WORKOUT INTAKE
  const handleAddDailyWorkout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLibraryName) return;

    const userW = latestMetric?.weight_kg || 75;
    const duration = parseInt(durationMins, 10) || 15;

    let metMultiplier = 5.0;
    if (workoutCategory === 'Cardio') metMultiplier = 8.0;
    else if (workoutCategory === 'HIIT') metMultiplier = 9.5;
    else if (workoutCategory === 'Flexibility') metMultiplier = 3.0;

    const calculatedCals = Math.round(metMultiplier * userW * (duration / 60));

    const setsBreakdownStr = setRows
      .map((s) => `S${s.set_number}: ${s.reps}r@${s.weight_kg}kg`)
      .join(' | ');

    const maxWeight = Math.max(...setRows.map((s) => s.weight_kg), 0);

    const payload = {
      user_id: userId,
      log_date: selectedDate,
      workout_name: selectedLibraryName,
      category: workoutCategory,
      sets: setRows.length,
      reps_per_set: setsBreakdownStr,
      weight_lifted_kg: maxWeight,
      duration_mins: duration,
      calories_burned: calculatedCals,
      is_completed: true,
    };

    const { error } = await supabase.from('daily_workout_logs').insert(payload);

    if (!error) {
      fetchDailyWorkouts(selectedDate);
    }
  };

  // AI WORKOUT PLAN GENERATOR (CUSTOM DATE RANGE FROM - TO)
  const handleGenerateAiWorkoutPlan = async () => {
    setIsGeneratingPlan(true);

    try {
      const apiKey = getApiKey();
      if (!apiKey) {
        alert('API Key Missing: Please add GEMINI_API_KEY to your .env file.');
        setIsGeneratingPlan(false);
        return;
      }

      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Generate a structured workout schedule for the specific date window: ${planFromDate} to ${planToDate}.
      User Parameters:
      - Current Weight: ${weightKg || '75'} kg, Height: ${heightCm || '175'} cm
      - Target Weight: ${targetWeightCustom || '70'} kg
      - Setup Location: ${workoutLocation}
      - Daily Frequency: ${dailyFrequency}
      - Workout Focus Goal: ${workoutFocus}

      Return ONLY a JSON array of day objects:
      [
        {
          "day_name": "Day 1 (${planFromDate})",
          "focus": "Chest, Triceps & Core",
          "sessions": [
            {
              "session_type": "${dailyFrequency === '2 times' ? 'Morning Session' : 'Main Workout'}",
              "exercises": [
                { "id": "ex1", "name": "Bench Press", "details": "4 sets x 10 reps @ 50kg" },
                { "id": "ex2", "name": "Incline Dumbbell Press", "details": "3 sets x 12 reps" }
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
        localStorage.setItem(`zeno_ai_plan_${userId}`, JSON.stringify(parsedPlan));
      }
    } catch (err) {
      console.error('AI plan error:', err);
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
      Provide 1 alternative exercise targeting similar muscle groups.
      Return ONLY JSON: { "name": "Alternative Name", "details": "Sets and reps" }`;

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

      {/* 1, 4, 5, 6. BASELINE METRICS, HEALTHY TARGET RANGES & EXPANDABLE LOG HISTORY */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-xl font-black text-slate-900">Baseline Body Metrics & Targets</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Set custom target weight, view healthy ranges, and log weight entries over time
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

        {/* LOG BASELINE ENTRY FORM WITH SPECIFIC LOG DATE & CUSTOM TARGET WEIGHT */}
        {showMetricForm && (
          <form onSubmit={handleSaveBodyMetrics} className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <span className="text-xs font-black uppercase tracking-wider text-slate-700">Record Baseline Entry</span>
              <span className="text-[11px] font-bold text-slate-500">Includes physiological calorie burn calculation</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Log Date *
                </label>
                <input
                  type="date"
                  required
                  value={metricLogDate}
                  onChange={(e) => setMetricLogDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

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
                  Current Weight (kg) *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  required
                  placeholder="e.g. 85.0"
                  value={weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Custom Target Weight (kg) *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  required
                  placeholder="e.g. 72.0"
                  value={targetWeightCustom}
                  onChange={(e) => setTargetWeightCustom(e.target.value)}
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
                  <option value="light">Light (Active Burn ~400 kcal)</option>
                  <option value="optimal">Optimal (Active Burn ~550 kcal)</option>
                  <option value="aggressive">Aggressive (Active Burn ~750 kcal)</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer"
              >
                Save & Calculate Baseline
              </button>
            </div>
          </form>
        )}

        {/* 6. HEALTHY RANGE TARGET DISPLAY MATRIX */}
        {latestMetric ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Current Weight</span>
              <span className="text-lg font-black text-slate-900">{latestMetric.weight_kg} kg</span>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">BMI & Target</span>
              <span className="text-lg font-black text-slate-900">{latestMetric.bmi}</span>
              <span className="text-[10px] font-bold text-sky-700 block">Target: 18.5 - 24.9</span>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Body Fat % & Target</span>
              <span className="text-lg font-black text-slate-900">{latestMetric.body_fat_pct}%</span>
              <span className="text-[10px] font-bold text-emerald-700 block">Ideal: 10% - 20%</span>
            </div>

            <div className="p-3.5 bg-sky-50 border border-sky-200 rounded-xl space-y-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-sky-800 block">Healthy Weight Range</span>
              <span className="text-sm font-black text-sky-950">
                {normalWeightMin && normalWeightMax ? `${normalWeightMin} - ${normalWeightMax} kg` : '18.5 - 24.9 BMI'}
              </span>
            </div>

            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl space-y-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 block">Your Target Weight</span>
              <span className="text-lg font-black text-emerald-900">{latestMetric.target_weight_kg} kg</span>
            </div>

            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-0.5 col-span-2 sm:col-span-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 block">Daily Burn Target</span>
              <span className="text-lg font-black text-amber-900">{targetBurnCals} kcal</span>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-400 text-center py-2">
            No body metrics logged yet. Click "+ Log Baseline Metrics" above.
          </p>
        )}

        {/* 1. EXPANDABLE HISTORICAL LOGS ACCORDION */}
        {showHistoryExpansion && (
          <div className="pt-3 border-t border-slate-200 space-y-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
              📊 Baseline Weight & Metric Log History
            </h3>

            {metricHistory.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border border-slate-200 rounded-xl overflow-hidden">
                  <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px]">
                    <tr>
                      <th className="p-2.5">Date</th>
                      <th className="p-2.5">Weight</th>
                      <th className="p-2.5">BMI</th>
                      <th className="p-2.5">Body Fat %</th>
                      <th className="p-2.5">Target Weight</th>
                      <th className="p-2.5">Burn Target</th>
                      <th className="p-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {metricHistory.map((m) => (
                      <tr key={m.id || m.log_date} className="hover:bg-slate-50">
                        <td className="p-2.5 font-bold text-slate-900">{m.log_date}</td>
                        <td className="p-2.5 text-slate-800 font-black">{m.weight_kg} kg</td>
                        <td className="p-2.5 text-slate-700">{m.bmi}</td>
                        <td className="p-2.5 text-slate-700">{m.body_fat_pct}%</td>
                        <td className="p-2.5 text-emerald-800 font-bold">{m.target_weight_kg} kg</td>
                        <td className="p-2.5 text-amber-800 font-bold">{m.target_calorie_burn} kcal</td>
                        <td className="p-2.5 text-right">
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

      {/* 7. DAILY COMPULSORY WORKOUT PROTOCOL CHECKLIST */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
              <span>📌</span>
              <span>Daily Compulsory Workout Protocol</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Non-negotiable daily movement habits ({completedCompulsoryIds.size} / {compulsoryWorkouts.length} Completed for {selectedDate})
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
          🏋️ Multi-Set Workout Tracker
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
          🤖 AI Schedule Generator (Custom Date Range)
        </button>
      </div>

      {/* 3. SUB-TAB: AI WORKOUT PLAN GENERATOR (WITH FROM-TO DATE WINDOW) */}
      {activeSubTab === 'ai_plan' && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-xl font-black text-slate-900">AI Workout Schedule Generator</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Generate custom workout plans covering your exact selected date window
            </p>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Schedule Start Date (From) *
                </label>
                <input
                  type="date"
                  required
                  value={planFromDate}
                  onChange={(e) => setPlanFromDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Schedule End Date (To) *
                </label>
                <input
                  type="date"
                  required
                  value={planToDate}
                  onChange={(e) => setPlanToDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Location / Setup *
                </label>
                <select
                  value={workoutLocation}
                  onChange={(e) => setWorkoutLocation(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                >
                  <option value="Gym">Gym (Barbells, Dumbbells, Machines)</option>
                  <option value="Home">Home (Bodyweight, Bands, Dumbbells)</option>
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
                  <option value="2 times">2 Sessions / Day (Cardio + Strength)</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Workout Focus / Specific Goals
                </label>
                <input
                  type="text"
                  value={workoutFocus}
                  onChange={(e) => setWorkoutFocus(e.target.value)}
                  placeholder="e.g. Hypertrophy, Strength, Core Endurance"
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
                {isGeneratingPlan ? 'Gemini 3.5 Generating Schedule...' : '⚡ Generate Schedule for Date Window'}
              </button>
            </div>
          </div>

          {/* GENERATED SCHEDULE DISPLAY */}
          {aiWeeklyPlan.length > 0 ? (
            <div className="space-y-4">
              <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2">
                Active Workout Schedule ({planFromDate} → {planToDate})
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
                                  {modifyingExId === ex.id ? 'Finding Alternate...' : '🔄 Request Alternate'}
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
              Choose your date window and click "Generate Schedule" to create your tailored workout routine.
            </p>
          )}
        </div>
      )}

      {/* 2. SUB-TAB: MULTI-SET DAILY WORKOUT TRACKER */}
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

          {/* MULTI-SET LOGGING FORM */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-xl font-black text-slate-900">Multi-Set Workout Logger</h2>
                <p className="text-xs text-slate-500 mt-0.5">Record individual sets with different reps and weights lifted</p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewLibraryModal(true)}
                className="px-3.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-xs rounded-xl border border-emerald-200 transition-all cursor-pointer"
              >
                + Add Workout Library Option
              </button>
            </div>

            <form onSubmit={handleAddDailyWorkout} className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Exercise / Workout *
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
                    Total Time Spent (Mins)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={durationMins}
                    onChange={(e) => setDurationMins(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                  />
                </div>
              </div>

              {/* DYNAMIC SETS TABLE */}
              <div className="space-y-2 pt-2 border-t border-slate-200">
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
                    <div key={idx} className="flex items-center gap-2 p-2 bg-white rounded-xl border border-slate-200">
                      <span className="text-xs font-black text-slate-700 w-14">Set {set.set_number}</span>

                      <div className="flex-1 flex items-center gap-2">
                        <div className="flex-1">
                          <label className="block text-[9px] font-bold text-slate-400 uppercase">Reps</label>
                          <input
                            type="number"
                            step="any"
                            min="1"
                            value={set.reps}
                            onChange={(e) => handleUpdateSetRow(idx, 'reps', parseInt(e.target.value, 10) || 0)}
                            className="w-full px-2.5 py-1 text-xs font-bold border border-slate-300 rounded-lg outline-none focus:border-emerald-600"
                          />
                        </div>

                        <div className="flex-1">
                          <label className="block text-[9px] font-bold text-slate-400 uppercase">Weight Lifted (kg)</label>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={set.weight_kg}
                            onChange={(e) => handleUpdateSetRow(idx, 'weight_kg', parseFloat(e.target.value) || 0)}
                            className="w-full px-2.5 py-1 text-xs font-bold border border-slate-300 rounded-lg outline-none focus:border-emerald-600"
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

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer"
                >
                  + Log Multi-Set Workout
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

      {/* MODAL 1: ADD COMPULSORY WORKOUT PROTOCOL (WITH AI MODERATE BURN ESTIMATION) */}
      {showAddCompulsoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4">
            <div className="border-b border-slate-100 pb-2">
              <h3 className="text-lg font-black text-slate-900">
                Add Daily Compulsory Protocol
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Gemini AI calculates moderate calorie burn based on your body weight and non-continuous pacing.
              </p>
            </div>

            <form onSubmit={handleAddCompulsoryWorkoutItem} className="space-y-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Movement / Workout Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 50 Pushups / 10,000 Steps / Pullup Protocol"
                  value={newCompulsoryName}
                  onChange={(e) => setNewCompulsoryName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Category *
                  </label>
                  <select
                    value={newCompulsoryCategory}
                    onChange={(e) => setNewCompulsoryCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                  >
                    <option value="Strength">Strength</option>
                    <option value="Cardio">Cardio</option>
                    <option value="HIIT">HIIT</option>
                    <option value="Flexibility">Flexibility</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Target Reps / Details *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 50 Reps / 30 Mins"
                    value={newCompulsoryDetails}
                    onChange={(e) => setNewCompulsoryDetails(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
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
                  {isCalculatingBurn ? 'AI Estimating Burn...' : '⚡ Calculate Burn & Save Protocol'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: ADD WORKOUT LIBRARY ITEM */}
      {showNewLibraryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-black text-slate-900 border-b border-slate-100 pb-2">
              Add Exercise to Library
            </h3>
            <form onSubmit={handleAddNewWorkoutToLibrary} className="space-y-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Workout Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Incline Dumbbell Curl / Cable Row"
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
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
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
                  Save to Library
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