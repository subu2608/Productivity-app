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
  unit_type: 'count' | 'grams' | 'ml';
  portion_value: number;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
}

interface CompulsoryItem {
  id: string;
  item_name: string;
  portion_desc: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
}

interface CachedNutrition {
  food_key: string;
  unit_type: 'count' | 'grams' | 'ml';
  base_amount: number;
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

export function DietTrackerTab({ userId }: { userId: string }) {
  const [selectedDate, setSelectedDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );

  // Targets & Food Logs
  const [targets, setTargets] = useState<DietTargets>({
    daily_calories: 2000,
    protein_grams: 150,
    carbs_grams: 180,
    fat_grams: 60,
    fiber_grams: 30,
  });
  const [foodLogs, setFoodLogs] = useState<FoodLogItem[]>([]);
  const [isCalculatingTargets, setIsCalculatingTargets] = useState<boolean>(false);

  // Daily Compulsory Intake Checklist State
  const [compulsoryItems, setCompulsoryItems] = useState<CompulsoryItem[]>([]);
  const [completedCompulsoryIds, setCompletedCompulsoryIds] = useState<Set<string>>(new Set());
  const [showAddCompulsoryModal, setShowAddCompulsoryModal] = useState<boolean>(false);
  const [newCompulsoryName, setNewCompulsoryName] = useState<string>('');
  const [newCompulsoryPortion, setNewCompulsoryPortion] = useState<string>('1 Scoop');
  const [isAddingCompulsory, setIsAddingCompulsory] = useState<boolean>(false);

  // Natural Language Quick Log State
  const [naturalMealQuery, setNaturalMealQuery] = useState<string>('');
  const [isParsingNaturalText, setIsParsingNaturalText] = useState<boolean>(false);

  // Form State with Portion Measurement Modes
  const [mealSlot, setMealSlot] = useState<string>('Breakfast');
  const [foodName, setFoodName] = useState<string>('');
  const [unitType, setUnitType] = useState<'count' | 'grams' | 'ml'>('count');
  const [portionValue, setPortionValue] = useState<string>('2');
  const [isLoggingFood, setIsLoggingFood] = useState<boolean>(false);
  const [loggedFromCacheNotice, setLoggedFromCacheNotice] = useState<string | null>(null);

  const getApiKey = () => {
    return (
      (import.meta as any).env?.VITE_GEMINI_API_KEY ||
      (import.meta as any).env?.GEMINI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      ''
    );
  };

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
    fetchCompulsoryChecklist(selectedDate);
  }, [selectedDate, userId]);

  // LOCAL NUTRITION MEMORY CACHE HELPERS
  const getCachedNutrition = (name: string, unit: 'count' | 'grams' | 'ml'): CachedNutrition | null => {
    const key = `zeno_food_${name.trim().toLowerCase()}_${unit}`;
    const cachedStr = localStorage.getItem(key);
    if (!cachedStr) return null;
    try {
      return JSON.parse(cachedStr);
    } catch (e) {
      return null;
    }
  };

  const setCachedNutrition = (nutrition: CachedNutrition) => {
    const key = `zeno_food_${nutrition.food_key.trim().toLowerCase()}_${nutrition.unit_type}`;
    localStorage.setItem(key, JSON.stringify(nutrition));
  };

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

  // FETCH COMPULSORY CHECKLIST & DEFAULT NUTRITION VALUES
  const fetchCompulsoryChecklist = async (dateStr: string) => {
    const { data: items } = await supabase
      .from('compulsory_food_items')
      .select('*')
      .eq('user_id', userId);

    let activeItems: CompulsoryItem[] = (items || []).map((i) => ({
      id: i.id,
      item_name: i.item_name,
      portion_desc: i.portion_desc,
      calories: i.calories || 120,
      protein_g: i.protein_g || 24,
      carbs_g: i.carbs_g || 3,
      fat_g: i.fat_g || 2,
      fiber_g: i.fiber_g || 0,
    }));

    // Fallback default items with calculated nutrition
    if (activeItems.length === 0) {
      activeItems = [
        { id: 'def-1', item_name: 'Whey Protein', portion_desc: '1 Scoop', calories: 120, protein_g: 24, carbs_g: 3, fat_g: 2, fiber_g: 0 },
        { id: 'def-2', item_name: 'Boiled Eggs', portion_desc: '2 Eggs', calories: 140, protein_g: 12, carbs_g: 1, fat_g: 10, fiber_g: 0 },
        { id: 'def-3', item_name: 'Multivitamin & Fish Oil', portion_desc: '1 Tablet', calories: 10, protein_g: 0, carbs_g: 0, fat_g: 1, fiber_g: 0 },
      ];
    }

    setCompulsoryItems(activeItems);

    const { data: logs } = await supabase
      .from('compulsory_food_logs')
      .select('item_id')
      .eq('user_id', userId)
      .eq('log_date', dateStr)
      .eq('is_completed', true);

    if (logs) {
      setCompletedCompulsoryIds(new Set(logs.map((l) => l.item_id)));
    } else {
      const cached = localStorage.getItem(`zeno_compulsory_logs_${userId}_${dateStr}`);
      if (cached) setCompletedCompulsoryIds(new Set(JSON.parse(cached)));
      else setCompletedCompulsoryIds(new Set());
    }
  };

  // TOGGLE COMPULSORY ITEM: AUTO-LOGS / DEDUCTS CALORIES & MACROS
  const toggleCompulsoryItem = async (item: CompulsoryItem) => {
    const isCurrentlyDone = completedCompulsoryIds.has(item.id);
    const updatedSet = new Set(completedCompulsoryIds);
    const autoLogName = `📌 ${item.item_name} (${item.portion_desc})`;

    if (isCurrentlyDone) {
      updatedSet.delete(item.id);
      
      // 1. Remove from compulsory logs
      await supabase
        .from('compulsory_food_logs')
        .delete()
        .eq('user_id', userId)
        .eq('item_id', item.id)
        .eq('log_date', selectedDate);

      // 2. Delete corresponding log entry from food_logs
      await supabase
        .from('food_logs')
        .delete()
        .eq('user_id', userId)
        .eq('log_date', selectedDate)
        .eq('food_name', autoLogName);

    } else {
      updatedSet.add(item.id);

      // 1. Mark as completed in compulsory logs
      await supabase.from('compulsory_food_logs').upsert({
        user_id: userId,
        item_id: item.id,
        log_date: selectedDate,
        is_completed: true,
      });

      // 2. Auto-insert calories and macros into daily food_logs
      const payload = {
        user_id: userId,
        log_date: selectedDate,
        meal_slot: 'Breakfast',
        food_name: autoLogName,
        unit_type: 'count' as const,
        portion_value: 1,
        calories: item.calories || 120,
        protein_g: item.protein_g || 20,
        carbs_g: item.carbs_g || 5,
        fat_g: item.fat_g || 3,
        fiber_g: item.fiber_g || 0,
      };

      await supabase.from('food_logs').insert(payload);
    }

    setCompletedCompulsoryIds(updatedSet);
    localStorage.setItem(
      `zeno_compulsory_logs_${userId}_${selectedDate}`,
      JSON.stringify(Array.from(updatedSet))
    );

    // Refresh daily food logs to update progress bars instantly
    fetchFoodLogs(selectedDate);
  };

  // ADD COMPULSORY ITEM WITH AUTOMATIC NUTRITION ESTIMATION
  const handleAddCompulsoryItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCompulsoryName.trim()) return;

    setIsAddingCompulsory(true);

    let nutrition = { calories: 120, protein_g: 20, carbs_g: 5, fat_g: 3, fiber_g: 0 };
    const query = `${newCompulsoryPortion.trim()} ${newCompulsoryName.trim()}`;

    try {
      const apiKey = getApiKey();
      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Calculate exact calories and macros for item: "${query}".
      Return ONLY JSON: {"calories": 140, "protein_g": 24.0, "carbs_g": 3.0, "fat_g": 2.0, "fiber_g": 0.0}`;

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
        nutrition = {
          calories: parseInt(parsed.calories, 10) || 120,
          protein_g: parseFloat(parsed.protein_g) || 20,
          carbs_g: parseFloat(parsed.carbs_g) || 5,
          fat_g: parseFloat(parsed.fat_g) || 3,
          fiber_g: parseFloat(parsed.fiber_g) || 0,
        };
      }
    } catch (err) {
      console.error('Compulsory item calculation fallback used:', err);
    }

    const payload = {
      user_id: userId,
      item_name: newCompulsoryName.trim(),
      portion_desc: newCompulsoryPortion.trim() || '1 Serving',
      ...nutrition,
    };

    const { data } = await supabase
      .from('compulsory_food_items')
      .insert(payload)
      .select()
      .single();

    const newItem: CompulsoryItem = data || { id: Date.now().toString(), ...payload };
    setCompulsoryItems([...compulsoryItems, newItem]);

    setNewCompulsoryName('');
    setNewCompulsoryPortion('1 Scoop');
    setIsAddingCompulsory(false);
    setShowAddCompulsoryModal(false);
  };

  const handleDeleteCompulsoryItem = async (id: string) => {
    await supabase.from('compulsory_food_items').delete().eq('id', id);
    fetchCompulsoryChecklist(selectedDate);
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
      const prompt = `Given a user with Current Weight: ${weight} kg, Height: ${height} cm, Target Weight Goal: ${targetW} kg.
      Calculate their daily nutrition plan for optimal weight loss and muscle retention.
      Return ONLY a JSON object: {"daily_calories": 1800, "protein_grams": 140, "carbs_grams": 160, "fat_grams": 50, "fiber_grams": 30}`;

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

  // ITEM LOGGING WITH LOCAL MEMORY CACHE
  const handleAddFood = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!foodName.trim()) return;

    setIsLoggingFood(true);
    setLoggedFromCacheNotice(null);

    const enteredVal = parseFloat(portionValue) || 1;
    const normalizedName = foodName.trim().toLowerCase();

    // Check Local Memory Cache First
    const cachedItem = getCachedNutrition(normalizedName, unitType);

    let nutrition = { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 };

    if (cachedItem) {
      const ratio = enteredVal / cachedItem.base_amount;
      nutrition = {
        calories: Math.round(cachedItem.calories * ratio),
        protein_g: Number((cachedItem.protein_g * ratio).toFixed(1)),
        carbs_g: Number((cachedItem.carbs_g * ratio).toFixed(1)),
        fat_g: Number((cachedItem.fat_g * ratio).toFixed(1)),
        fiber_g: Number((cachedItem.fiber_g * ratio).toFixed(1)),
      };

      setLoggedFromCacheNotice(`⚡ Calculated locally from memory cache for "${foodName}" (${enteredVal} ${unitType})`);
      setTimeout(() => setLoggedFromCacheNotice(null), 4000);
    } else {
      const baseAmount = unitType === 'count' ? 1 : 100;

      try {
        const apiKey = getApiKey();
        const ai = new GoogleGenAI({ apiKey });
        const prompt = `Provide precise nutritional baseline for food: "${foodName}".
        Measurement: Exactly ${baseAmount} ${unitType === 'count' ? 'serving/count' : unitType === 'grams' ? 'grams' : 'milliliters (ml)'}.
        Return ONLY JSON: {"calories": integer, "protein_g": number, "carbs_g": number, "fat_g": number, "fiber_g": number}`;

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
          const baseNutrition = {
            calories: parseInt(parsed.calories, 10) || 150,
            protein_g: parseFloat(parsed.protein_g) || 5,
            carbs_g: parseFloat(parsed.carbs_g) || 20,
            fat_g: parseFloat(parsed.fat_g) || 3,
            fiber_g: parseFloat(parsed.fiber_g) || 2,
          };

          setCachedNutrition({
            food_key: normalizedName,
            unit_type: unitType,
            base_amount: baseAmount,
            ...baseNutrition,
          });

          const ratio = enteredVal / baseAmount;
          nutrition = {
            calories: Math.round(baseNutrition.calories * ratio),
            protein_g: Number((baseNutrition.protein_g * ratio).toFixed(1)),
            carbs_g: Number((baseNutrition.carbs_g * ratio).toFixed(1)),
            fat_g: Number((baseNutrition.fat_g * ratio).toFixed(1)),
            fiber_g: Number((baseNutrition.fiber_g * ratio).toFixed(1)),
          };
        }
      } catch (err) {
        console.error('AI food breakdown fallback used:', err);
        const baseCals = unitType === 'count' ? 120 : enteredVal * 1.5;
        nutrition = {
          calories: Math.round(baseCals),
          protein_g: Number((baseCals * 0.05).toFixed(1)),
          carbs_g: Number((baseCals * 0.15).toFixed(1)),
          fat_g: Number((baseCals * 0.03).toFixed(1)),
          fiber_g: Number((baseCals * 0.01).toFixed(1)),
        };
      }
    }

    const payload = {
      user_id: userId,
      log_date: selectedDate,
      meal_slot: mealSlot,
      food_name: foodName.trim(),
      unit_type: unitType,
      portion_value: enteredVal,
      ...nutrition,
    };

    const { error } = await supabase.from('food_logs').insert(payload);
    setIsLoggingFood(false);

    if (!error) {
      setFoodName('');
      fetchFoodLogs(selectedDate);
    }
  };

  // AI NATURAL LANGUAGE QUICK LOG
  const handleNaturalLanguageLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!naturalMealQuery.trim()) return;

    setIsParsingNaturalText(true);

    try {
      const apiKey = getApiKey();
      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Parse meal text: "${naturalMealQuery}". Target Slot: ${mealSlot}.
      Estimate breakdown into JSON:
      {
        "food_name": "descriptive name",
        "unit_type": "count" | "grams" | "ml",
        "portion_value": number,
        "calories": integer,
        "protein_g": number,
        "carbs_g": number,
        "fat_g": number,
        "fiber_g": number
      }`;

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
        const payload = {
          user_id: userId,
          log_date: selectedDate,
          meal_slot: mealSlot,
          food_name: parsed.food_name || naturalMealQuery,
          unit_type: (parsed.unit_type === 'grams' || parsed.unit_type === 'ml') ? parsed.unit_type : 'count',
          portion_value: parsed.portion_value || 1,
          calories: parsed.calories || 250,
          protein_g: parsed.protein_g || 10,
          carbs_g: parsed.carbs_g || 30,
          fat_g: parsed.fat_g || 8,
          fiber_g: parsed.fiber_g || 4,
        };

        await supabase.from('food_logs').insert(payload);

        setCachedNutrition({
          food_key: (parsed.food_name || naturalMealQuery).trim().toLowerCase(),
          unit_type: payload.unit_type as any,
          base_amount: payload.portion_value,
          calories: payload.calories,
          protein_g: payload.protein_g,
          carbs_g: payload.carbs_g,
          fat_g: payload.fat_g,
          fiber_g: payload.fiber_g,
        });

        setNaturalMealQuery('');
        fetchFoodLogs(selectedDate);
      }
    } catch (err) {
      console.error('Natural language parsing error:', err);
    } finally {
      setIsParsingNaturalText(false);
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

  const compulsoryCompletedCount = compulsoryItems.filter((i) => completedCompulsoryIds.has(i.id)).length;
  const compulsoryPct = compulsoryItems.length > 0 ? Math.round((compulsoryCompletedCount / compulsoryItems.length) * 100) : 0;

  return (
    <div className="space-y-6">
      
      {/* DAILY AFFIRMATION BANNER */}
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

      {/* DATE SELECTOR */}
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

      {/* DAILY COMPULSORY FOOD TAKE CHECKLIST */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
              <span>📌</span>
              <span>Daily Compulsory Food Intake Checklist</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Ticking an item auto-calculates and logs its calories & macros for today ({compulsoryCompletedCount} / {compulsoryItems.length} Completed)
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowAddCompulsoryModal(true)}
            className="px-3.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 font-bold text-xs rounded-xl cursor-pointer"
          >
            + Add Compulsory Item
          </button>
        </div>

        {/* Progress Bar */}
        <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
          <div
            className="bg-emerald-600 h-full transition-all duration-500 rounded-full"
            style={{ width: `${compulsoryPct}%` }}
          />
        </div>

        {/* CHECKLIST GRID */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
          {compulsoryItems.map((item) => {
            const isDone = completedCompulsoryIds.has(item.id);

            return (
              <div
                key={item.id}
                onClick={() => toggleCompulsoryItem(item)}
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
                      {item.item_name}
                    </span>
                    <span className="text-[10px] font-bold text-emerald-800 block">
                      {item.portion_desc} • 🔥 {item.calories} kcal ({item.protein_g}g P)
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteCompulsoryItem(item.id);
                  }}
                  className="text-slate-300 hover:text-rose-600 text-xs font-bold p-1"
                >
                  ✕
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* AI TARGET NUTRITION DASHBOARD */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-xl font-black text-slate-900">AI Daily Macro & Calorie Targets</h2>
            <p className="text-xs text-slate-500 mt-0.5">Calculated based on your target weight goals</p>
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

      {/* NATURAL LANGUAGE QUICK LOG */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="border-b border-slate-100 pb-2">
          <h2 className="text-lg font-black text-slate-900">⚡ Natural Language Quick-Log</h2>
          <p className="text-xs text-slate-500">Describe your meal in plain English (e.g. "2 scoops whey protein in 300ml milk" or "200g cooked rice")</p>
        </div>

        <form onSubmit={handleNaturalLanguageLog} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            required
            placeholder="e.g. 2 boiled eggs, 1 scoop whey protein, 250ml milk"
            value={naturalMealQuery}
            onChange={(e) => setNaturalMealQuery(e.target.value)}
            className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
          />
          <button
            type="submit"
            disabled={isParsingNaturalText}
            className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
          >
            {isParsingNaturalText ? 'AI Parsing...' : '⚡ Quick Log Meal'}
          </button>
        </form>
      </div>

      {/* LOG FOOD INTAKE WITH MEASUREMENT MODES & MEMORY CACHE */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
        <div className="border-b border-slate-100 pb-3">
          <h2 className="text-xl font-black text-slate-900">Log Itemized Food Intake</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Local memory cache calculates quantity changes instantly without burning AI tokens
          </p>
        </div>

        {loggedFromCacheNotice && (
          <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold rounded-xl animate-fade-in">
            {loggedFromCacheNotice}
          </div>
        )}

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
                Food Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Whey / Eggs / Rice / Milk"
                value={foodName}
                onChange={(e) => setFoodName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                Measurement Mode *
              </label>
              <select
                value={unitType}
                onChange={(e) => {
                  const newUnit = e.target.value as 'count' | 'grams' | 'ml';
                  setUnitType(newUnit);
                  if (newUnit === 'count') setPortionValue('2');
                  else if (newUnit === 'grams') setPortionValue('150');
                  else if (newUnit === 'ml') setPortionValue('250');
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
              >
                <option value="count">Count / Servings (Eggs, Scoops, Idlys)</option>
                <option value="grams">Weight in Grams (Rice, Chicken, Oats)</option>
                <option value="ml">Volume in ML (Milk, Juice, Water)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                {unitType === 'count' ? 'Quantity (Count / Scoops)' : unitType === 'grams' ? 'Weight (Grams)' : 'Volume (ML)'} *
              </label>
              <input
                type="number"
                step={unitType === 'count' ? '0.5' : '5'}
                min="0.1"
                required
                placeholder={unitType === 'count' ? 'e.g. 2' : unitType === 'grams' ? 'e.g. 150' : 'e.g. 250'}
                value={portionValue}
                onChange={(e) => setPortionValue(e.target.value)}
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
              {isLoggingFood ? 'Processing Nutrition...' : '+ Log Food & Calculate Nutrition'}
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
                            {item.portion_value} {item.unit_type || 'serving(s)'}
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

      {/* ADD COMPULSORY ITEM MODAL WITH AUTO-CALCULATED NUTRITION */}
      {showAddCompulsoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-black text-slate-900 border-b border-slate-100 pb-2">
              Add Daily Compulsory Intake Item
            </h3>

            <form onSubmit={handleAddCompulsoryItem} className="space-y-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Item Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Creatine / Almonds / Whey Protein"
                  value={newCompulsoryName}
                  onChange={(e) => setNewCompulsoryName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Portion Description *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 1 Scoop / 5 Nuts / 200ml"
                  value={newCompulsoryPortion}
                  onChange={(e) => setNewCompulsoryPortion(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600"
                />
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
                  disabled={isAddingCompulsory}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {isAddingCompulsory ? 'Calculating Nutrition...' : 'Save & Calculate Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}

export default DietTrackerTab;