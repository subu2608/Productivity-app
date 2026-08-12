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
  time_consumed?: string;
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
  unit_type: 'count' | 'grams' | 'ml';
  portion_value: number;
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

interface GeneratedAiMeal {
  id: string;
  meal_slot: string;
  time_consumed: string;
  food_name: string;
  portion_desc: string;
  unit_type: 'count' | 'grams' | 'ml';
  portion_value: number;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  is_logged?: boolean;
}

const MEAL_SLOTS = [
  'Breakfast',
  'Morning Snack',
  'Lunch',
  'Afternoon Snack',
  'Pre-Workout',
  'Post-Workout',
  'Dinner',
  'Late Night',
];

const VERIFIED_NUTRITION_FACTS = [
  {
    fact: "Finishing dinner 2 to 3 hours before sleep prevents nighttime heartburn, helps you fall asleep faster, and gives your body rest.",
    category: "Meal Timing & Sleep"
  },
  {
    fact: "Drinking a glass of water right after waking up rehydrates your body, boosts morning alertness, and kicks off digestion smoothly.",
    category: "Morning Hydration"
  },
  {
    fact: "Including protein (like eggs, paneer, or whey) in breakfast keeps you full longer and stops mid-morning snack cravings.",
    category: "Satiety & Protein"
  },
  {
    fact: "Eating whole fruits gives you natural fiber that slows down sugar absorption, giving you steady energy without sluggish crashes.",
    category: "Smart Carbohydrates"
  },
  {
    fact: "Drinking 500ml of water 30 minutes before meals naturally aids digestion and helps prevent accidental overeating.",
    category: "Hydration & Metabolism"
  },
  {
    fact: "Having a light protein-rich snack within 45 minutes after exercise speeds up muscle recovery and reduces next-day soreness.",
    category: "Post-Workout Fuel"
  },
  {
    fact: "Chewing your food slowly gives your brain about 20 minutes to realize you're full, naturally helping you stay within calorie goals.",
    category: "Mindful Eating"
  },
  {
    fact: "Pairing carbs like apples or oats with healthy fats like almonds or peanut butter gives you smooth, long-lasting energy.",
    category: "Energy Balance"
  },
  {
    fact: "Adding green leafy vegetables or salad to lunch keeps your gut healthy and prevents that afternoon post-lunch energy dip.",
    category: "Digestive Fiber"
  },
  {
    fact: "If you get sudden energy dips or mild headaches during workouts, you might just need hydration—water with a pinch of salt helps!",
    category: "Electrolytes & Vitality"
  }
];

const getDailyNutritionFact = (dateStr: string) => {
  let hash = 0;
  for (let i = 0; i < dateStr.length; i++) {
    hash = dateStr.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % VERIFIED_NUTRITION_FACTS.length;
  return VERIFIED_NUTRITION_FACTS[index];
};

const formatPortionValue = (val: number, unit: string) => {
  const num = Number(val) || 1;
  const formattedNum = num % 1 === 0 ? num.toFixed(0) : num.toFixed(1);
  if (unit === 'count') return `${formattedNum} serving(s)`;
  return `${formattedNum} ${unit}`;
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
  const [transformationPace, setTransformationPace] = useState<'light' | 'optimal' | 'aggressive'>('optimal');
  const [foodLogs, setFoodLogs] = useState<FoodLogItem[]>([]);

  // Daily Compulsory Intake Checklist State
  const [compulsoryItems, setCompulsoryItems] = useState<CompulsoryItem[]>([]);
  const [completedCompulsoryIds, setCompletedCompulsoryIds] = useState<Set<string>>(new Set());
  
  // Add Compulsory Modal State
  const [showAddCompulsoryModal, setShowAddCompulsoryModal] = useState<boolean>(false);
  const [compulsoryAddMode, setCompulsoryAddMode] = useState<'natural' | 'form'>('natural');
  const [naturalCompulsoryQuery, setNaturalCompulsoryQuery] = useState<string>('');
  const [newCompulsoryName, setNewCompulsoryName] = useState<string>('');
  const [newCompulsoryUnit, setNewCompulsoryUnit] = useState<'count' | 'grams' | 'ml'>('count');
  const [newCompulsoryValue, setNewCompulsoryValue] = useState<string>('1');
  const [isAddingCompulsory, setIsAddingCompulsory] = useState<boolean>(false);

  // Compulsory Meal Slot Confirmation Modal State
  const [pendingCompulsoryItem, setPendingCompulsoryItem] = useState<CompulsoryItem | null>(null);
  const [selectedSlotForCompulsory, setSelectedSlotForCompulsory] = useState<string>('Breakfast');
  const [selectedTimeForCompulsory, setSelectedTimeForCompulsory] = useState<string>('');

  // Natural Language Quick Log State
  const [naturalMealSlot, setNaturalMealSlot] = useState<string>('Breakfast');
  const [naturalMealTime, setNaturalMealTime] = useState<string>('');
  const [naturalMealQuery, setNaturalMealQuery] = useState<string>('');
  const [isParsingNaturalText, setIsParsingNaturalText] = useState<boolean>(false);

  // Itemized Form State
  const [mealSlot, setMealSlot] = useState<string>('Breakfast');
  const [mealTime, setMealTime] = useState<string>('');
  const [foodName, setFoodName] = useState<string>('');
  const [unitType, setUnitType] = useState<'count' | 'grams' | 'ml'>('count');
  const [portionValue, setPortionValue] = useState<string>('2');
  const [isLoggingFood, setIsLoggingFood] = useState<boolean>(false);
  const [loggedFromCacheNotice, setLoggedFromCacheNotice] = useState<string | null>(null);

  // EDIT LOG ITEM MODAL STATE
  const [editingLogItem, setEditingLogItem] = useState<FoodLogItem | null>(null);
  const [editMealSlot, setEditMealSlot] = useState<string>('Breakfast');
  const [editMealTime, setEditMealTime] = useState<string>('');
  const [editFoodName, setEditFoodName] = useState<string>('');
  const [editUnitType, setEditUnitType] = useState<'count' | 'grams' | 'ml'>('count');
  const [editPortionValue, setEditPortionValue] = useState<string>('1');
  const [editCalories, setEditCalories] = useState<string>('0');
  const [editProtein, setEditProtein] = useState<string>('0');
  const [editCarbs, setEditCarbs] = useState<string>('0');
  const [editFat, setEditFat] = useState<string>('0');
  const [editFiber, setEditFiber] = useState<string>('0');

  // AI FULL-DAY DIET PREPARATION ENGINE STATE
  const [showAiDietWizard, setShowAiDietWizard] = useState<boolean>(false);
  const [foodPreferences, setFoodPreferences] = useState<string>('South Indian, High Protein, Home Cooked');
  const [wakeTime, setWakeTime] = useState<string>('06:30');
  const [bedTime, setBedTime] = useState<string>('22:30');
  const [isGeneratingAiDiet, setIsGeneratingAiDiet] = useState<boolean>(false);
  const [aiGeneratedPlan, setAiGeneratedPlan] = useState<GeneratedAiMeal[]>([]);

  // AI MEAL ALTERNATE SWAPPER STATE
  const [swapMealItem, setSwapMealItem] = useState<GeneratedAiMeal | null>(null);
  const [swapReason, setSwapPrompt] = useState<string>('');
  const [isSwappingMeal, setIsSwappingMeal] = useState<boolean>(false);

  // ZENO PRO SUBSCRIPTION / AI LIMIT MODAL STATE
  const [showSubscriptionModal, setShowSubscriptionModal] = useState<boolean>(false);

  const getApiKey = () => {
    return (
      (import.meta as any).env?.VITE_GEMINI_API_KEY ||
      (import.meta as any).env?.GEMINI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      ''
    );
  };

  const todaysFact = getDailyNutritionFact(selectedDate);

  useEffect(() => {
    fetchDietTargets(selectedDate);
    fetchFoodLogs(selectedDate);
    fetchCompulsoryChecklist(selectedDate);
    loadCachedAiPlan(selectedDate);
  }, [selectedDate, userId]);

  // EXPONENTIAL BACKOFF RETRY + SUBSCRIPTION MODAL TRIGGER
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
      
      if (isQuotaError) {
        setShowSubscriptionModal(true);
      }
      throw error;
    }
  };

  // LOCAL MEMORY CACHE HELPERS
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

  const getLocalDailyLogs = (dateStr: string): FoodLogItem[] => {
    const cached = localStorage.getItem(`zeno_daily_food_logs_${userId}_${dateStr}`);
    if (!cached) return [];
    try {
      return JSON.parse(cached);
    } catch (e) {
      return [];
    }
  };

  const saveLocalDailyLogs = (dateStr: string, logs: FoodLogItem[]) => {
    localStorage.setItem(`zeno_daily_food_logs_${userId}_${dateStr}`, JSON.stringify(logs));
  };

  const loadCachedAiPlan = (dateStr: string) => {
    const cached = localStorage.getItem(`zeno_ai_diet_plan_${userId}_${dateStr}`);
    if (cached) {
      try {
        setAiGeneratedPlan(JSON.parse(cached));
      } catch (e) {}
    } else {
      setAiGeneratedPlan([]);
    }
  };

  const saveCachedAiPlan = (dateStr: string, plan: GeneratedAiMeal[]) => {
    setAiGeneratedPlan(plan);
    localStorage.setItem(`zeno_ai_diet_plan_${userId}_${dateStr}`, JSON.stringify(plan));
  };

  // LOCAL STANDARD MATH: Calorie & Macro Targets
  const calculateLocalDietTargets = async (dateStr: string, paceOverride?: 'light' | 'optimal' | 'aggressive') => {
    const pace = paceOverride || transformationPace;

    const { data: bodyMetric } = await supabase
      .from('body_metrics')
      .select('weight_kg, height_cm, dob, target_weight_kg')
      .eq('user_id', userId)
      .order('log_date', { ascending: false })
      .limit(1)
      .maybeSingle();

    const weightKg = bodyMetric?.weight_kg || 75;
    const heightCm = bodyMetric?.height_cm || 175;
    const dob = bodyMetric?.dob || '1998-01-01';

    const birthYear = new Date(dob).getFullYear() || 1998;
    const age = new Date().getFullYear() - birthYear;

    const bmr = 10 * weightKg + 6.25 * heightCm - 5 * age + 5;
    const tdee = bmr * 1.375;

    let targetCalories = Math.round(tdee - 500);
    if (pace === 'light') targetCalories = Math.round(tdee - 300);
    else if (pace === 'aggressive') targetCalories = Math.max(1200, Math.round(tdee - 750));

    const proteinGrams = Math.round(weightKg * 2.0);
    const proteinCals = proteinGrams * 4;

    const fatGrams = Math.round((targetCalories * 0.25) / 9);
    const fatCals = fatGrams * 9;

    const carbCals = Math.max(0, targetCalories - (proteinCals + fatCals));
    const carbsGrams = Math.round(carbCals / 4);

    const fiberGrams = Math.round((targetCalories / 1000) * 14);

    const computedTargets: DietTargets = {
      daily_calories: targetCalories,
      protein_grams: proteinGrams,
      carbs_grams: carbsGrams,
      fat_grams: fatGrams,
      fiber_grams: fiberGrams,
    };

    setTargets(computedTargets);

    await supabase.from('diet_targets').upsert(
      {
        user_id: userId,
        log_date: dateStr,
        ...computedTargets,
      },
      { onConflict: 'user_id,log_date' }
    );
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
      calculateLocalDietTargets(dateStr);
    }
  };

  const fetchFoodLogs = async (dateStr: string) => {
    const localLogs = getLocalDailyLogs(dateStr);

    const { data } = await supabase
      .from('food_logs')
      .select('*')
      .eq('user_id', userId)
      .eq('log_date', dateStr)
      .order('created_at', { ascending: true });

    let dbLogs: FoodLogItem[] = [];
    if (data && data.length > 0) {
      dbLogs = data.map((item) => ({
        id: item.id,
        log_date: item.log_date,
        meal_slot: item.meal_slot || 'Breakfast',
        time_consumed: item.time_consumed || '',
        food_name: item.food_name,
        unit_type: (item.unit_type === 'grams' || item.unit_type === 'ml') ? item.unit_type : 'count',
        portion_value: Number(item.portion_value || item.servings_count || 1),
        calories: Math.round(Number(item.calories) || 0),
        protein_g: Number(item.protein_g) || 0,
        carbs_g: Number(item.carbs_g) || 0,
        fat_g: Number(item.fat_g) || 0,
        fiber_g: Number(item.fiber_g) || 0,
      }));
    }

    const mergedMap = new Map<string, FoodLogItem>();
    [...localLogs, ...dbLogs].forEach((item) => {
      const key = item.id || `${item.meal_slot}_${item.food_name.trim().toLowerCase()}_${item.portion_value}`;
      mergedMap.set(key, item);
    });

    const finalLogs = Array.from(mergedMap.values());
    setFoodLogs(finalLogs);
    saveLocalDailyLogs(dateStr, finalLogs);
  };

  const fetchCompulsoryChecklist = async (dateStr: string) => {
    const { data: items } = await supabase
      .from('compulsory_food_items')
      .select('*')
      .eq('user_id', userId);

    const activeItems: CompulsoryItem[] = (items || []).map((i) => ({
      id: i.id,
      item_name: i.item_name,
      portion_desc: i.portion_desc,
      unit_type: (i.unit_type === 'grams' || i.unit_type === 'ml') ? i.unit_type : 'count',
      portion_value: Number(i.portion_value) || 1,
      calories: Math.round(Number(i.calories) || 120),
      protein_g: Number(i.protein_g) || 20,
      carbs_g: Number(i.carbs_g) || 5,
      fat_g: Number(i.fat_g) || 3,
      fiber_g: Number(i.fiber_g) || 0,
    }));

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

  // AI FULL-DAY DIET PREPARATION ENGINE
  const handleGenerateAiDietPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsGeneratingAiDiet(true);

    try {
      const apiKey = getApiKey();
      if (!apiKey) {
        setShowSubscriptionModal(true);
        setIsGeneratingAiDiet(false);
        return;
      }

      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Create a complete, realistic 1-day meal plan for a user with targets:
      - Calories: ${targets.daily_calories} kcal
      - Protein: ${targets.protein_grams}g | Carbs: ${targets.carbs_grams}g | Fat: ${targets.fat_grams}g | Fiber: ${targets.fiber_grams}g
      - Food Preferences: "${foodPreferences}"
      - Schedule: Wake Up at ${wakeTime}, Bed/Rest at ${bedTime}

      Generate 4 to 6 scheduled meals distributed between ${wakeTime} and ${bedTime}.
      Return ONLY a JSON array of objects:
      [
        {
          "meal_slot": "Breakfast" | "Morning Snack" | "Lunch" | "Afternoon Snack" | "Pre-Workout" | "Post-Workout" | "Dinner",
          "time_consumed": "HH:MM",
          "food_name": "clean descriptive name",
          "portion_desc": "e.g. 2 Idlys + 1 Bowl Sambar / 150g Rice",
          "unit_type": "count" | "grams" | "ml",
          "portion_value": number,
          "calories": integer,
          "protein_g": number,
          "carbs_g": number,
          "fat_g": number,
          "fiber_g": number
        }
      ]`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-flash',
          contents: prompt,
        })
      );

      let cleanText = response.text || '';
      cleanText = cleanText.replace(/```json/g, '').replace(/```/g, '').trim();

      const arrayMatch = cleanText.match(/\[[\s\S]*\]/);
      if (arrayMatch) {
        const parsedList: GeneratedAiMeal[] = JSON.parse(arrayMatch[0]).map((m: any, idx: number) => ({
          ...m,
          id: `ai-meal-${idx}-${Date.now()}`,
          is_logged: false,
        }));

        saveCachedAiPlan(selectedDate, parsedList);
        setShowAiDietWizard(false);
      }
    } catch (err) {
      console.error('AI Diet Plan Generation Error:', err);
    } finally {
      setIsGeneratingAiDiet(false);
    }
  };

  // ONE-CLICK ACHIVE & LOG MEAL FROM AI PLAN
  const handleLogAiPlanMeal = async (meal: GeneratedAiMeal) => {
    if (meal.is_logged) return;

    const payload: FoodLogItem = {
      log_date: selectedDate,
      meal_slot: meal.meal_slot,
      time_consumed: meal.time_consumed,
      food_name: meal.food_name,
      unit_type: meal.unit_type || 'count',
      portion_value: meal.portion_value || 1,
      calories: Math.round(Number(meal.calories) || 0),
      protein_g: Number(meal.protein_g) || 0,
      carbs_g: Number(meal.carbs_g) || 0,
      fat_g: Number(meal.fat_g) || 0,
      fiber_g: Number(meal.fiber_g) || 0,
    };

    const updatedLogs = [...foodLogs, payload];
    setFoodLogs(updatedLogs);
    saveLocalDailyLogs(selectedDate, updatedLogs);

    const updatedPlan = aiGeneratedPlan.map((m) =>
      m.id === meal.id ? { ...m, is_logged: true } : m
    );
    saveCachedAiPlan(selectedDate, updatedPlan);

    const dbPayload = {
      user_id: userId,
      ...payload,
      servings_count: payload.portion_value,
      weight_grams: payload.unit_type === 'grams' ? payload.portion_value : 100,
    };

    await supabase.from('food_logs').insert(dbPayload);
  };

  // REQUEST MEAL ALTERNATE SWAP
  const handleSwapAiMeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!swapMealItem) return;

    setIsSwappingMeal(true);

    try {
      const apiKey = getApiKey();
      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Provide 1 healthier alternate for meal item:
      - Current Meal: "${swapMealItem.food_name}" (${swapMealItem.calories} kcal, ${swapMealItem.protein_g}g P)
      - Slot: ${swapMealItem.meal_slot} at ${swapMealItem.time_consumed}
      - User Swap Request/Constraint: "${swapReason || 'Suggest an alternative option'}"

      Return ONLY JSON:
      {
        "meal_slot": "${swapMealItem.meal_slot}",
        "time_consumed": "${swapMealItem.time_consumed}",
        "food_name": "new alternative food name",
        "portion_desc": "new portion desc",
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

      const objectMatch = cleanText.match(/\{[\s\S]*\}/);
      if (objectMatch) {
        const parsed = JSON.parse(objectMatch[0]);
        const replacement: GeneratedAiMeal = {
          ...parsed,
          id: swapMealItem.id,
          is_logged: false,
        };

        const updatedPlan = aiGeneratedPlan.map((m) =>
          m.id === swapMealItem.id ? replacement : m
        );
        saveCachedAiPlan(selectedDate, updatedPlan);

        setSwapMealItem(null);
        setSwapPrompt('');
      }
    } catch (err) {
      console.error('Meal swap error:', err);
    } finally {
      setIsSwappingMeal(false);
    }
  };

  // CHECKBOX TICKING HANDLER WITH MEAL SLOT PROMPT
  const handleCompulsoryClick = (item: CompulsoryItem) => {
    const isCurrentlyDone = completedCompulsoryIds.has(item.id);

    if (isCurrentlyDone) {
      executeUntickCompulsory(item);
    } else {
      setPendingCompulsoryItem(item);
      setSelectedSlotForCompulsory('Breakfast');
      setSelectedTimeForCompulsory(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }));
    }
  };

  const executeUntickCompulsory = async (item: CompulsoryItem) => {
    const updatedSet = new Set(completedCompulsoryIds);
    updatedSet.delete(item.id);

    const autoLogName = `📌 ${item.item_name} (${item.portion_desc})`;

    const updatedLogs = foodLogs.filter((f) => f.food_name !== autoLogName);
    setFoodLogs(updatedLogs);
    saveLocalDailyLogs(selectedDate, updatedLogs);

    await supabase
      .from('compulsory_food_logs')
      .delete()
      .eq('user_id', userId)
      .eq('item_id', item.id)
      .eq('log_date', selectedDate);

    await supabase
      .from('food_logs')
      .delete()
      .eq('user_id', userId)
      .eq('log_date', selectedDate)
      .eq('food_name', autoLogName);

    setCompletedCompulsoryIds(updatedSet);
    localStorage.setItem(
      `zeno_compulsory_logs_${userId}_${selectedDate}`,
      JSON.stringify(Array.from(updatedSet))
    );
  };

  const confirmCompulsoryLog = async () => {
    if (!pendingCompulsoryItem) return;

    const item = pendingCompulsoryItem;
    const updatedSet = new Set(completedCompulsoryIds);
    updatedSet.add(item.id);

    const autoLogName = `📌 ${item.item_name} (${item.portion_desc})`;
    const portionVal = Number(item.portion_value) || 1;

    const payload: FoodLogItem = {
      log_date: selectedDate,
      meal_slot: selectedSlotForCompulsory,
      time_consumed: selectedTimeForCompulsory || undefined,
      food_name: autoLogName,
      unit_type: item.unit_type || 'count',
      portion_value: portionVal,
      calories: Math.round(Number(item.calories) || 120),
      protein_g: Number(item.protein_g) || 20,
      carbs_g: Number(item.carbs_g) || 5,
      fat_g: Number(item.fat_g) || 3,
      fiber_g: Number(item.fiber_g) || 0,
    };

    const updatedLogs = [...foodLogs, payload];
    setFoodLogs(updatedLogs);
    saveLocalDailyLogs(selectedDate, updatedLogs);

    await supabase.from('compulsory_food_logs').upsert({
      user_id: userId,
      item_id: item.id,
      log_date: selectedDate,
      is_completed: true,
    });

    const dbPayload = {
      user_id: userId,
      ...payload,
      servings_count: portionVal,
      weight_grams: item.unit_type === 'grams' ? portionVal : 100,
    };

    await supabase.from('food_logs').insert(dbPayload);

    setCompletedCompulsoryIds(updatedSet);
    localStorage.setItem(
      `zeno_compulsory_logs_${userId}_${selectedDate}`,
      JSON.stringify(Array.from(updatedSet))
    );

    setPendingCompulsoryItem(null);
  };

  const handleAddCompulsoryItem = async (e: React.FormEvent) => {
    e.preventDefault();

    setIsAddingCompulsory(true);

    let name = '';
    let unit: 'count' | 'grams' | 'ml' = 'count';
    let val = 1;
    let nutrition = { calories: 120, protein_g: 20, carbs_g: 5, fat_g: 3, fiber_g: 0 };

    if (compulsoryAddMode === 'natural') {
      if (!naturalCompulsoryQuery.trim()) {
        setIsAddingCompulsory(false);
        return;
      }

      try {
        const apiKey = getApiKey();
        const ai = new GoogleGenAI({ apiKey });
        const prompt = `Parse compulsory food item: "${naturalCompulsoryQuery.trim()}".
        Return ONLY JSON:
        {
          "item_name": "clean food name",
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
          name = parsed.item_name || naturalCompulsoryQuery.trim();
          unit = (parsed.unit_type === 'grams' || parsed.unit_type === 'ml') ? parsed.unit_type : 'count';
          val = parseFloat(parsed.portion_value) || 1;
          nutrition = {
            calories: parseInt(parsed.calories, 10) || 120,
            protein_g: parseFloat(parsed.protein_g) || 20,
            carbs_g: parseFloat(parsed.carbs_g) || 5,
            fat_g: parseFloat(parsed.fat_g) || 3,
            fiber_g: parseFloat(parsed.fiber_g) || 0,
          };
        }
      } catch (err) {
        console.error('Natural compulsory parsing fallback:', err);
        name = naturalCompulsoryQuery.trim();
      }
    } else {
      if (!newCompulsoryName.trim()) {
        setIsAddingCompulsory(false);
        return;
      }

      name = newCompulsoryName.trim();
      unit = newCompulsoryUnit;
      val = parseFloat(newCompulsoryValue) || 1;

      const normalizedKey = name.toLowerCase();
      const cached = getCachedNutrition(normalizedKey, unit);

      if (cached) {
        const ratio = val / cached.base_amount;
        nutrition = {
          calories: Math.round(cached.calories * ratio),
          protein_g: Number((cached.protein_g * ratio).toFixed(1)),
          carbs_g: Number((cached.carbs_g * ratio).toFixed(1)),
          fat_g: Number((cached.fat_g * ratio).toFixed(1)),
          fiber_g: Number((cached.fiber_g * ratio).toFixed(1)),
        };
      } else {
        try {
          const apiKey = getApiKey();
          const ai = new GoogleGenAI({ apiKey });
          const prompt = `Calculate exact calories and macros for item: "${name}", Quantity: ${val} ${unit}.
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

            setCachedNutrition({
              food_key: normalizedKey,
              unit_type: unit,
              base_amount: val,
              ...nutrition,
            });
          }
        } catch (err) {
          console.error('Compulsory item calculation fallback used:', err);
        }
      }
    }

    const portionDescStr = formatPortionValue(val, unit);

    const payload = {
      user_id: userId,
      item_name: name,
      portion_desc: portionDescStr,
      unit_type: unit,
      portion_value: val,
      ...nutrition,
    };

    const { data } = await supabase
      .from('compulsory_food_items')
      .insert(payload)
      .select()
      .single();

    const newItem: CompulsoryItem = data || { id: Date.now().toString(), ...payload };
    setCompulsoryItems((prev) => [...prev, newItem]);

    setNaturalCompulsoryQuery('');
    setNewCompulsoryName('');
    setNewCompulsoryUnit('count');
    setNewCompulsoryValue('1');
    setIsAddingCompulsory(false);
    setShowAddCompulsoryModal(false);
  };

  const handleDeleteCompulsoryItem = async (id: string) => {
    await supabase.from('compulsory_food_items').delete().eq('id', id);
    fetchCompulsoryChecklist(selectedDate);
  };

  const handleAddFood = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!foodName.trim()) return;

    setIsLoggingFood(true);
    setLoggedFromCacheNotice(null);

    const enteredVal = parseFloat(portionValue) || 1;
    const normalizedName = foodName.trim().toLowerCase();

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

    const payload: FoodLogItem = {
      log_date: selectedDate,
      meal_slot: mealSlot,
      time_consumed: mealTime || undefined,
      food_name: foodName.trim(),
      unit_type: unitType,
      portion_value: enteredVal,
      ...nutrition,
    };

    const updatedLogs = [...foodLogs, payload];
    setFoodLogs(updatedLogs);
    saveLocalDailyLogs(selectedDate, updatedLogs);

    const dbPayload = {
      user_id: userId,
      ...payload,
      servings_count: enteredVal,
      weight_grams: unitType === 'grams' ? enteredVal : 100,
    };

    await supabase.from('food_logs').insert(dbPayload);
    setIsLoggingFood(false);
    setFoodName('');
  };

  const handleNaturalLanguageLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!naturalMealQuery.trim()) return;

    setIsParsingNaturalText(true);

    let parsedItemsList: Array<{
      food_name: string;
      unit_type: 'count' | 'grams' | 'ml';
      portion_value: number;
      calories: number;
      protein_g: number;
      carbs_g: number;
      fat_g: number;
      fiber_g: number;
    }> = [];

    try {
      const apiKey = getApiKey();
      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Parse meal description: "${naturalMealQuery.trim()}". Target Slot: ${naturalMealSlot}.
      Return ONLY a JSON array of objects for all items listed:
      [
        {
          "food_name": "item name",
          "unit_type": "count" | "grams" | "ml",
          "portion_value": number,
          "calories": integer,
          "protein_g": number,
          "carbs_g": number,
          "fat_g": number,
          "fiber_g": number
        }
      ]`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-flash',
          contents: prompt,
        })
      );

      let cleanText = response.text || '';
      cleanText = cleanText.replace(/```json/g, '').replace(/```/g, '').trim();

      const arrayMatch = cleanText.match(/\[[\s\S]*\]/);
      const objectMatch = cleanText.match(/\{[\s\S]*\}/);

      if (arrayMatch) {
        parsedItemsList = JSON.parse(arrayMatch[0]);
      } else if (objectMatch) {
        parsedItemsList = [JSON.parse(objectMatch[0])];
      }
    } catch (err) {
      console.error('Natural language AI parsing error:', err);
    }

    if (parsedItemsList.length === 0) {
      const rawSplits = naturalMealQuery.split(',').map((s) => s.trim()).filter(Boolean);
      parsedItemsList = rawSplits.map((itemStr) => {
        const matchNum = itemStr.match(/^(\d+(\.\d+)?)/);
        const qty = matchNum ? parseFloat(matchNum[1]) : 1;
        const cleanName = itemStr.replace(/^(\d+(\.\d+)?)\s*/, '').trim() || itemStr;
        return {
          food_name: cleanName,
          unit_type: 'count' as const,
          portion_value: qty,
          calories: Math.round(qty * 120),
          protein_g: Number((qty * 4).toFixed(1)),
          carbs_g: Number((qty * 20).toFixed(1)),
          fat_g: Number((qty * 3).toFixed(1)),
          fiber_g: Number((qty * 1.5).toFixed(1)),
        };
      });
    }

    const newEntries: FoodLogItem[] = [];

    for (const item of parsedItemsList) {
      const uType: 'count' | 'grams' | 'ml' = (item.unit_type === 'grams' || item.unit_type === 'ml') ? item.unit_type : 'count';
      const pVal = Number(item.portion_value) || 1;

      const payload: FoodLogItem = {
        log_date: selectedDate,
        meal_slot: naturalMealSlot,
        time_consumed: naturalMealTime || undefined,
        food_name: item.food_name || naturalMealQuery,
        unit_type: uType,
        portion_value: pVal,
        calories: Math.round(Number(item.calories) || 150),
        protein_g: Number(item.protein_g) || 5,
        carbs_g: Number(item.carbs_g) || 20,
        fat_g: Number(item.fat_g) || 3,
        fiber_g: Number(item.fiber_g) || 1,
      };

      newEntries.push(payload);

      const dbPayload = {
        user_id: userId,
        ...payload,
        servings_count: pVal,
        weight_grams: uType === 'grams' ? pVal : 100,
      };

      await supabase.from('food_logs').insert(dbPayload);

      setCachedNutrition({
        food_key: payload.food_name.toLowerCase(),
        unit_type: payload.unit_type,
        base_amount: payload.portion_value,
        calories: payload.calories,
        protein_g: payload.protein_g,
        carbs_g: payload.carbs_g,
        fat_g: payload.fat_g,
        fiber_g: payload.fiber_g,
      });
    }

    const updatedLogs = [...foodLogs, ...newEntries];
    setFoodLogs(updatedLogs);
    saveLocalDailyLogs(selectedDate, updatedLogs);

    setNaturalMealQuery('');
    setIsParsingNaturalText(false);
  };

  const deleteFoodLog = async (itemToDelete: FoodLogItem) => {
    const updatedLogs = foodLogs.filter((i) => {
      if (itemToDelete.id && i.id) return i.id !== itemToDelete.id;
      return !(i.food_name === itemToDelete.food_name && i.meal_slot === itemToDelete.meal_slot);
    });

    setFoodLogs(updatedLogs);
    saveLocalDailyLogs(selectedDate, updatedLogs);

    if (itemToDelete.id) {
      await supabase.from('food_logs').delete().eq('id', itemToDelete.id);
    } else {
      await supabase
        .from('food_logs')
        .delete()
        .eq('user_id', userId)
        .eq('log_date', selectedDate)
        .eq('meal_slot', itemToDelete.meal_slot)
        .eq('food_name', itemToDelete.food_name);
    }
  };

  const openEditLogModal = (item: FoodLogItem) => {
    setEditingLogItem(item);
    setEditMealSlot(item.meal_slot);
    setEditMealTime(item.time_consumed || '');
    setEditFoodName(item.food_name);
    setEditUnitType(item.unit_type);
    setEditPortionValue(String(item.portion_value));
    setEditCalories(String(item.calories));
    setEditProtein(String(item.protein_g));
    setEditCarbs(String(item.carbs_g));
    setEditFat(String(item.fat_g));
    setEditFiber(String(item.fiber_g));
  };

  const handleSaveEditedLogItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLogItem) return;

    const updatedItem: FoodLogItem = {
      ...editingLogItem,
      meal_slot: editMealSlot,
      time_consumed: editMealTime || undefined,
      food_name: editFoodName.trim(),
      unit_type: editUnitType,
      portion_value: parseFloat(editPortionValue) || 1,
      calories: parseInt(editCalories, 10) || 0,
      protein_g: parseFloat(editProtein) || 0,
      carbs_g: parseFloat(editCarbs) || 0,
      fat_g: parseFloat(editFat) || 0,
      fiber_g: parseFloat(editFiber) || 0,
    };

    const updatedLogs = foodLogs.map((i) => {
      if (editingLogItem.id && i.id) return i.id === editingLogItem.id ? updatedItem : i;
      return i.food_name === editingLogItem.food_name && i.meal_slot === editingLogItem.meal_slot ? updatedItem : i;
    });

    setFoodLogs(updatedLogs);
    saveLocalDailyLogs(selectedDate, updatedLogs);

    if (editingLogItem.id) {
      await supabase
        .from('food_logs')
        .update({
          meal_slot: updatedItem.meal_slot,
          time_consumed: updatedItem.time_consumed,
          food_name: updatedItem.food_name,
          unit_type: updatedItem.unit_type,
          portion_value: updatedItem.portion_value,
          servings_count: updatedItem.portion_value,
          calories: updatedItem.calories,
          protein_g: updatedItem.protein_g,
          carbs_g: updatedItem.carbs_g,
          fat_g: updatedItem.fat_g,
          fiber_g: updatedItem.fiber_g,
        })
        .eq('id', editingLogItem.id);
    }

    setEditingLogItem(null);
  };

  const totals = foodLogs.reduce(
    (acc, item) => ({
      cals: acc.cals + (Number(item.calories) || 0),
      protein: acc.protein + (Number(item.protein_g) || 0),
      carbs: acc.carbs + (Number(item.carbs_g) || 0),
      fat: acc.fat + (Number(item.fat_g) || 0),
      fiber: acc.fiber + (Number(item.fiber_g) || 0),
    }),
    { cals: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }
  );

  const compulsoryCompletedCount = compulsoryItems.filter((i) => completedCompulsoryIds.has(i.id)).length;
  const compulsoryPct = compulsoryItems.length > 0 ? Math.round((compulsoryCompletedCount / compulsoryItems.length) * 100) : 0;

  return (
    <div className="space-y-6">
      
      {/* 1. DIET LOG DATE SELECTOR */}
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

      {/* 2. VERIFIED DAILY NUTRITION FACT */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-2">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <div className="flex items-center gap-2">
            <span className="text-xl">🥗</span>
            <span className="text-xs font-black uppercase tracking-wider text-emerald-700">
              Verified Daily Nutrition Fact — {todaysFact.category}
            </span>
          </div>
          <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-lg border border-emerald-200">
            📅 {selectedDate}
          </span>
        </div>
        <p className="text-xs sm:text-sm font-semibold text-slate-800 leading-relaxed italic">
          "{todaysFact.fact}"
        </p>
      </div>

      {/* 3. DAILY CALORIE & MACRO TARGETS + AI DIET PREPARATION WIZARD TRIGGER */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-xl font-black text-slate-900 flex items-center gap-2">
              <span>📊</span>
              <span>Daily Calorie & Macro Targets</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">Calculated using Mifflin-St Jeor formula based on height & weight</p>
          </div>
          
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAiDietWizard(true)}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer flex items-center gap-1"
            >
              ⚡ AI Full-Day Diet Planner
            </button>

            <span className="text-xs font-bold text-slate-500">Pace:</span>
            <select
              value={transformationPace}
              onChange={(e) => {
                const newPace = e.target.value as 'light' | 'optimal' | 'aggressive';
                setTransformationPace(newPace);
                calculateLocalDietTargets(selectedDate, newPace);
              }}
              className="px-3 py-1 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 cursor-pointer"
            >
              <option value="light">Light (-300 kcal)</option>
              <option value="optimal">Optimal (-500 kcal)</option>
              <option value="aggressive">Aggressive (-750 kcal)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl space-y-1">
            <span className="text-[10px] font-black uppercase text-emerald-800 block">Calories</span>
            <span className="text-lg font-black text-emerald-950">{totals.cals} / {targets.daily_calories} kcal</span>
            <div className="w-full bg-emerald-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-emerald-600 h-full transition-all duration-300" style={{ width: `${Math.min(100, (totals.cals / targets.daily_calories) * 100)}%` }} />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
            <span className="text-[10px] font-black uppercase text-slate-500 block">Protein</span>
            <span className="text-lg font-black text-slate-900">{totals.protein.toFixed(1)} / {targets.protein_grams}g</span>
            <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-slate-800 h-full transition-all duration-300" style={{ width: `${Math.min(100, (totals.protein / targets.protein_grams) * 100)}%` }} />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
            <span className="text-[10px] font-black uppercase text-slate-500 block">Carbs</span>
            <span className="text-lg font-black text-slate-900">{totals.carbs.toFixed(1)} / {targets.carbs_grams}g</span>
            <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-slate-700 h-full transition-all duration-300" style={{ width: `${Math.min(100, (totals.carbs / targets.carbs_grams) * 100)}%` }} />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
            <span className="text-[10px] font-black uppercase text-slate-500 block">Fat</span>
            <span className="text-lg font-black text-slate-900">{totals.fat.toFixed(1)} / {targets.fat_grams}g</span>
            <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-amber-600 h-full transition-all duration-300" style={{ width: `${Math.min(100, (totals.fat / targets.fat_grams) * 100)}%` }} />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1 col-span-2 md:col-span-1">
            <span className="text-[10px] font-black uppercase text-slate-500 block">Fiber</span>
            <span className="text-lg font-black text-slate-900">{totals.fiber.toFixed(1)} / {targets.fiber_grams}g</span>
            <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-teal-600 h-full transition-all duration-300" style={{ width: `${Math.min(100, (totals.fiber / targets.fiber_grams) * 100)}%` }} />
            </div>
          </div>
        </div>

        {/* ACTIVE AI GENERATED DIET PLAN CARDS DISPLAY */}
        {aiGeneratedPlan.length > 0 && (
          <div className="pt-3 border-t border-slate-200/80 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                <span>📋 Active AI Diet Schedule ({selectedDate})</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowAiDietWizard(true)}
                className="text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
              >
                Re-generate Schedule
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {aiGeneratedPlan.map((meal) => (
                <div
                  key={meal.id}
                  className={`p-3.5 rounded-xl border transition-all space-y-2 flex flex-col justify-between ${
                    meal.is_logged ? 'bg-emerald-50/50 border-emerald-300 opacity-70' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 bg-slate-200/70 px-2 py-0.5 rounded">
                        {meal.meal_slot} • 🕒 {formatTo12Hour(meal.time_consumed)}
                      </span>
                      {meal.is_logged && (
                        <span className="text-[10px] font-bold bg-emerald-600 text-white px-2 py-0.5 rounded">
                          Logged ✓
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-bold text-slate-900 block leading-snug">{meal.food_name}</span>
                    <span className="text-[11px] font-medium text-slate-500 block">{meal.portion_desc}</span>
                    <span className="text-[10px] font-bold text-emerald-800 block">
                      🔥 {meal.calories} kcal | P: {meal.protein_g}g | C: {meal.carbs_g}g | F: {meal.fat_g}g
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-slate-200/60">
                    {!meal.is_logged ? (
                      <button
                        type="button"
                        onClick={() => handleLogAiPlanMeal(meal)}
                        className="flex-1 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] rounded-lg shadow-2xs cursor-pointer transition-all text-center"
                      >
                        ✓ Eat & Log Meal
                      </button>
                    ) : (
                      <span className="text-[11px] font-bold text-emerald-800 italic">Added to Intake</span>
                    )}

                    <button
                      type="button"
                      onClick={() => setSwapMealItem(meal)}
                      className="px-2 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-200/80 rounded-lg cursor-pointer"
                      title="Request alternate meal from AI"
                    >
                      🔄 Swap
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 4. DAILY COMPULSORY FOOD INTAKE CHECKLIST */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
              <span>📌</span>
              <span>Daily Compulsory Food Intake Checklist</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Ticking an item confirms meal slot/time and auto-logs pre-calculated macros into today's intake ({compulsoryCompletedCount} / {compulsoryItems.length} Completed)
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

        {compulsoryItems.length > 0 && (
          <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
            <div
              className="bg-emerald-600 h-full transition-all duration-500 rounded-full"
              style={{ width: `${compulsoryPct}%` }}
            />
          </div>
        )}

        {compulsoryItems.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {compulsoryItems.map((item) => {
              const isDone = completedCompulsoryIds.has(item.id);

              return (
                <div
                  key={item.id}
                  onClick={() => handleCompulsoryClick(item)}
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
                        {formatPortionValue(item.portion_value, item.unit_type)} • 🔥 {item.calories} kcal ({item.protein_g}g P)
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteCompulsoryItem(item.id);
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
            No compulsory food items added yet. Click "+ Add Compulsory Item" above to build your daily checklist.
          </p>
        )}
      </div>

      {/* 5. NATURAL LANGUAGE QUICK-LOG */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="border-b border-slate-100 pb-2">
          <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
            <span>⚡</span>
            <span>Natural Language Quick-Log</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">Describe your meal in plain English (e.g. "2 scoops whey protein in 300ml milk" or "200g cooked rice")</p>
        </div>

        <form onSubmit={handleNaturalLanguageLog} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                Meal Slot
              </label>
              <select
                value={naturalMealSlot}
                onChange={(e) => setNaturalMealSlot(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
              >
                {MEAL_SLOTS.map((slot) => (
                  <option key={slot} value={slot}>{slot}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                Meal Time (Optional)
              </label>
              <input
                type="time"
                value={naturalMealTime}
                onChange={(e) => setNaturalMealTime(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              required
              placeholder="e.g. 2 Idiyappam, 1 Sambar Vada, 2 Utthapam"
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
          </div>
        </form>
      </div>

      {/* 6. LOG ITEMIZED FOOD INTAKE & LOGGED MEALS */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
        <div className="border-b border-slate-100 pb-3">
          <h2 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <span>🍽️</span>
            <span>Log Itemized Food Intake</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Local memory cache calculates quantity changes instantly without burning AI tokens
          </p>
        </div>

        {loggedFromCacheNotice && (
          <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold rounded-xl">
            {loggedFromCacheNotice}
          </div>
        )}

        <form onSubmit={handleAddFood} className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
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
                  <option key={slot} value={slot}>{slot}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                Meal Time (Optional)
              </label>
              <input
                type="time"
                value={mealTime}
                onChange={(e) => setMealTime(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                Food Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Whey / Eggs / Rice"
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
                <option value="count">Count / Servings</option>
                <option value="grams">Grams (g)</option>
                <option value="ml">Milliliters (ml)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                Quantity *
              </label>
              <input
                type="number"
                step="any"
                min="0"
                required
                placeholder="Value"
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

            const slotCals = items.reduce((acc, i) => acc + (Number(i.calories) || 0), 0);

            return (
              <div key={slot} className="space-y-2">
                <div className="flex items-center justify-between bg-slate-100 px-3 py-1.5 rounded-lg">
                  <span className="text-xs font-black text-slate-800 uppercase tracking-wider">{slot}</span>
                  <span className="text-xs font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded">
                    {slotCals} kcal
                  </span>
                </div>

                <div className="space-y-1.5 pl-2">
                  {items.map((item, idx) => (
                    <div
                      key={item.id || `${item.food_name}-${idx}`}
                      className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">{item.food_name}</span>
                          {item.time_consumed && (
                            <span className="text-[10px] font-bold bg-slate-200 text-slate-700 px-2 py-0.5 rounded">
                              🕒 {formatTo12Hour(item.time_consumed)}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-0.5">
                          <span className="text-[10px] font-bold text-slate-600 bg-slate-200/70 px-2 py-0.5 rounded">
                            {formatPortionValue(item.portion_value, item.unit_type)}
                          </span>
                          <span className="text-[10px] font-bold text-slate-700 bg-slate-200/70 px-2 py-0.5 rounded">
                            P: {item.protein_g}g | C: {item.carbs_g}g | F: {item.fat_g}g | Fiber: {item.fiber_g}g
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-xs font-black text-slate-900">{item.calories} kcal</span>
                        
                        <button
                          type="button"
                          onClick={() => openEditLogModal(item)}
                          className="text-xs font-bold text-slate-600 hover:text-slate-900 px-2 py-1 hover:bg-slate-200/80 rounded cursor-pointer"
                        >
                          Edit
                        </button>

                        <button
                          type="button"
                          onClick={() => deleteFoodLog(item)}
                          className="text-xs font-bold text-rose-500 hover:text-rose-700 px-2 py-1 hover:bg-rose-50 rounded cursor-pointer"
                        >
                          Delete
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

      {/* MODAL 1: AI FULL-DAY DIET PREPARATION WIZARD */}
      {showAiDietWizard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="border-b border-slate-100 pb-2">
              <h3 className="text-lg font-black text-slate-900">
                ⚡ AI Full-Day Diet Preparation Wizard
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Generate a tailored 1-day meal plan mapped to your wake/rest hours and calorie goal.
              </p>
            </div>

            <form onSubmit={handleGenerateAiDietPlan} className="space-y-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Target Food Preferences & Categories *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. South Indian, Veg, High Protein, Simple Home Food"
                  value={foodPreferences}
                  onChange={(e) => setFoodPreferences(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Wake-Up Time *
                  </label>
                  <input
                    type="time"
                    required
                    value={wakeTime}
                    onChange={(e) => setWakeTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Bed / Rest Time *
                  </label>
                  <input
                    type="time"
                    required
                    value={bedTime}
                    onChange={(e) => setBedTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                  />
                </div>
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1">
                <span className="font-bold text-slate-700 block">Current Daily Target Constraints:</span>
                <span className="font-bold text-emerald-800 block">
                  🔥 {targets.daily_calories} kcal | Protein: {targets.protein_grams}g | Carbs: {targets.carbs_grams}g
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAiDietWizard(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isGeneratingAiDiet}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {isGeneratingAiDiet ? 'AI Generating Diet Plan...' : '⚡ Generate 1-Day Plan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: REQUEST MEAL ALTERNATE SWAP */}
      {swapMealItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4">
            <div className="border-b border-slate-100 pb-2">
              <h3 className="text-base font-black text-slate-900">Request Meal Alternate</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Swapping: <strong>{swapMealItem.food_name}</strong> ({swapMealItem.calories} kcal)
              </p>
            </div>

            <form onSubmit={handleSwapAiMeal} className="space-y-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Why do you need a swap? / Preferred Substitute
                </label>
                <input
                  type="text"
                  placeholder="e.g. Don't have eggs / Want a quick liquid meal instead"
                  value={swapReason}
                  onChange={(e) => setSwapPrompt(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setSwapMealItem(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSwappingMeal}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {isSwappingMeal ? 'AI Swapping Meal...' : '🔄 Generate Alternate'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: CONFIRM MEAL SLOT & TIME BEFORE LOGGING COMPULSORY ITEM */}
      {pendingCompulsoryItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4">
            <div className="border-b border-slate-100 pb-2">
              <h3 className="text-base font-black text-slate-900">Confirm Meal Details</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Logging: <strong>{pendingCompulsoryItem.item_name}</strong> ({pendingCompulsoryItem.portion_desc})
              </p>
            </div>

            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-900">
              🔥 {pendingCompulsoryItem.calories} kcal | P: {pendingCompulsoryItem.protein_g}g | C: {pendingCompulsoryItem.carbs_g}g | F: {pendingCompulsoryItem.fat_g}g
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Which Meal Slot? *
                </label>
                <select
                  value={selectedSlotForCompulsory}
                  onChange={(e) => setSelectedSlotForCompulsory(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                >
                  {MEAL_SLOTS.map((slot) => (
                    <option key={slot} value={slot}>{slot}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Meal Time (Optional)
                </label>
                <input
                  type="time"
                  value={selectedTimeForCompulsory}
                  onChange={(e) => setSelectedTimeForCompulsory(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPendingCompulsoryItem(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmCompulsoryLog}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer"
              >
                Confirm & Log Intake
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: ADD COMPULSORY ITEM (NATURAL LANGUAGE OR FORM) */}
      {showAddCompulsoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-lg font-black text-slate-900">
                Add Compulsory Food Item
              </h3>
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setCompulsoryAddMode('natural')}
                  className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all cursor-pointer ${
                    compulsoryAddMode === 'natural' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                  }`}
                >
                  ⚡ Quick AI
                </button>
                <button
                  type="button"
                  onClick={() => setCompulsoryAddMode('form')}
                  className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all cursor-pointer ${
                    compulsoryAddMode === 'form' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                  }`}
                >
                  📝 Form
                </button>
              </div>
            </div>

            <form onSubmit={handleAddCompulsoryItem} className="space-y-3">
              {compulsoryAddMode === 'natural' ? (
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Describe Item in Natural Language *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 1 scoop whey protein, 2 boiled eggs, 250ml milk"
                    value={naturalCompulsoryQuery}
                    onChange={(e) => setNaturalCompulsoryQuery(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600"
                  />
                  <p className="text-[10px] text-slate-400 mt-1 font-medium">
                    Gemini AI will parse name, quantity, unit, and calculate macros once to save to your checklist.
                  </p>
                </div>
              ) : (
                <>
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

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                        Measurement Unit *
                      </label>
                      <select
                        value={newCompulsoryUnit}
                        onChange={(e) => setNewCompulsoryUnit(e.target.value as any)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                      >
                        <option value="count">Count / Servings</option>
                        <option value="grams">Grams (g)</option>
                        <option value="ml">Milliliters (ml)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                        Portion Value *
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        required
                        value={newCompulsoryValue}
                        onChange={(e) => setNewCompulsoryValue(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                      />
                    </div>
                  </div>
                </>
              )}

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
                  {isAddingCompulsory ? 'Calculating Macros...' : 'Save & Calculate Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 5: EDIT LOGGED INTAKE ITEM */}
      {editingLogItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-black text-slate-900 border-b border-slate-100 pb-2">
              Edit Logged Food Item
            </h3>

            <form onSubmit={handleSaveEditedLogItem} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Meal Slot *
                  </label>
                  <select
                    value={editMealSlot}
                    onChange={(e) => setEditMealSlot(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                  >
                    {MEAL_SLOTS.map((slot) => (
                      <option key={slot} value={slot}>{slot}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Time (Optional)
                  </label>
                  <input
                    type="time"
                    value={editMealTime}
                    onChange={(e) => setEditMealTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Food Name *
                </label>
                <input
                  type="text"
                  required
                  value={editFoodName}
                  onChange={(e) => setEditFoodName(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Unit Mode *
                  </label>
                  <select
                    value={editUnitType}
                    onChange={(e) => setEditUnitType(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                  >
                    <option value="count">Count / Servings</option>
                    <option value="grams">Grams (g)</option>
                    <option value="ml">Milliliters (ml)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Quantity / Portion *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={editPortionValue}
                    onChange={(e) => setEditPortionValue(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase">Calories</label>
                  <input
                    type="number"
                    value={editCalories}
                    onChange={(e) => setEditCalories(e.target.value)}
                    className="w-full px-2 py-1 text-xs font-bold border border-slate-300 rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase">Protein (g)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={editProtein}
                    onChange={(e) => setEditProtein(e.target.value)}
                    className="w-full px-2 py-1 text-xs font-bold border border-slate-300 rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase">Carbs (g)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={editCarbs}
                    onChange={(e) => setEditCarbs(e.target.value)}
                    className="w-full px-2 py-1 text-xs font-bold border border-slate-300 rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase">Fat (g)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={editFat}
                    onChange={(e) => setEditFat(e.target.value)}
                    className="w-full px-2 py-1 text-xs font-bold border border-slate-300 rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase">Fiber (g)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={editFiber}
                    onChange={(e) => setEditFiber(e.target.value)}
                    className="w-full px-2 py-1 text-xs font-bold border border-slate-300 rounded bg-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingLogItem(null)}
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

      {/* MODAL 6: ZENO PRO SUBSCRIPTION / AI LIMIT MODAL */}
      {showSubscriptionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 p-7 shadow-2xl space-y-5 text-center">
            <div className="inline-flex items-center justify-center w-14 h-14 bg-emerald-100 rounded-2xl text-3xl">
              🚀
            </div>

            <div className="space-y-1">
              <h3 className="text-xl font-black text-slate-900">
                Daily AI Access Limit Reached
              </h3>
              <p className="text-xs text-slate-500 font-medium">
                Your daily free Gemini AI quota is temporarily exhausted. Upgrade to Zeno Pro for unlimited AI diet generation, meal swaps, and real-time macro analysis.
              </p>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-left space-y-2 text-xs font-bold text-slate-700">
              <div className="flex items-center gap-2">
                <span className="text-emerald-600">✓</span> Unlimited AI 1-Day Meal Plan Generations
              </div>
              <div className="flex items-center gap-2">
                <span className="text-emerald-600">✓</span> Instant Natural Language Quick-Log
              </div>
              <div className="flex items-center gap-2">
                <span className="text-emerald-600">✓</span> Priority Response Speed & Zero Quota Delays
              </div>
            </div>

            <div className="space-y-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  alert('Subscription checkout portal coming soon!');
                  setShowSubscriptionModal(false);
                }}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-all shadow-xs cursor-pointer"
              >
                Upgrade to Zeno Pro Unlimited
              </button>

              <button
                type="button"
                onClick={() => setShowSubscriptionModal(false)}
                className="w-full py-2.5 text-xs font-bold text-slate-500 hover:text-slate-800 transition-all cursor-pointer"
              >
                Continue with Local Mode
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

export default DietTrackerTab;