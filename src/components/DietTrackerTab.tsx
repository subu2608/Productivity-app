import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { GoogleGenAI } from '@google/genai';

interface DietTargets {
  daily_calories: number;
  protein_grams: number;
  carbs_grams: number;
  fat_grams: number;
  fiber_grams: number;
}

interface FoodLogItem {
  id?: string;
  log_date: string;
  meal_slot: string;
  food_name: string;
  servings_count: number;
  weight_grams: number;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
}

const MEAL_SLOTS = [
  'Breakfast',
  'Morning Snacks',
  'Lunch',
  'Evening Snacks',
  'Preworkout Morning',
  'Post Workout Evening',
  'Dinner',
];

const DIET_AFFIRMATIONS = [
  "“Nourish your body with intention; discipline on your plate creates strength in your life.”",
  "“Every healthy meal is a vote for the person you want to become.”",
  "“Food is fuel, not comfort. Fuel your ambition today.”",
  "“Small daily nutrition choices build long-term transformational results.”",
  "“Consistency over perfection—stay true to your daily targets.”",
  "“Control your appetite, master your discipline, conquer your day.”",
  "“Respect your fitness goals enough to feed your body what it actually needs.”"
];

export function DietTrackerTab({ userId }: { userId: string }) {
  const [selectedDate, setSelectedDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );

  // Targets & Logs
  const [targets, setTargets] = useState<DietTargets>({
    daily_calories: 2000,
    protein_grams: 150,
    carbs_grams: 180,
    fat_grams: 60,
    fiber_grams: 30,
  });
  const [foodLogs, setFoodLogs] = useState<FoodLogItem[]>([]);
  const [isCalculatingTargets, setIsCalculatingTargets] = useState<boolean>(false);

  // Form State
  const [mealSlot, setMealSlot] = useState<string>('Breakfast');
  const [foodName, setFoodName] = useState<string>('');
  const [servingsCount, setServingsCount] = useState<string>('1');
  const [weightGrams, setWeightGrams] = useState<string>('150');
  const [isLoggingFood, setIsLoggingFood] = useState<boolean>(false);

  // Daily Quote Selection based on selected date
  const getDailyAffirmation = (dateStr: string) => {
    let hash = 0;
    for (let i = 0; i < dateStr.length; i++) {
      hash = dateStr.charCodeAt(i) + ((hash << 5) - hash);
    }
    const index = Math.abs(hash) % DIET_AFFIRMATIONS.length;
    return DIET_AFFIRMATIONS[index];
  };

  useEffect(() => {
    fetchDietTargets(selectedDate);
    fetchFoodLogs(selectedDate);
  }, [selectedDate, userId]);

  const fetchDietTargets = async (dateStr: string) => {
    const { data } = await supabase
      .from('diet_targets')
      .select('*')
      .eq('user_id', userId)
      .eq('log_date', dateStr)
      .maybeSingle();

    if (data) {
      setTargets({
        daily_calories: data.daily_calories,
        protein_grams: Number(data.protein_grams),
        carbs_grams: Number(data.carbs_grams),
        fat_grams: Number(data.fat_grams),
        fiber_grams: Number(data.fiber_grams),
      });
    } else {
      generateAiTargets(dateStr);
    }
  };

  const fetchFoodLogs = async (dateStr: string) => {
    const { data } = await supabase
      .from('food_logs')
      .select('*')
      .eq('user_id', userId)
      .eq('log_date', dateStr)
      .order('created_at', { ascending: true });

    if (data) setFoodLogs(data);
    else setFoodLogs([]);
  };

  const getApiKey = () => {
    return (
      (import.meta as any).env?.VITE_GEMINI_API_KEY ||
      (import.meta as any).env?.GEMINI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      ''
    );
  };

  const generateAiTargets = async (dateStr: string) => {
    setIsCalculatingTargets(true);

    const { data: bodyMetric } = await supabase
      .from('body_metrics')
      .select('weight_kg, height_cm, dob, target_weight_kg')
      .eq('user_id', userId)
      .order('log_date', { ascending: false })
      .limit(1)
      .maybeSingle();

    const weight = bodyMetric?.weight_kg || 80;
    const height = bodyMetric?.height_cm || 175;
    const targetW = bodyMetric?.target_weight_kg || 72;

    let computedTargets: DietTargets = {
      daily_calories: 1800,
      protein_grams: 140,
      carbs_grams: 160,
      fat_grams: 50,
      fiber_grams: 30,
    };

    try {
      const apiKey = getApiKey();
      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Given a user with Current Weight: ${weight} kg, Height: ${height} cm, Target Weight Loss Goal: ${targetW} kg.
      Calculate their daily nutrition plan for optimal weight loss and muscle retention.
      Return ONLY a JSON object with strictly these keys: 
      "daily_calories" (integer), "protein_grams" (number), "carbs_grams" (number), "fat_grams" (number), "fiber_grams" (number). Do not wrap in markdown syntax.`;

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
      });

      let cleanText = response.text || '';
      cleanText = cleanText.replace(/```json/g, '').replace(/```/g, '').trim();

      const jsonMatch = cleanText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        computedTargets = {
          daily_calories: parseInt(parsed.daily_calories, 10) || 1800,
          protein_grams: parseFloat(parsed.protein_grams) || 140,
          carbs_grams: parseFloat(parsed.carbs_grams) || 160,
          fat_grams: parseFloat(parsed.fat_grams) || 50,
          fiber_grams: parseFloat(parsed.fiber_grams) || 30,
        };
      }
    } catch (err) {
      console.error('AI macro calculation fallback used:', err);
    }

    setTargets(computedTargets);

    await supabase.from('diet_targets').upsert(
      {
        user_id: userId,
        log_date: dateStr,
        ...computedTargets,
      },
      { onConflict: 'user_id,log_date' }
    );

    setIsCalculatingTargets(false);
  };

  // Dynamic AI Nutrition Analysis with cleaned backticks and custom food fallback
  const handleAddFood = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!foodName.trim()) return;

    setIsLoggingFood(true);

    // Dynamic heuristic calculation in case API is unreachable
    const wGrams = parseFloat(weightGrams) || 100;
    const sCount = parseFloat(servingsCount) || 1;
    const totalGrams = wGrams * sCount;

    let nutrition = {
      calories: Math.round(totalGrams * 1.6),
      protein_g: Number((totalGrams * 0.08).toFixed(1)),
      carbs_g: Number((totalGrams * 0.22).toFixed(1)),
      fat_g: Number((totalGrams * 0.04).toFixed(1)),
      fiber_g: Number((totalGrams * 0.02).toFixed(1)),
    };

    try {
      const apiKey = getApiKey();
      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Accurately estimate the total nutrition for:
      Food Item: "${foodName}"
      Portions: ${sCount} serving(s) weighing total ${totalGrams} grams.
      Meal Type: ${mealSlot}

      Return ONLY a JSON object with raw numbers for keys: 
      "calories" (integer), "protein_g" (number), "carbs_g" (number), "fat_g" (number), "fiber_g" (number). 
      Example output: {"calories": 320, "protein_g": 12.5, "carbs_g": 45.0, "fat_g": 9.0, "fiber_g": 3.2}`;

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
      });

      let cleanText = response.text || '';
      cleanText = cleanText.replace(/```json/g, '').replace(/```/g, '').trim();

      const jsonMatch = cleanText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        nutrition = {
          calories: parseInt(parsed.calories, 10) || nutrition.calories,
          protein_g: parseFloat(parsed.protein_g) || nutrition.protein_g,
          carbs_g: parseFloat(parsed.carbs_g) || nutrition.carbs_g,
          fat_g: parseFloat(parsed.fat_g) || nutrition.fat_g,
          fiber_g: parseFloat(parsed.fiber_g) || nutrition.fiber_g,
        };
      }
    } catch (err) {
      console.error('AI food breakdown fallback used:', err);
    }

    const payload = {
      user_id: userId,
      log_date: selectedDate,
      meal_slot: mealSlot,
      food_name: foodName.trim(),
      servings_count: sCount,
      weight_grams: wGrams,
      ...nutrition,
    };

    const { error } = await supabase.from('food_logs').insert(payload);
    setIsLoggingFood(false);

    if (!error) {
      setFoodName('');
      fetchFoodLogs(selectedDate);
    } else {
      alert(`Error logging food: ${error.message}`);
    }
  };

  const deleteFoodLog = async (id: string) => {
    await supabase.from('food_logs').delete().eq('id', id);
    fetchFoodLogs(selectedDate);
  };

  const totals = foodLogs.reduce(
    (acc, item) => ({
      cals: acc.cals + (item.calories || 0),
      protein: acc.protein + Number(item.protein_g || 0),
      carbs: acc.carbs + Number(item.carbs_g || 0),
      fat: acc.fat + Number(item.fat_g || 0),
      fiber: acc.fiber + Number(item.fiber_g || 0),
    }),
    { cals: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }
  );

  return (
    <div className="space-y-6">
      
      {/* DAILY MOTIVATIONAL DIET AFFIRMATION BANNER */}
      <div className="p-4 bg-linear-to-r from-emerald-900 to-slate-900 rounded-2xl text-white shadow-md flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="text-2xl">🔥</span>
          <div>
            <span className="text-[10px] font-black uppercase tracking-widest text-emerald-400 block">
              Daily Diet Mindset
            </span>
            <p className="text-xs sm:text-sm font-semibold italic text-slate-100">
              {getDailyAffirmation(selectedDate)}
            </p>
          </div>
        </div>
      </div>

      {/* GLOBAL DATE SELECTOR */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-black text-slate-900">🥗 Diet Log Date:</span>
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

      {/* AI TARGET NUTRITION DASHBOARD */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-xl font-black text-slate-900">AI Daily Macro & Calorie Targets</h2>
            <p className="text-xs text-slate-500 mt-0.5">Calculated based on your weight loss challenge goals</p>
          </div>
          <button
            type="button"
            onClick={() => generateAiTargets(selectedDate)}
            disabled={isCalculatingTargets}
            className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition-all cursor-pointer disabled:opacity-50"
          >
            {isCalculatingTargets ? 'AI Recalculating...' : '🔄 Recalculate AI Plan'}
          </button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl space-y-1">
            <span className="text-[10px] font-black uppercase text-emerald-800 block">Calories</span>
            <span className="text-lg font-black text-emerald-950">{totals.cals} / {targets.daily_calories} kcal</span>
            <div className="w-full bg-emerald-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-emerald-600 h-full" style={{ width: `${Math.min(100, (totals.cals / targets.daily_calories) * 100)}%` }} />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
            <span className="text-[10px] font-black uppercase text-slate-500 block">Protein</span>
            <span className="text-lg font-black text-slate-900">{totals.protein.toFixed(1)} / {targets.protein_grams}g</span>
            <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-slate-800 h-full" style={{ width: `${Math.min(100, (totals.protein / targets.protein_grams) * 100)}%` }} />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
            <span className="text-[10px] font-black uppercase text-slate-500 block">Carbs</span>
            <span className="text-lg font-black text-slate-900">{totals.carbs.toFixed(1)} / {targets.carbs_grams}g</span>
            <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-slate-700 h-full" style={{ width: `${Math.min(100, (totals.carbs / targets.carbs_grams) * 100)}%` }} />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
            <span className="text-[10px] font-black uppercase text-slate-500 block">Fat</span>
            <span className="text-lg font-black text-slate-900">{totals.fat.toFixed(1)} / {targets.fat_grams}g</span>
            <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-amber-600 h-full" style={{ width: `${Math.min(100, (totals.fat / targets.fat_grams) * 100)}%` }} />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1 col-span-2 md:col-span-1">
            <span className="text-[10px] font-black uppercase text-slate-500 block">Fiber</span>
            <span className="text-lg font-black text-slate-900">{totals.fiber.toFixed(1)} / {targets.fiber_grams}g</span>
            <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-teal-600 h-full" style={{ width: `${Math.min(100, (totals.fiber / targets.fiber_grams) * 100)}%` }} />
            </div>
          </div>
        </div>
      </div>

      {/* LOG FOOD INTAKE & AI NUTRITION CALCULATOR */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
        <div className="border-b border-slate-100 pb-3">
          <h2 className="text-xl font-black text-slate-900">Log Food Intake</h2>
          <p className="text-xs text-slate-500 mt-0.5">Gemini AI computes exact calories, protein, carbs, fat, and fiber per item</p>
        </div>

        <form onSubmit={handleAddFood} className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                Meal Slot *
              </label>
              <select
                value={mealSlot}
                onChange={(e) => setMealSlot(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
              >
                {MEAL_SLOTS.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                Food Name / Description *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Rice / Omelete / Poori"
                value={foodName}
                onChange={(e) => setFoodName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                Count / Servings
              </label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                value={servingsCount}
                onChange={(e) => setServingsCount(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                Weight (Grams)
              </label>
              <input
                type="number"
                step="1"
                min="1"
                value={weightGrams}
                onChange={(e) => setWeightGrams(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isLoggingFood}
              className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
            >
              {isLoggingFood ? 'Gemini AI Analyzing Nutrition...' : '+ Log Meal & Calculate Nutrition'}
            </button>
          </div>
        </form>

        {/* LOGGED MEALS GROUPED BY MEAL SLOT */}
        <div className="space-y-4">
          <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2">
            Logged Intake for {selectedDate}
          </h3>

          {MEAL_SLOTS.map((slot) => {
            const items = foodLogs.filter((item) => item.meal_slot === slot);
            if (items.length === 0) return null;

            const slotCals = items.reduce((acc, i) => acc + (i.calories || 0), 0);

            return (
              <div key={slot} className="space-y-2">
                <div className="flex items-center justify-between bg-slate-100 px-3 py-1.5 rounded-lg">
                  <span className="text-xs font-black text-slate-800 uppercase tracking-wider">{slot}</span>
                  <span className="text-xs font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded">
                    {slotCals} kcal
                  </span>
                </div>

                <div className="space-y-1.5 pl-2">
                  {items.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-3"
                    >
                      <div>
                        <span className="text-sm font-bold text-slate-900 block">{item.food_name}</span>
                        <div className="flex flex-wrap items-center gap-2 mt-0.5">
                          <span className="text-[10px] font-bold text-slate-600 bg-slate-200/70 px-2 py-0.5 rounded">
                            {item.servings_count} serving(s) • {item.weight_grams}g
                          </span>
                          <span className="text-[10px] font-bold text-slate-700 bg-slate-200/70 px-2 py-0.5 rounded">
                            P: {item.protein_g}g | C: {item.carbs_g}g | F: {item.fat_g}g | Fiber: {item.fiber_g}g
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="text-xs font-black text-slate-900">{item.calories} kcal</span>
                        <button
                          type="button"
                          onClick={() => item.id && deleteFoodLog(item.id)}
                          className="text-xs font-bold text-rose-500 hover:text-rose-700 px-1.5 py-1 hover:bg-rose-50 rounded cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}

          {foodLogs.length === 0 && (
            <p className="text-xs text-slate-400 py-3 text-center">No meals logged for this date.</p>
          )}
        </div>

      </div>

    </div>
  );
}

export default DietTrackerTab;