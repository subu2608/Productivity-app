import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { GoogleGenAI } from '@google/genai';
import { getLocalDateString, getLocalTimeString, addDaysToLocalDate, getUserTimezone } from '../lib/dateUtils';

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

interface LibraryFoodItem {
  id?: string;
  user_id?: string;
  food_name: string;
  unit_type: 'count' | 'grams' | 'ml';
  base_amount: number;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  category?: string;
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

interface DayDietPlan {
  day_label: string;
  date_str: string;
  daily_focus: string;
  total_calories: number;
  total_protein: number;
  total_carbs: number;
  total_fat: number;
  meals: GeneratedAiMeal[];
}

interface MacroTotals {
  cals: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

interface WeightRecord {
  log_date: string;
  weight_kg: number;
}

interface ScopeAuditReport {
  scope: 'daily' | 'monthly';
  is_comparison: boolean;
  generation_time_str: string;
  alignment_score: number;
  status_headline: string;
  time_context_analysis: string;
  multi_day_trend_analysis: string;
  body_weight_correlation: string;
  actionable_recommendation: string;
}

const MEAL_SLOTS = [
  'Wake-up Drink / Snack',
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
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateString());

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
  const [userWeightKg, setUserWeightKg] = useState<number>(75);
  const [recentWeightLogs, setRecentWeightLogs] = useState<WeightRecord[]>([]);

  // Reactive Collapsed state per meal slot
  const [collapsedMealSlots, setCollapsedMealSlots] = useState<Record<string, boolean>>({});

  // Daily & Monthly AI Coach Reports with Comparison Toggle
  const [reportScope, setReportScope] = useState<'daily' | 'monthly'>('daily');
  const [comparisonEnabled, setComparisonEnabled] = useState<boolean>(false);
  const [scopeReports, setScopeReports] = useState<Record<string, ScopeAuditReport | null>>({
    daily: null,
    monthly: null,
  });
  const [isGeneratingAudit, setIsGeneratingAudit] = useState<boolean>(false);

  // Daily Compulsory Intake Checklist State
  const [compulsoryItems, setCompulsoryItems] = useState<CompulsoryItem[]>([]);
  const [completedCompulsoryIds, setCompletedCompulsoryIds] = useState<Set<string>>(new Set());
  const [showCompulsoryList, setShowCompulsoryList] = useState<boolean>(false);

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
  const [selectedSlotForCompulsory, setSelectedSlotForCompulsory] = useState<string>('Wake-up Drink / Snack');
  const [selectedTimeForCompulsory, setSelectedTimeForCompulsory] = useState<string>('');

  // Natural Language Quick Log State
  const [naturalMealSlot, setNaturalMealSlot] = useState<string>('Breakfast');
  const [naturalMealTime, setNaturalMealTime] = useState<string>('');
  const [naturalMealQuery, setNaturalMealQuery] = useState<string>('');
  const [isParsingNaturalText, setIsParsingNaturalText] = useState<boolean>(false);

  // Sub-Tab Switcher: Tracker vs AI Diet Planner
  const [activeSubTab, setActiveSubTab] = useState<'tracker' | 'ai_plan'>('tracker');

  // Interactive Itemized Form State
  const [mealSlot, setMealSlot] = useState<string>('Breakfast');
  const [mealTime, setMealTime] = useState<string>('');
  const [foodName, setFoodName] = useState<string>('');
  const [unitType, setUnitType] = useState<'count' | 'grams' | 'ml'>('count');
  const [portionValue, setPortionValue] = useState<string>('1');
  const [saveToLibraryChecked, setSaveToLibraryChecked] = useState<boolean>(false);
  const [isLoggingFood, setIsLoggingFood] = useState<boolean>(false);
  const [loggedFromCacheNotice, setLoggedFromCacheNotice] = useState<string | null>(null);

  // Custom Food Library State
  const [foodLibrary, setFoodLibrary] = useState<LibraryFoodItem[]>([]);
  const [showLibraryPicker, setShowLibraryPicker] = useState<boolean>(false);

  // AI Weekly / Multi-Day Planner State
  const [planStartDate, setPlanStartDate] = useState<string>(() => getLocalDateString());
  const [planEndDate, setPlanEndDate] = useState<string>(() => addDaysToLocalDate(getLocalDateString(), 6));
  const [plannerGoal, setPlannerGoal] = useState<string>('Fat Loss & Muscle Retention');
  const [plannerFoodPref, setPlannerFoodPref] = useState<string>('South Indian, High Protein, Home Cooked');
  const [wakeTime, setWakeTime] = useState<string>('06:30');
  const [bedTime, setBedTime] = useState<string>('22:30');
  const [plannerMealsPerDay, setPlannerMealsPerDay] = useState<number>(4);
  const [isGeneratingPlan, setIsGeneratingPlan] = useState<boolean>(false);
  const [generationSeconds, setGenerationSeconds] = useState<number>(0);
  const [weeklyDietPlan, setWeeklyDietPlan] = useState<DayDietPlan[]>([]);
  const [selectedDayPlanIndex, setSelectedDayPlanIndex] = useState<number>(0);
  const [aiCoachingAdvice, setAiCoachingAdvice] = useState<string | null>(null);

  // AI Alternate Swapper State
  const [swapMealItem, setSwapMealItem] = useState<GeneratedAiMeal | null>(null);
  const [swapReason, setSwapPrompt] = useState<string>('');
  const [isSwappingMeal, setIsSwappingMeal] = useState<boolean>(false);

  // Edit Log Item Modal State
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

  // Educational "Why & How?" Expansion State
  const [showWhyHowSection, setShowWhyHowSection] = useState<boolean>(false);

  // Zeno Pro Subscription Modal State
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
    fetchDietTargets(selectedDate);
    fetchFoodLogs(selectedDate);
    fetchBodyWeightLogs();
    fetchCompulsoryChecklist(selectedDate);
    fetchFoodLibrary();
    loadCachedWeeklyPlan();
    loadCachedReports(selectedDate);
  }, [selectedDate, userId]);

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

  const loadCachedWeeklyPlan = () => {
    const cached = localStorage.getItem(`zeno_weekly_diet_plan_${userId}`);
    const cachedAdvice = localStorage.getItem(`zeno_diet_coaching_${userId}`);
    if (cached) {
      try {
        const parsed: DayDietPlan[] = JSON.parse(cached);
        setWeeklyDietPlan(parsed);
        const matchIdx = parsed.findIndex((d) => d.date_str === selectedDate);
        setSelectedDayPlanIndex(matchIdx !== -1 ? matchIdx : 0);
      } catch (e) {}
    }
    if (cachedAdvice) setAiCoachingAdvice(cachedAdvice);
  };

  const saveCachedWeeklyPlan = (plan: DayDietPlan[]) => {
    setWeeklyDietPlan(plan);
    localStorage.setItem(`zeno_weekly_diet_plan_${userId}`, JSON.stringify(plan));
  };

  const loadCachedReports = (dateStr: string) => {
    const dailyCached = localStorage.getItem(`zeno_report_daily_${userId}_${dateStr}`);
    const monthlyCached = localStorage.getItem(`zeno_report_monthly_${userId}_${dateStr}`);

    setScopeReports({
      daily: dailyCached ? JSON.parse(dailyCached) : null,
      monthly: monthlyCached ? JSON.parse(monthlyCached) : null,
    });
  };

  const fetchBodyWeightLogs = async () => {
    try {
      const { data } = await supabase
        .from('body_metrics')
        .select('log_date, weight_kg')
        .eq('user_id', userId)
        .order('log_date', { ascending: false })
        .limit(10);

      if (data && data.length > 0) {
        setRecentWeightLogs(data);
        setUserWeightKg(data[0].weight_kg);
      }
    } catch (e) {}
  };

  const fetchHistoricalRangeLogs = async (startDateStr: string, endDateStr: string): Promise<FoodLogItem[]> => {
    try {
      const { data } = await supabase
        .from('food_logs')
        .select('*')
        .eq('user_id', userId)
        .gte('log_date', startDateStr)
        .lte('log_date', endDateStr);

      if (data && data.length > 0) return data as FoodLogItem[];
    } catch (e) {}
    return [];
  };

  const fetchFoodLibrary = async () => {
    try {
      const { data } = await supabase
        .from('food_library')
        .select('*')
        .eq('user_id', userId)
        .order('food_name', { ascending: true });

      if (data && data.length > 0) {
        setFoodLibrary(data);
      } else {
        const localLib = localStorage.getItem(`zeno_food_library_${userId}`);
        if (localLib) setFoodLibrary(JSON.parse(localLib));
      }
    } catch (e) {
      const localLib = localStorage.getItem(`zeno_food_library_${userId}`);
      if (localLib) setFoodLibrary(JSON.parse(localLib));
    }
  };

  const handleSaveToFoodLibrary = async (item: {
    food_name: string;
    unit_type: 'count' | 'grams' | 'ml';
    base_amount: number;
    calories: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    fiber_g: number;
  }) => {
    const payload: LibraryFoodItem = {
      user_id: userId,
      food_name: item.food_name.trim(),
      unit_type: item.unit_type,
      base_amount: item.base_amount,
      calories: item.calories,
      protein_g: item.protein_g,
      carbs_g: item.carbs_g,
      fat_g: item.fat_g,
      fiber_g: item.fiber_g,
    };

    const updatedLib = [...foodLibrary.filter((f) => f.food_name.toLowerCase() !== payload.food_name.toLowerCase()), payload];
    setFoodLibrary(updatedLib);
    localStorage.setItem(`zeno_food_library_${userId}`, JSON.stringify(updatedLib));

    try {
      await supabase.from('food_library').upsert(payload, { onConflict: 'user_id,food_name' });
    } catch (e) {
      console.warn('Food library cloud sync bypassed.');
    }
  };

  const calculateLocalDietTargets = async (dateStr: string, paceOverride?: 'light' | 'optimal' | 'aggressive') => {
    const pace = paceOverride || transformationPace;

    const { data: bodyMetric } = await supabase
      .from('body_metrics')
      .select('weight_kg, height_cm, dob, target_weight_kg')
      .eq('user_id', userId)
      .order('log_date', { ascending: false })
      .limit(1)
      .maybeSingle();

    const weightKg = bodyMetric?.weight_kg || userWeightKg || 75;
    const heightCm = bodyMetric?.height_cm || 175;
    const dob = bodyMetric?.dob || '1998-01-01';
    setUserWeightKg(weightKg);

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

  const handleGenerateScopeReport = async () => {
    setIsGeneratingAudit(true);
    try {
      const apiKey = getApiKey();
      if (!apiKey) {
        setShowSubscriptionModal(true);
        setIsGeneratingAudit(false);
        return;
      }

      const currentTimeLocal = formatTo12Hour(getLocalTimeString());
      const ai = new GoogleGenAI({ apiKey });

      const trailing7StartDate = addDaysToLocalDate(selectedDate, -6);
      const trailing7Logs = await fetchHistoricalRangeLogs(trailing7StartDate, selectedDate);

      let scopeDataPrompt = '';
      if (reportScope === 'daily') {
        const remainingCals = targets.daily_calories - totals.cals;
        const remainingProtein = targets.protein_grams - totals.protein;
        const remainingCarbs = targets.carbs_grams - totals.carbs;
        const remainingFat = targets.fat_grams - totals.fat;

        scopeDataPrompt = `SCOPE: DAILY TIME-SENSITIVE AUDIT FOR ${selectedDate}
- User Local Time: ${currentTimeLocal} (${getUserTimezone()})
- Daily Calorie Goal: ${targets.daily_calories} kcal | Consumed Today: ${totals.cals} kcal | Remaining: ${remainingCals} kcal
- Macros Target: Protein ${targets.protein_grams}g | Carbs ${targets.carbs_grams}g | Fat ${targets.fat_grams}g | Fiber ${targets.fiber_grams}g
- Macros Consumed Today: Protein ${totals.protein.toFixed(1)}g | Carbs ${totals.carbs.toFixed(1)}g | Fat ${totals.fat.toFixed(1)}g | Fiber ${totals.fiber.toFixed(1)}g
- Remaining Macro Deficit Budget: Protein ${remainingProtein.toFixed(1)}g | Carbs ${remainingCarbs.toFixed(1)}g | Fat ${remainingFat.toFixed(1)}g
- Meals Logged Today: ${foodLogs.map((f) => `${f.meal_slot} (${formatTo12Hour(f.time_consumed) || 'Logged'}): ${f.food_name} [${f.calories} kcal, ${f.protein_g}g P]`).join('; ') || 'No meals logged yet'}
- Daily Checklist Habits Done: ${compulsoryCompletedCount} of ${compulsoryItems.length} items
- Trailing 7-Day Total Intake Count: ${trailing7Logs.length} food items recorded`;
      } else {
        const monthStartDate = addDaysToLocalDate(selectedDate, -29);
        const monthlyLogs = await fetchHistoricalRangeLogs(monthStartDate, selectedDate);
        const totalMonthCals = monthlyLogs.reduce((acc, i) => acc + (Number(i.calories) || 0), 0);
        const totalMonthProtein = monthlyLogs.reduce((acc, i) => acc + (Number(i.protein_g) || 0), 0);
        const avgMonthCals = Math.round(totalMonthCals / 30);
        const avgMonthProtein = (totalMonthProtein / 30).toFixed(1);

        scopeDataPrompt = `SCOPE: MONTHLY RETROSPECTIVE (Past 30 Days: ${monthStartDate} to ${selectedDate})
- Daily Target Goal: ${targets.daily_calories} kcal/day | Daily Protein Target: ${targets.protein_grams}g/day
- 30-Day Average Daily Intake: ${avgMonthCals} kcal/day | Average Protein: ${avgMonthProtein}g/day
- Total Entries in 30 Days: ${monthlyLogs.length}`;
      }

      const prompt = `You are a clinical sports nutritionist and behavioral physique coach analyzing nutrition and body transformation data.

TIME-OF-DAY SENSITIVITY RULES:
- Late Night (e.g. >= 21:30 / 10:30 PM): Do NOT instruct the user to eat heavy meals right before bed. Acknowledge that dining is concluded, and frame any remaining macro deficiencies as an actionable gameplan for tomorrow's breakfast and lunch (e.g. front-loading 30g protein early).
- Midday (11:00 AM - 5:00 PM): Guide exact remaining lunch, snack, or dinner food swaps to hit remaining protein and calorie goals.
- Morning (< 11:00 AM): Guide energetic day pacing and protein distribution.

MULTI-DAY STREAK & CONSISTENCY RULES:
- If the user has repeatedly missed targets across trailing days, flag the pattern constructively. Warn against recovery lag or muscle catabolism and provide a gentle push to reset discipline.

BODY TRACKER & WEIGHT CORRELATION:
- Current Weight: ${userWeightKg} kg. Recent Weight Logs: ${JSON.stringify(recentWeightLogs.slice(0, 5))}.
- Correlate diet adherence directly with weight trajectory:
  - If in deficit and weight dropped: Validate steady fat loss and reinforce lean mass retention.
  - If adhering but weight stalled: Explain temporary water/glycogen retention so the user remains consistent.

${scopeDataPrompt}
Comparison Mode Active: ${comparisonEnabled ? 'YES (Compare against previous timeline benchmarks)' : 'NO'}

TASK:
Return ONLY a valid JSON object matching this schema:
{
  "alignment_score": integer (0 to 100),
  "status_headline": "Short punchy status headline",
  "time_context_analysis": "2 concise sentences evaluating current intake against the specific time of day (${currentTimeLocal}).",
  "multi_day_trend_analysis": "2 concise sentences evaluating consistency or calling out continuous multi-day gaps.",
  "body_weight_correlation": "1-2 concise sentences directly connecting calorie deficit/adherence with weight trend from the body tracker.",
  "actionable_recommendation": "1 specific immediate action or blueprint for tomorrow."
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
        const report: ScopeAuditReport = {
          scope: reportScope,
          is_comparison: comparisonEnabled,
          generation_time_str: currentTimeLocal,
          alignment_score: Math.min(100, Math.max(0, parseInt(parsed.alignment_score, 10) || 88)),
          status_headline: parsed.status_headline || `${reportScope.toUpperCase()} Nutrition Alignment Verified`,
          time_context_analysis: parsed.time_context_analysis || 'Intake timing is consistent with circadian recovery windows.',
          multi_day_trend_analysis: parsed.multi_day_trend_analysis || 'Macronutrient pacing supports steady metabolic health.',
          body_weight_correlation: parsed.body_weight_correlation || 'Caloric deficit aligns well with body weight reduction trends.',
          actionable_recommendation: parsed.actionable_recommendation || 'Prioritize your protein quota in your next meal window.',
        };

        setScopeReports((prev) => ({ ...prev, [reportScope]: report }));
        localStorage.setItem(`zeno_report_${reportScope}_${userId}_${selectedDate}`, JSON.stringify(report));
      }
    } catch (err) {
      console.error('Scope Report Generation Error:', err);
    } finally {
      setIsGeneratingAudit(false);
    }
  };

  const handleGenerateWeeklyDietPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsGeneratingPlan(true);

    try {
      const apiKey = getApiKey();
      if (!apiKey) {
        setShowSubscriptionModal(true);
        setIsGeneratingPlan(false);
        return;
      }

      const ai = new GoogleGenAI({ apiKey });
      const prompt = `You are a clinical sports nutritionist. Generate a tailored daily diet schedule from Start Date ${planStartDate} to End Date ${planEndDate} in timezone "${getUserTimezone()}".

USER TARGETS & CONSTRAINTS:
- Daily Energy Goal: ${targets.daily_calories} kcal/day
- Target Macros: Protein: ${targets.protein_grams}g | Carbs: ${targets.carbs_grams}g | Fat: ${targets.fat_grams}g | Fiber: ${targets.fiber_grams}g
- Primary Focus Goal: ${plannerGoal}
- Dietary Preferences & Staples: "${plannerFoodPref}"
- Daily Meal Frequency: ${plannerMealsPerDay} Meals / Day
- Daily Schedule Window: Wake up at ${wakeTime}, Sleep/Rest at ${bedTime}

PROGRAMMING RULES:
1. Valid meal slots to use: "Wake-up Drink / Snack", "Breakfast", "Morning Snack", "Lunch", "Afternoon Snack", "Pre-Workout", "Post-Workout", "Dinner".
2. Schedule meals evenly across waking hours between ${wakeTime} and ${bedTime}.
3. Ensure the last meal is placed 2.5 to 3 hours before ${bedTime} to optimize sleep and growth hormone.
4. Every main meal should contain at least 25-35g of bioavailable protein.
5. Generate an array for every day from ${planStartDate} onwards. Each day object must contain date_str in YYYY-MM-DD format.
6. Return 2 concise sentences of expert coaching comparison advice.

Return ONLY a JSON object:
{
  "coaching_advice": "2 concise sentences explaining why this meal structure optimizes fat loss and muscle recovery.",
  "days": [
    {
      "day_label": "Day 1 (${planStartDate})",
      "date_str": "${planStartDate}",
      "daily_focus": "Sustained Glycogen & High Leucine Protein",
      "total_calories": ${targets.daily_calories},
      "total_protein": ${targets.protein_grams},
      "total_carbs": ${targets.carbs_grams},
      "total_fat": ${targets.fat_grams},
      "meals": [
        {
          "meal_slot": "Wake-up Drink / Snack",
          "time_consumed": "06:45",
          "food_name": "Warm Lemon Water with Chia Seeds & Whey Shake",
          "portion_desc": "1 scoop in 250ml water",
          "unit_type": "count",
          "portion_value": 1,
          "calories": 140,
          "protein_g": 25.0,
          "carbs_g": 4.0,
          "fat_g": 2.0,
          "fiber_g": 2.0
        }
      ]
    }
  ]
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
        const parsedDays: DayDietPlan[] = (parsed.days || []).map((day: any, dIdx: number) => ({
          ...day,
          meals: (day.meals || []).map((m: any, mIdx: number) => ({
            ...m,
            id: `ai-diet-${dIdx}-${mIdx}-${Date.now()}`,
            is_logged: false,
          })),
        }));

        saveCachedWeeklyPlan(parsedDays);
        setAiCoachingAdvice(parsed.coaching_advice || '');
        localStorage.setItem(`zeno_diet_coaching_${userId}`, parsed.coaching_advice || '');

        const matchIdx = parsedDays.findIndex((d) => d.date_str === selectedDate);
        setSelectedDayPlanIndex(matchIdx !== -1 ? matchIdx : 0);
      }
    } catch (err) {
      console.error('AI Diet Plan Generation Error:', err);
    } finally {
      setIsGeneratingPlan(false);
    }
  };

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

    const updatedPlan = weeklyDietPlan.map((day) => ({
      ...day,
      meals: day.meals.map((m) => (m.id === meal.id ? { ...m, is_logged: true } : m)),
    }));
    saveCachedWeeklyPlan(updatedPlan);

    const dbPayload = {
      user_id: userId,
      ...payload,
      servings_count: payload.portion_value,
      weight_grams: payload.unit_type === 'grams' ? payload.portion_value : 100,
    };

    await supabase.from('food_logs').insert(dbPayload);
  };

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
      - User Swap Request: "${swapReason || 'Suggest a comparable macronutrient replacement'}"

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

        const updatedPlan = weeklyDietPlan.map((day) => ({
          ...day,
          meals: day.meals.map((m) => (m.id === swapMealItem.id ? replacement : m)),
        }));
        saveCachedWeeklyPlan(updatedPlan);

        setSwapMealItem(null);
        setSwapPrompt('');
      }
    } catch (err) {
      console.error('Meal swap error:', err);
    } finally {
      setIsSwappingMeal(false);
    }
  };

  const handleCompulsoryClick = (item: CompulsoryItem) => {
    const isCurrentlyDone = completedCompulsoryIds.has(item.id);

    if (isCurrentlyDone) {
      executeUntickCompulsory(item);
    } else {
      setPendingCompulsoryItem(item);
      setSelectedSlotForCompulsory('Wake-up Drink / Snack');
      setSelectedTimeForCompulsory(getLocalTimeString());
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
    let baseAmount = unitType === 'count' ? 1 : 100;
    let baseUnitNutrition = { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 };

    if (cachedItem) {
      const ratio = enteredVal / cachedItem.base_amount;
      nutrition = {
        calories: Math.round(cachedItem.calories * ratio),
        protein_g: Number((cachedItem.protein_g * ratio).toFixed(1)),
        carbs_g: Number((cachedItem.carbs_g * ratio).toFixed(1)),
        fat_g: Number((cachedItem.fat_g * ratio).toFixed(1)),
        fiber_g: Number((cachedItem.fiber_g * ratio).toFixed(1)),
      };
      baseUnitNutrition = {
        calories: cachedItem.calories,
        protein_g: cachedItem.protein_g,
        carbs_g: cachedItem.carbs_g,
        fat_g: cachedItem.fat_g,
        fiber_g: cachedItem.fiber_g,
      };
      baseAmount = cachedItem.base_amount;

      setLoggedFromCacheNotice(`⚡ Calculated from local memory for "${foodName}" (${enteredVal} ${unitType})`);
      setTimeout(() => setLoggedFromCacheNotice(null), 4000);
    } else {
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
          baseUnitNutrition = {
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
            ...baseUnitNutrition,
          });

          const ratio = enteredVal / baseAmount;
          nutrition = {
            calories: Math.round(baseUnitNutrition.calories * ratio),
            protein_g: Number((baseUnitNutrition.protein_g * ratio).toFixed(1)),
            carbs_g: Number((baseUnitNutrition.carbs_g * ratio).toFixed(1)),
            fat_g: Number((baseUnitNutrition.fat_g * ratio).toFixed(1)),
            fiber_g: Number((baseUnitNutrition.fiber_g * ratio).toFixed(1)),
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

    if (saveToLibraryChecked) {
      handleSaveToFoodLibrary({
        food_name: foodName.trim(),
        unit_type: unitType,
        base_amount: baseAmount,
        ...baseUnitNutrition,
      });
    }

    setIsLoggingFood(false);
    setFoodName('');
    setSaveToLibraryChecked(false);
  };

  const handleSelectFromLibrary = (libItem: LibraryFoodItem) => {
    setFoodName(libItem.food_name);
    setUnitType(libItem.unit_type);
    setPortionValue(String(libItem.base_amount));
    setShowLibraryPicker(false);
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

  const totals: MacroTotals = foodLogs.reduce(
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

  const currentReport = scopeReports[reportScope];

  return (
    <div className="space-y-4 sm:space-y-6">

      {/* 1. TOP: VERIFIED DAILY NUTRITION FACT */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-2">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
          <span className="text-xl shrink-0">🥗</span>
          <span className="text-xs sm:text-sm font-black uppercase tracking-wider text-emerald-700 leading-snug">
            Verified Daily Nutrition Fact — {todaysFact.category}
          </span>
        </div>
        <p className="text-xs sm:text-sm font-semibold text-slate-800 leading-relaxed italic">
          "{todaysFact.fact}"
        </p>
      </div>

      {/* 2. DIET LOG DATE SELECTOR */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-black text-slate-900">🥗 Diet Log Date:</span>
          <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
            {selectedDate}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs font-bold text-slate-600 shrink-0">Select Date:</label>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="w-full sm:w-auto px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 cursor-pointer"
          />
        </div>
      </div>

      {/* 3. DAILY CALORIE & MACRO TARGETS + ADAPTIVE MULTI-SCOPE AI REPORT ENGINE */}
      <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col items-center justify-center gap-2 border-b border-slate-100 pb-3 text-center">
          <div>
            <h2 className="text-lg sm:text-xl font-black text-slate-900 flex items-center justify-center gap-2">
              <span>📊</span>
              <span>Daily Calorie & Macro Targets</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">Calculated using Mifflin-St Jeor formula based on height & weight</p>
          </div>

          <div className="flex items-center justify-center gap-2 pt-1">
            <span className="text-xs font-bold text-slate-500">Pace:</span>
            <select
              value={transformationPace}
              onChange={(e) => {
                const newPace = e.target.value as 'light' | 'optimal' | 'aggressive';
                setTransformationPace(newPace);
                calculateLocalDietTargets(selectedDate, newPace);
              }}
              className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 cursor-pointer shadow-2xs"
            >
              <option value="light">Light (-300 kcal)</option>
              <option value="optimal">Optimal (-500 kcal)</option>
              <option value="aggressive">Aggressive (-750 kcal)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl space-y-1 col-span-2 md:col-span-1">
            <span className="text-[10px] font-black uppercase text-emerald-800 block">Calories</span>
            <span className="text-lg font-black text-emerald-950">{totals.cals} / {targets.daily_calories} kcal</span>
            <div className="w-full bg-emerald-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-emerald-600 h-full transition-all duration-300" style={{ width: `${Math.min(100, (totals.cals / targets.daily_calories) * 100)}%` }} />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1 col-span-1">
            <span className="text-[10px] font-black uppercase text-slate-500 block">Protein</span>
            <span className="text-lg font-black text-slate-900">{totals.protein.toFixed(1)} / {targets.protein_grams}g</span>
            <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-slate-800 h-full transition-all duration-300" style={{ width: `${Math.min(100, (totals.protein / targets.protein_grams) * 100)}%` }} />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1 col-span-1">
            <span className="text-[10px] font-black uppercase text-slate-500 block">Carbs</span>
            <span className="text-lg font-black text-slate-900">{totals.carbs.toFixed(1)} / {targets.carbs_grams}g</span>
            <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-slate-700 h-full transition-all duration-300" style={{ width: `${Math.min(100, (totals.carbs / targets.carbs_grams) * 100)}%` }} />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1 col-span-1">
            <span className="text-[10px] font-black uppercase text-slate-500 block">Fat</span>
            <span className="text-lg font-black text-slate-900">{totals.fat.toFixed(1)} / {targets.fat_grams}g</span>
            <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-amber-600 h-full transition-all duration-300" style={{ width: `${Math.min(100, (totals.fat / targets.fat_grams) * 100)}%` }} />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1 col-span-1">
            <span className="text-[10px] font-black uppercase text-slate-500 block">Fiber</span>
            <span className="text-lg font-black text-slate-900">{totals.fiber.toFixed(1)} / {targets.fiber_grams}g</span>
            <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-teal-600 h-full transition-all duration-300" style={{ width: `${Math.min(100, (totals.fiber / targets.fiber_grams) * 100)}%` }} />
            </div>
          </div>
        </div>

        {/* MULTI-SCOPE AI COACH REPORT SECTION */}
        <div className="pt-3 border-t border-slate-100 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-base">🤖</span>
              <span className="text-xs font-black uppercase tracking-wider text-slate-900">
                AI Coach Nutrition & Body Analytics Report
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => setReportScope('daily')}
                  className={`px-3 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                    reportScope === 'daily' ? 'bg-white text-slate-900 shadow-2xs font-black' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Daily Report
                </button>
                <button
                  type="button"
                  onClick={() => setReportScope('monthly')}
                  className={`px-3 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                    reportScope === 'monthly' ? 'bg-white text-slate-900 shadow-2xs font-black' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Monthly Report
                </button>
              </div>

              <label className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-50 hover:bg-slate-100 rounded-xl border border-slate-200 cursor-pointer select-none transition-all">
                <input
                  type="checkbox"
                  checked={comparisonEnabled}
                  onChange={(e) => setComparisonEnabled(e.target.checked)}
                  className="w-3.5 h-3.5 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500 cursor-pointer"
                />
                <span className="text-xs font-bold text-slate-700">Compare Trends</span>
              </label>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-500 font-medium">
              <span>⚖️ Sync with Body Tracker:</span>
              <span className="font-bold text-slate-800">{userWeightKg} kg</span>
              {recentWeightLogs.length > 1 && (
                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                  {recentWeightLogs[0].weight_kg <= recentWeightLogs[recentWeightLogs.length - 1].weight_kg ? '📉 On Track' : '📈 Tracked'}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleGenerateScopeReport}
              disabled={isGeneratingAudit}
              className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
            >
              <span>⚡</span>
              <span>{isGeneratingAudit ? `Analyzing Nutrition...` : currentReport ? `🔄 Refresh ${reportScope.toUpperCase()} Report` : `Generate ${reportScope.toUpperCase()} Report`}</span>
            </button>
          </div>

          {currentReport ? (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                <div className="flex items-center gap-2">
                  <span className="w-8 h-8 bg-emerald-100 text-emerald-900 font-black rounded-lg flex items-center justify-center text-xs">
                    {currentReport.alignment_score}%
                  </span>
                  <div>
                    <span className="text-xs font-black text-slate-900 block">{currentReport.status_headline}</span>
                    <span className="text-[10px] font-bold text-emerald-800">
                      🕒 Generated at {currentReport.generation_time_str} • {currentReport.scope.toUpperCase()} Evaluation {currentReport.is_comparison ? '• Comparison Mode Active' : ''}
                    </span>
                  </div>
                </div>

                <span className="text-[10px] font-bold bg-emerald-100/70 text-emerald-900 border border-emerald-200 px-2.5 py-1 rounded-lg self-start sm:self-auto uppercase">
                  {currentReport.scope} Synthesis
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-1">
                <div className="p-3 bg-white border border-slate-200 rounded-xl space-y-1 shadow-2xs">
                  <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 block">
                    1. Timing Context Analysis
                  </span>
                  <p className="text-xs text-slate-700 leading-relaxed font-medium">
                    {currentReport.time_context_analysis}
                  </p>
                </div>

                <div className="p-3 bg-white border border-slate-200 rounded-xl space-y-1 shadow-2xs">
                  <span className="text-[10px] font-black uppercase tracking-wider text-indigo-800 block">
                    2. Multi-Day Discipline
                  </span>
                  <p className="text-xs text-slate-700 leading-relaxed font-medium">
                    {currentReport.multi_day_trend_analysis}
                  </p>
                </div>

                <div className="p-3 bg-white border border-slate-200 rounded-xl space-y-1 shadow-2xs">
                  <span className="text-[10px] font-black uppercase tracking-wider text-teal-800 block">
                    3. Body Weight Correlation
                  </span>
                  <p className="text-xs text-slate-700 leading-relaxed font-medium">
                    {currentReport.body_weight_correlation}
                  </p>
                </div>

                <div className="p-3 bg-white border border-slate-200 rounded-xl space-y-1 shadow-2xs">
                  <span className="text-[10px] font-black uppercase tracking-wider text-amber-800 block">
                    4. Strategic Action Plan
                  </span>
                  <p className="text-xs text-slate-700 leading-relaxed font-medium">
                    {currentReport.actionable_recommendation}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-center space-y-1">
              <p className="text-xs font-bold text-slate-800">No {reportScope} report generated yet.</p>
              <p className="text-[11px] text-slate-500">Click "Generate {reportScope.toUpperCase()} Report" to receive time-sensitive nutrition insights and weight feedback.</p>
            </div>
          )}
        </div>
      </div>

      {/* 4. DAILY INTAKE CHECKLIST */}
      <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
              <span>📌</span>
              <span>Daily Intake Checklist</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              Ticking an item confirms meal slot/time and auto-logs pre-calculated macros ({compulsoryCompletedCount} / {compulsoryItems.length} Completed)
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setShowCompulsoryList(!showCompulsoryList)}
              className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-800 font-bold text-xs rounded-xl border border-slate-300 cursor-pointer transition-all shrink-0 flex items-center gap-2 shadow-2xs"
            >
              <span className="text-emerald-600 font-black">📋</span>
              <span>Daily Intake ({compulsoryCompletedCount}/{compulsoryItems.length})</span>
              <svg
                className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-200 ${showCompulsoryList ? 'rotate-180 text-emerald-600' : 'rotate-0'}`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
              </svg>
            </button>

            <button
              type="button"
              onClick={() => setShowAddCompulsoryModal(true)}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl cursor-pointer shrink-0 transition-all shadow-xs"
            >
              + Add Item
            </button>
          </div>
        </div>

        {compulsoryItems.length > 0 && (
          <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
            <div
              className="bg-emerald-600 h-full transition-all duration-500 rounded-full"
              style={{ width: `${compulsoryPct}%` }}
            />
          </div>
        )}

        {showCompulsoryList && (
          compulsoryItems.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 pt-2">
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
              No compulsory food items added yet. Click "+ Add Item" above to build your daily checklist.
            </p>
          )
        )}
      </div>

      {/* 5. LOG FOOD & CALCULATE MACROS (BROWSE LIBRARY EMBEDDED BEFORE ACTION BUTTON) */}
      <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
        <div className="border-b border-slate-100 pb-3">
          <h2 className="text-lg sm:text-xl font-black text-slate-900 flex items-center gap-2">
            <span>🍽️</span>
            <span>Log Food & Calculate Macros</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Record itemized foods with interactive line inputs, local memory caching, and nutrition tracking.
          </p>
        </div>

        {loggedFromCacheNotice && (
          <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold rounded-xl flex items-center gap-2">
            <span>⚡</span>
            <span>{loggedFromCacheNotice}</span>
          </div>
        )}

        <form onSubmit={handleAddFood} className="p-4 sm:p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-4 items-end">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                Meal Slot *
              </label>
              <select
                value={mealSlot}
                onChange={(e) => setMealSlot(e.target.value)}
                className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all cursor-pointer"
              >
                {MEAL_SLOTS.map((slot) => (
                  <option key={slot} value={slot}>{slot}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                Time (Optional)
              </label>
              <input
                type="time"
                value={mealTime}
                onChange={(e) => setMealTime(e.target.value)}
                className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
              />
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                Food Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Whey, Paneer, Rice"
                value={foodName}
                onChange={(e) => setFoodName(e.target.value)}
                className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
              />
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                Measurement Code *
              </label>
              <select
                value={unitType}
                onChange={(e) => {
                  const newUnit = e.target.value as 'count' | 'grams' | 'ml';
                  setUnitType(newUnit);
                  if (newUnit === 'count') setPortionValue('1');
                  else if (newUnit === 'grams') setPortionValue('150');
                  else if (newUnit === 'ml') setPortionValue('250');
                }}
                className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all cursor-pointer"
              >
                <option value="count">Count / Servings</option>
                <option value="grams">Grams (g)</option>
                <option value="ml">Milliliters (ml)</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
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
                className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={saveToLibraryChecked}
                onChange={(e) => setSaveToLibraryChecked(e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500 cursor-pointer"
              />
              <span className="text-xs font-bold text-slate-700 flex items-center gap-1">
                <span>⭐</span> Save this item to Food Library for quick re-use
              </span>
            </label>

            {/* ACTION BUTTONS GROUP: BROWSE FOOD LIBRARY PLACED DIRECTLY BEFORE LOG FOOD */}
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setShowLibraryPicker(true)}
                className="flex-1 sm:flex-initial px-4 py-2.5 bg-white hover:bg-slate-100 text-slate-800 font-bold text-xs rounded-xl border border-slate-300 cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs transition-all"
              >
                <span>📖</span>
                <span>Browse Food Library ({foodLibrary.length})</span>
              </button>

              <button
                type="submit"
                disabled={isLoggingFood}
                className="flex-1 sm:flex-initial px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                <span>+</span>
                <span>{isLoggingFood ? 'Analyzing Nutrition...' : 'Log Food & Calculate Macros'}</span>
              </button>
            </div>
          </div>
        </form>

        {/* NATURAL LANGUAGE FAST-LOG */}
        <div className="pt-2 border-t border-slate-100 space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-base">⚡</span>
            <span className="text-xs font-black uppercase tracking-wider text-slate-800">
              Natural Language Fast-Log
            </span>
          </div>

          <form onSubmit={handleNaturalLanguageLog} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Meal Slot
                </label>
                <select
                  value={naturalMealSlot}
                  onChange={(e) => setNaturalMealSlot(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all cursor-pointer"
                >
                  {MEAL_SLOTS.map((slot) => (
                    <option key={slot} value={slot}>{slot}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Meal Time (Optional)
                </label>
                <input
                  type="time"
                  value={naturalMealTime}
                  onChange={(e) => setNaturalMealTime(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <input
                type="text"
                required
                placeholder="e.g. 2 Idiyappam, 1 Sambar Vada, 2 Utthapam"
                value={naturalMealQuery}
                onChange={(e) => setNaturalMealQuery(e.target.value)}
                className="flex-1 bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
              />
              <button
                type="submit"
                disabled={isParsingNaturalText}
                className="px-5 py-2.5 bg-slate-900 hover:bg-black text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50 shrink-0"
              >
                {isParsingNaturalText ? 'AI Parsing...' : '⚡ Quick Parse & Log'}
              </button>
            </div>
          </form>
        </div>

        {/* LOGGED INTAKE GROUPED BY MEAL SLOT */}
        <div className="space-y-4 pt-2 border-t border-slate-100">
          <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 pb-1">
            Logged Meals for {selectedDate}
          </h3>

          {MEAL_SLOTS.map((slot) => {
            const items = foodLogs.filter((item) => item.meal_slot === slot);
            if (items.length === 0) return null;

            const slotCals = items.reduce((acc, i) => acc + (Number(i.calories) || 0), 0);
            const isCollapsed = !!collapsedMealSlots[slot];

            return (
              <div key={slot} className="space-y-2">
                <div
                  onClick={() => setCollapsedMealSlots((prev) => ({ ...prev, [slot]: !isCollapsed }))}
                  className="flex items-center justify-between bg-slate-100 hover:bg-slate-200/90 px-4 py-2.5 rounded-xl cursor-pointer transition-all select-none border border-slate-200/60 shadow-2xs"
                >
                  <div className="flex items-center gap-2.5">
                    <svg
                      className={`w-4 h-4 text-slate-500 transition-transform duration-200 ${isCollapsed ? '-rotate-90' : 'rotate-0 text-emerald-700'}`}
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
                    </svg>
                    <span className="text-xs font-black text-slate-800 uppercase tracking-wider">{slot}</span>
                    <span className="text-[10px] font-bold text-slate-600 bg-white px-2 py-0.5 rounded-full border border-slate-200 shadow-2xs">
                      {items.length}
                    </span>
                  </div>

                  <span className="text-xs font-bold text-emerald-900 bg-emerald-100/90 px-2.5 py-1 rounded-lg">
                    {slotCals} kcal
                  </span>
                </div>

                {!isCollapsed && (
                  <div className="space-y-2 pl-1 sm:pl-2 pt-1">
                    {items.map((item, idx) => (
                      <div
                        key={item.id || `${item.food_name}-${idx}`}
                        className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">{item.food_name}</span>
                            <span className="text-[10px] font-bold text-slate-600 bg-slate-200/80 px-2 py-0.5 rounded-md">
                              {formatPortionValue(item.portion_value, item.unit_type)}
                            </span>
                            {item.time_consumed && (
                              <span className="text-[10px] font-bold bg-slate-200 text-slate-700 px-2 py-0.5 rounded-md">
                                🕒 {formatTo12Hour(item.time_consumed)}
                              </span>
                            )}
                          </div>

                          <span className="text-xs font-black text-emerald-900 bg-emerald-100/90 px-2.5 py-1 rounded-lg shrink-0">
                            {item.calories} kcal
                          </span>
                        </div>

                        <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 pt-2 border-t border-slate-200/60 text-xs">
                          <span className="text-[10px] font-bold text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                            P: {item.protein_g}g | C: {item.carbs_g}g | F: {item.fat_g}g | Fiber: {item.fiber_g}g
                          </span>

                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                handleSaveToFoodLibrary({
                                  food_name: item.food_name,
                                  unit_type: item.unit_type,
                                  base_amount: item.portion_value,
                                  calories: item.calories,
                                  protein_g: item.protein_g,
                                  carbs_g: item.carbs_g,
                                  fat_g: item.fat_g,
                                  fiber_g: item.fiber_g,
                                });
                                alert(`"${item.food_name}" saved to Food Library!`);
                              }}
                              className="text-xs font-bold text-amber-700 hover:text-amber-900 cursor-pointer flex items-center gap-1"
                              title="Add to permanent library"
                            >
                              ⭐ Save
                            </button>

                            <button
                              type="button"
                              onClick={() => openEditLogModal(item)}
                              className="text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                              Edit
                            </button>

                            <button
                              type="button"
                              onClick={() => deleteFoodLog(item)}
                              className="text-xs font-bold text-rose-500 hover:text-rose-700 cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {foodLogs.length === 0 && (
            <p className="text-xs text-slate-400 py-3 text-center">No meals logged for this date.</p>
          )}
        </div>
      </div>

      {/* SUB-TAB SLIDER/SEGMENTED CONTROL */}
      <div className="p-1.5 bg-slate-100 rounded-2xl border border-slate-200 grid grid-cols-2 gap-1.5 shadow-2xs">
        <button
          type="button"
          onClick={() => setActiveSubTab('tracker')}
          className={`py-2.5 px-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 text-center ${
            activeSubTab === 'tracker'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <span>🍽️</span>
          <span className="truncate">Daily Intake Logger</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('ai_plan')}
          className={`py-2.5 px-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 text-center ${
            activeSubTab === 'ai_plan'
              ? 'bg-emerald-600 text-white shadow-xs'
              : 'bg-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <span>🤖</span>
          <span className="truncate">AI Weekly Planner</span>
        </button>
      </div>

      {/* 6. SUB-TAB CONTENT: AI WEEKLY DIET PLANNER VIEW */}
      {activeSubTab === 'ai_plan' && (
        <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
          <div className="border-b border-slate-100 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-lg sm:text-xl font-black text-slate-900 flex items-center gap-2">
                <span>🤖</span>
                <span>AI Multi-Day Diet Schedule Generator</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Generate a tailored multi-day diet schedule adhering to your calorie & macro limits, wake/sleep schedule, and dietary preferences.
              </p>
            </div>
            <span className="self-start sm:self-auto text-xs font-bold text-emerald-800 bg-emerald-50 px-3 py-1 rounded-xl border border-emerald-200 shrink-0">
              Daily Target: {targets.daily_calories} kcal
            </span>
          </div>

          <form onSubmit={handleGenerateWeeklyDietPlan} className="p-4 sm:p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Start Date (From) *
                </label>
                <input
                  type="date"
                  required
                  value={planStartDate}
                  onChange={(e) => setPlanStartDate(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all cursor-pointer"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  End Date (To) *
                </label>
                <input
                  type="date"
                  required
                  value={planEndDate}
                  onChange={(e) => setPlanEndDate(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all cursor-pointer"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Primary Transformation Goal *
                </label>
                <select
                  value={plannerGoal}
                  onChange={(e) => setPlannerGoal(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all cursor-pointer"
                >
                  <option value="Fat Loss & Muscle Retention">Fat Loss & Muscle Retention</option>
                  <option value="Lean Muscle Hypertrophy">Lean Muscle Hypertrophy</option>
                  <option value="Body Recomposition">Body Recomposition</option>
                  <option value="Endurance & Performance">Endurance & Performance</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Meals Per Day *
                </label>
                <select
                  value={plannerMealsPerDay}
                  onChange={(e) => setPlannerMealsPerDay(Number(e.target.value))}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all cursor-pointer"
                >
                  <option value={3}>3 Meals (Standard)</option>
                  <option value={4}>4 Meals (Recommended)</option>
                  <option value={5}>5 Meals (High Frequency)</option>
                  <option value={6}>6 Meals (Athletic Split)</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Wake-Up Time *
                </label>
                <input
                  type="time"
                  required
                  value={wakeTime}
                  onChange={(e) => setWakeTime(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Bed / Rest Time *
                </label>
                <input
                  type="time"
                  required
                  value={bedTime}
                  onChange={(e) => setBedTime(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Dietary Preferences & Preferred Food Staples *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. South Indian, High Protein, Eggs, Paneer, Rice, Sambar, Chicken, Curd"
                  value={plannerFoodPref}
                  onChange={(e) => setPlannerFoodPref(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
                />
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={isGeneratingPlan}
                className="w-full sm:w-auto px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {isGeneratingPlan ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Gemini 3.5 generating multi-day diet plan... ({generationSeconds}s)</span>
                  </>
                ) : (
                  '⚡ Generate Multi-Day Diet Schedule'
                )}
              </button>
            </div>
          </form>

          {aiCoachingAdvice && (
            <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 block">
                💡 Gemini AI Nutrition Strategy & Rationale
              </span>
              <p className="text-xs font-semibold text-slate-800 leading-relaxed italic">
                "{aiCoachingAdvice}"
              </p>
            </div>
          )}

          {weeklyDietPlan.length > 0 ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
                {weeklyDietPlan.map((day, idx) => (
                  <button
                    key={day.day_label || idx}
                    type="button"
                    onClick={() => setSelectedDayPlanIndex(idx)}
                    className={`px-4 py-2.5 rounded-xl text-xs font-black whitespace-nowrap transition-all border cursor-pointer ${
                      selectedDayPlanIndex === idx
                        ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'
                    }`}
                  >
                    {day.day_label || `Day ${idx + 1}`}
                  </button>
                ))}
              </div>

              {weeklyDietPlan[selectedDayPlanIndex] && (
                <div className="p-4 sm:p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
                    <div>
                      <h3 className="text-base font-black text-slate-900">
                        {weeklyDietPlan[selectedDayPlanIndex].day_label}
                      </h3>
                      <p className="text-xs text-slate-500 font-medium">
                        Focus: <span className="font-bold text-emerald-800">{weeklyDietPlan[selectedDayPlanIndex].daily_focus}</span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                      <span className="px-2.5 py-1 bg-emerald-100 text-emerald-900 rounded-lg">
                        🔥 {weeklyDietPlan[selectedDayPlanIndex].total_calories || targets.daily_calories} kcal
                      </span>
                      <span className="px-2.5 py-1 bg-slate-200 text-slate-800 rounded-lg">
                        P: {weeklyDietPlan[selectedDayPlanIndex].total_protein || targets.protein_grams}g
                      </span>
                      <span className="px-2.5 py-1 bg-slate-200 text-slate-800 rounded-lg">
                        C: {weeklyDietPlan[selectedDayPlanIndex].total_carbs || targets.carbs_grams}g
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {weeklyDietPlan[selectedDayPlanIndex].meals.map((meal) => (
                      <div
                        key={meal.id}
                        className={`p-4 rounded-xl border transition-all space-y-2 flex flex-col justify-between ${
                          meal.is_logged ? 'bg-emerald-50/50 border-emerald-300 opacity-70' : 'bg-white border-slate-200'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                              {meal.meal_slot} • 🕒 {formatTo12Hour(meal.time_consumed)}
                            </span>
                            <span className="text-[10px] font-bold text-emerald-900 bg-emerald-100 px-2 py-0.5 rounded">
                              {meal.calories} kcal
                            </span>
                          </div>
                          <span className="text-xs font-bold text-slate-900 block leading-snug">{meal.food_name}</span>
                          <span className="text-[11px] font-medium text-slate-500 block">{meal.portion_desc}</span>
                          <span className="text-[10px] font-bold text-emerald-800 block">
                            P: {meal.protein_g}g | C: {meal.carbs_g}g | F: {meal.fat_g}g
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                          {!meal.is_logged ? (
                            <button
                              type="button"
                              onClick={() => handleLogAiPlanMeal(meal)}
                              className="flex-1 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] rounded-lg shadow-2xs cursor-pointer transition-all text-center"
                            >
                              ✓ Eat & Log Meal
                            </button>
                          ) : (
                            <span className="text-[11px] font-bold text-emerald-800 italic">Logged to Today ✓</span>
                          )}

                          <button
                            type="button"
                            onClick={() => setSwapMealItem(meal)}
                            className="px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer"
                            title="Request alternative meal from AI"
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
          ) : (
            <p className="text-xs text-slate-400 py-6 text-center">
              Choose your target date range and click "Generate Multi-Day Diet Schedule" to create your tailored roadmap.
            </p>
          )}
        </div>
      )}

      {/* 8. BOTTOM: INTERACTIVE "WHY & HOW?" USER GUIDE CARDS */}
      <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div
          onClick={() => setShowWhyHowSection(!showWhyHowSection)}
          className="flex items-center justify-between gap-3 cursor-pointer select-none"
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span className="text-lg shrink-0">💡</span>
            <h3 className="text-xs sm:text-sm font-black text-slate-800 leading-snug">
              Understand the Diet Protocol: Why It Matters & How to Win
            </h3>
          </div>
          <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-xl border border-emerald-200 shrink-0 whitespace-nowrap">
            {showWhyHowSection ? 'Hide Guide ▲' : 'Read Guide ▼'}
          </span>
        </div>

        {showWhyHowSection && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-100">
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
              <span className="text-xs font-black uppercase tracking-wider text-emerald-800 block">
                1. Step 1: Log & Tick Daily Meals
              </span>
              <p className="text-xs text-slate-600 font-medium leading-relaxed">
                Check items off your <strong>Daily Intake Checklist</strong> or use the <strong>Intake Logger</strong> to instantly log food. Real-time macro progress bars ensure you hit your Protein, Carb, and Fat goals without guesswork.
              </p>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
              <span className="text-xs font-black uppercase tracking-wider text-indigo-800 block">
                2. Step 2: Swap & Save Staples
              </span>
              <p className="text-xs text-slate-600 font-medium leading-relaxed">
                Need meal alternatives? Use the <strong>🔄 Swap</strong> button in the AI planner for matching macro substitutes. Click <strong>⭐ Save</strong> on logged foods to store them in your permanent Food Library.
              </p>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
              <span className="text-xs font-black uppercase tracking-wider text-amber-800 block">
                3. The 'Why': Why Diet Tracking Matters
              </span>
              <p className="text-xs text-slate-600 font-medium leading-relaxed">
                Consistency beats intensity. Precise logging prevents hidden caloric creep, guarantees high protein intake (~2.0g/kg) to protect muscle mass during deficits, and keeps metabolic health optimal.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* MODAL: FOOD LIBRARY PICKER */}
      {showLibraryPicker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-xl space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div>
                <h3 className="text-base font-black text-slate-900">Custom Food Library</h3>
                <p className="text-xs text-slate-500">Pick any pre-calculated staple to fill the logger instantly.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowLibraryPicker(false)}
                className="text-slate-400 hover:text-slate-600 font-black text-sm cursor-pointer p-1"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2">
              {foodLibrary.map((item, idx) => (
                <div
                  key={item.id || idx}
                  className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-3 hover:border-emerald-400 transition-all"
                >
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-slate-900 block truncate">{item.food_name}</span>
                    <span className="text-[10px] font-semibold text-slate-500 block">
                      Base: {item.base_amount} {item.unit_type} • 🔥 {item.calories} kcal (P: {item.protein_g}g | C: {item.carbs_g}g | F: {item.fat_g}g)
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSelectFromLibrary(item)}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg shadow-2xs cursor-pointer shrink-0"
                  >
                    Select
                  </button>
                </div>
              ))}

              {foodLibrary.length === 0 && (
                <p className="text-xs text-slate-400 py-4 text-center">
                  No items in library yet. Check "Save to Food Library" when logging a food to save it here.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: REQUEST MEAL ALTERNATE SWAP */}
      {swapMealItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-xl space-y-4">
            <div className="border-b border-slate-100 pb-2">
              <h3 className="text-base font-black text-slate-900">Request Meal Alternate</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Swapping: <strong>{swapMealItem.food_name}</strong> ({swapMealItem.calories} kcal)
              </p>
            </div>

            <form onSubmit={handleSwapAiMeal} className="space-y-4">
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Why do you need a swap? / Preferred Substitute
                </label>
                <input
                  type="text"
                  placeholder="e.g. Don't have eggs / Want a quick liquid meal instead"
                  value={swapReason}
                  onChange={(e) => setSwapPrompt(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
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

      {/* MODAL: CONFIRM MEAL SLOT & TIME FOR COMPULSORY ITEM */}
      {pendingCompulsoryItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-xl space-y-4">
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
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Which Meal Slot? *
                </label>
                <select
                  value={selectedSlotForCompulsory}
                  onChange={(e) => setSelectedSlotForCompulsory(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all cursor-pointer"
                >
                  {MEAL_SLOTS.map((slot) => (
                    <option key={slot} value={slot}>{slot}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Meal Time (Optional)
                </label>
                <input
                  type="time"
                  value={selectedTimeForCompulsory}
                  onChange={(e) => setSelectedTimeForCompulsory(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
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

      {/* MODAL: ADD COMPULSORY ITEM */}
      {showAddCompulsoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-lg font-black text-slate-900">
                Add to Daily Intake Checklist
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

            <form onSubmit={handleAddCompulsoryItem} className="space-y-4">
              {compulsoryAddMode === 'natural' ? (
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                    Describe Item in Natural Language *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 1 scoop whey protein, 2 boiled eggs, 250ml milk"
                    value={naturalCompulsoryQuery}
                    onChange={(e) => setNaturalCompulsoryQuery(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
                  />
                  <p className="text-[10px] text-slate-400 mt-1 font-medium">
                    Gemini AI will parse name, quantity, unit, and calculate macros once to save to your checklist.
                  </p>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                      Item Name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Creatine / Almonds / Whey Protein"
                      value={newCompulsoryName}
                      onChange={(e) => setNewCompulsoryName(e.target.value)}
                      className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                        Measurement Unit *
                      </label>
                      <select
                        value={newCompulsoryUnit}
                        onChange={(e) => setNewCompulsoryUnit(e.target.value as any)}
                        className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all cursor-pointer"
                      >
                        <option value="count">Count / Servings</option>
                        <option value="grams">Grams (g)</option>
                        <option value="ml">Milliliters (ml)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                        Portion Value *
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        required
                        value={newCompulsoryValue}
                        onChange={(e) => setNewCompulsoryValue(e.target.value)}
                        className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none transition-all"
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

      {/* MODAL: EDIT LOGGED INTAKE ITEM */}
      {editingLogItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-black text-slate-900 border-b border-slate-100 pb-2">
              Edit Logged Food Item
            </h3>

            <form onSubmit={handleSaveEditedLogItem} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                    Meal Slot *
                  </label>
                  <select
                    value={editMealSlot}
                    onChange={(e) => setEditMealSlot(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1 text-xs font-bold text-slate-900 outline-none cursor-pointer"
                  >
                    {MEAL_SLOTS.map((slot) => (
                      <option key={slot} value={slot}>{slot}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                    Time (Optional)
                  </label>
                  <input
                    type="time"
                    value={editMealTime}
                    onChange={(e) => setEditMealTime(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1 text-xs font-bold text-slate-900 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Food Name *
                </label>
                <input
                  type="text"
                  required
                  value={editFoodName}
                  onChange={(e) => setEditFoodName(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                    Unit Mode *
                  </label>
                  <select
                    value={editUnitType}
                    onChange={(e) => setEditUnitType(e.target.value as any)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none cursor-pointer"
                  >
                    <option value="count">Count / Servings</option>
                    <option value="grams">Grams (g)</option>
                    <option value="ml">Milliliters (ml)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                    Quantity / Portion *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={editPortionValue}
                    onChange={(e) => setEditPortionValue(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none"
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

      {/* MODAL: ZENO PRO SUBSCRIPTION / AI LIMIT MODAL */}
      {showSubscriptionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 p-6 sm:p-7 shadow-2xl space-y-5 text-center">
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
                <span className="text-emerald-600">✓</span> Unlimited AI Multi-Day & Weekly Meal Plan Generations
              </div>
              <div className="flex items-center gap-2">
                <span className="text-emerald-600">✓</span> Instant Natural Language Quick-Log & Food Library Sync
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