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

export function BodyChallengeTab({ userId }: { userId: string }) {
  const [selectedDate, setSelectedDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );

  // Body Metrics State
  const [latestMetric, setLatestMetric] = useState<BodyMetricRecord | null>(null);
  const [metricHistory, setMetricHistory] = useState<BodyMetricRecord[]>([]);
  const [heightCm, setHeightCm] = useState<string>('');
  const [weightKg, setWeightKg] = useState<string>('');
  const [dob, setDob] = useState<string>('');
  const [showMetricForm, setShowMetricForm] = useState<boolean>(false);
  const [isCalculatingMetrics, setIsCalculatingMetrics] = useState<boolean>(false);

  // Workout Library (Dropdown Items)
  const [workoutLibrary, setWorkoutLibrary] = useState<WorkoutLibraryItem[]>([]);
  const [showNewLibraryModal, setShowNewLibraryModal] = useState<boolean>(false);
  const [newLibName, setNewLibName] = useState<string>('');
  const [newLibCategory, setNewLibCategory] = useState<string>('Strength');

  // Daily Workouts & Targets
  const [dailyWorkouts, setDailyWorkouts] = useState<DailyWorkoutItem[]>([]);
  const [targetBurnCals, setTargetBurnCals] = useState<number>(500);

  // Workout Log Form State
  const [selectedLibraryName, setSelectedLibraryName] = useState<string>('');
  const [workoutCategory, setWorkoutCategory] = useState<string>('Strength');
  const [sets, setSets] = useState<string>('3');
  const [repsPerSet, setRepsPerSet] = useState<string>('12');
  const [weightLifted, setWeightLifted] = useState<string>('0');
  const [durationMins, setDurationMins] = useState<string>('15');
  const [isCalculatingCals, setIsCalculatingCals] = useState<boolean>(false);

  useEffect(() => {
    fetchWorkoutLibrary();
    fetchLatestBodyMetrics();
    fetchMetricHistory();
  }, [userId]);

  useEffect(() => {
    fetchDailyWorkouts(selectedDate);
    fetchDailyCalorieTarget(selectedDate);
  }, [selectedDate, userId]);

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

  // ISSUE 1 & 2 FIXED: Save Metrics & Use Gemini AI to compute targets, BMI, Body Fat %, Target Weight & Target Calories
  const handleSaveBodyMetrics = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!heightCm || !weightKg || !dob) return;

    setIsCalculatingMetrics(true);

    let calculatedData = {
      bmi: 22.5,
      body_fat_pct: 18.0,
      target_weight_kg: parseFloat(weightKg),
      target_calorie_burn: 500,
    };

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const prompt = `Given a user with Height: ${heightCm} cm, Current Weight: ${weightKg} kg, and Date of Birth: ${dob}, calculate their exact BMI, estimated Body Fat %, ideal Target Weight (kg) for health, and recommended Daily Calorie Burn Target (kcal) for fitness progress. Return ONLY a valid JSON object with keys: bmi (number), body_fat_pct (number), target_weight_kg (number), target_calorie_burn (number).`;

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
      });

      const text = response.text?.trim() || '';
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        calculatedData = {
          bmi: parseFloat(parsed.bmi) || 22.0,
          body_fat_pct: parseFloat(parsed.body_fat_pct) || 18.0,
          target_weight_kg: parseFloat(parsed.target_weight_kg) || parseFloat(weightKg),
          target_calorie_burn: parseInt(parsed.target_calorie_burn, 10) || 500,
        };
      }
    } catch (err) {
      console.error('AI calculation fallback used:', err);
      const hM = parseFloat(heightCm) / 100;
      const w = parseFloat(weightKg);
      calculatedData.bmi = parseFloat((w / (hM * hM)).toFixed(1));
      calculatedData.target_weight_kg = parseFloat((22 * hM * hM).toFixed(1));
    }

    const payload = {
      user_id: userId,
      log_date: selectedDate,
      height_cm: parseFloat(heightCm),
      weight_kg: parseFloat(weightKg),
      dob: dob,
      bmi: calculatedData.bmi,
      body_fat_pct: calculatedData.body_fat_pct,
      target_weight_kg: calculatedData.target_weight_kg,
      target_calorie_burn: calculatedData.target_calorie_burn,
    };

    const { error } = await supabase
      .from('body_metrics')
      .upsert(payload, { onConflict: 'user_id,log_date' });

    setIsCalculatingMetrics(false);

    if (error) {
      alert(`Error saving metrics: ${error.message}`);
    } else {
      setShowMetricForm(false);
      setTargetBurnCals(calculatedData.target_calorie_burn);
      fetchLatestBodyMetrics();
      fetchMetricHistory();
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

  // ISSUE 3 FIXED: Use Gemini AI to calculate calories burned based on workout details entered
  const handleAddDailyWorkout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLibraryName) return;

    setIsCalculatingCals(true);

    let calculatedCals = 150;
    const userW = latestMetric?.weight_kg || 75;

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const prompt = `Calculate the total calories burned for a workout with the following details:
      - Workout Name: ${selectedLibraryName}
      - Category: ${workoutCategory}
      - Sets: ${sets}
      - Reps per Set: ${repsPerSet}
      - Weight Lifted: ${weightLifted} kg
      - Duration: ${durationMins} minutes
      - User Body Weight: ${userW} kg
      Return ONLY a single integer number representing total calories burned (kcal).`;

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
      });

      const text = response.text?.trim() || '';
      const match = text.match(/\d+/);
      if (match) {
        calculatedCals = parseInt(match[0], 10);
      }
    } catch (err) {
      console.error('AI calorie estimation fallback used:', err);
      calculatedCals = parseInt(durationMins, 10) * 7;
    }

    const payload = {
      user_id: userId,
      log_date: selectedDate,
      workout_name: selectedLibraryName,
      category: workoutCategory,
      sets: parseInt(sets, 10) || 1,
      reps_per_set: repsPerSet,
      weight_lifted_kg: parseFloat(weightLifted) || 0,
      duration_mins: parseInt(durationMins, 10) || 15,
      calories_burned: calculatedCals,
      is_completed: true,
    };

    const { error } = await supabase.from('daily_workout_logs').insert(payload);
    setIsCalculatingCals(false);

    if (!error) {
      fetchDailyWorkouts(selectedDate);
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

      {/* 1. WEEKLY BODY METRICS & AI TARGET CALCULATOR */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-xl font-black text-slate-900">Weekly Body Metrics & AI Targets</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Gemini AI calculates BMI, Body Fat %, Target Weight, and Calorie Burn Targets automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowMetricForm(!showMetricForm)}
            className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition-all cursor-pointer"
          >
            {showMetricForm ? 'Close Form' : '+ Log Weekly Metrics'}
          </button>
        </div>

        {showMetricForm && (
          <form onSubmit={handleSaveBodyMetrics} className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-700">Update Baseline Details</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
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
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="submit"
                disabled={isCalculatingMetrics}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
              >
                {isCalculatingMetrics ? 'AI Calculating Targets...' : 'Save & Calculate with AI'}
              </button>
            </div>
          </form>
        )}

        {latestMetric ? (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Current Weight</span>
              <span className="text-xl font-black text-slate-900">{latestMetric.weight_kg} kg</span>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">AI BMI</span>
              <span className="text-xl font-black text-slate-900">{latestMetric.bmi}</span>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">AI Body Fat %</span>
              <span className="text-xl font-black text-slate-900">{latestMetric.body_fat_pct}%</span>
            </div>

            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl space-y-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 block">🎯 AI Target Weight</span>
              <span className="text-xl font-black text-emerald-900">{latestMetric.target_weight_kg} kg</span>
            </div>

            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-0.5 col-span-2 md:col-span-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 block">🔥 AI Target Burn</span>
              <span className="text-xl font-black text-amber-900">{targetBurnCals} kcal</span>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-400 text-center py-2">
            No body metrics logged yet. Click "+ Log Weekly Metrics" above.
          </p>
        )}
      </div>

      {/* WEEKLY BASELINE HISTORY TABLE */}
        {metricHistory.length > 0 && (
          <div className="pt-3 border-t border-slate-100">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-600 mb-2">📜 Weekly Baseline History</h3>
            <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
              {metricHistory.map((rec) => (
                <div key={rec.id || rec.log_date} className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between text-xs font-medium">
                  <span className="font-bold text-slate-900">{rec.log_date}</span>
                  <span className="text-slate-700">{rec.weight_kg} kg</span>
                  <span className="text-slate-600">BMI: {rec.bmi}</span>
                  <span className="text-slate-600">Body Fat: {rec.body_fat_pct}%</span>
                  <span className="text-emerald-800 font-bold">Target: {rec.target_weight_kg} kg</span>
                </div>
              ))}
            </div>
          </div>
        )}

      {/* 2. CALORIE BURN COMPARISON ENGINE */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-lg font-black text-slate-900">Daily Calorie Burn Comparison</h2>
            <p className="text-xs text-slate-500 mt-0.5">AI Target Burn vs Actual Workouts for {selectedDate}</p>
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

      {/* 3. DAILY WORKOUT LOGGING & GEMINI AI CALORIE BURN */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
        
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-xl font-black text-slate-900">Daily Workout Tracker</h2>
            <p className="text-xs text-slate-500 mt-0.5">Select workout, enter metrics, and let Gemini AI compute calories burned</p>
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
              disabled={isCalculatingCals}
              className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
            >
              {isCalculatingCals ? 'Gemini AI Computing Calories...' : '+ Log Workout & Calculate Calories'}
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
                        🔥 AI Burn: {workout.calories_burned} kcal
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