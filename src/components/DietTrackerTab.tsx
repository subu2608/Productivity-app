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
}

interface GeneratedConstituentItem {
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
  meals: GeneratedConstituentItem[];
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

interface WorkoutSummaryItem {
  id: string;
  exercise_name: string;
  sets_completed: number;
}

interface ScopeAuditReport {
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

const PROTEIN_STAPLE_PRESETS = [
  { id: 'eggs', label: '🥚 Whole & White Eggs', query: 'Whole eggs, egg whites' },
  { id: 'paneer', label: '🥛 Low-Fat Paneer', query: 'Low-fat paneer' },
  { id: 'whey', label: '🥤 Whey Protein', query: 'Whey protein isolate' },
  { id: 'soya', label: '🌱 Soya Chunks', query: 'Dry soya chunks' },
  { id: 'sprouts', label: '🥣 Sprouted Moong & Chana', query: 'Sprouted moong, boiled kala chana' },
  { id: 'chicken', label: '🍗 Chicken Breast', query: 'Skinless chicken breast' },
  { id: 'curd', label: '🍶 Greek Yogurt / Curd', query: 'Low-fat curd, Greek yogurt' },
  { id: 'fish', label: '🐟 Fish / Seafood', query: 'White fish, rohu, salmon' },
];

const STANDARD_FOOD_DATABASE: Record<string, { unit: 'count' | 'grams' | 'ml'; baseAmount: number; calories: number; protein: number; carbs: number; fat: number; fiber: number }> = {
  'cooked rice': { unit: 'grams', baseAmount: 100, calories: 130, protein: 2.7, carbs: 28.2, fat: 0.3, fiber: 0.4 },
  'cooked white rice': { unit: 'grams', baseAmount: 100, calories: 130, protein: 2.7, carbs: 28.2, fat: 0.3, fiber: 0.4 },
  'boiled rice': { unit: 'grams', baseAmount: 100, calories: 130, protein: 2.7, carbs: 28.2, fat: 0.3, fiber: 0.4 },
  'cooked brown rice': { unit: 'grams', baseAmount: 100, calories: 111, protein: 2.6, carbs: 23.0, fat: 0.9, fiber: 1.8 },
  'raw rice': { unit: 'grams', baseAmount: 100, calories: 360, protein: 7.0, carbs: 78.0, fat: 0.6, fiber: 1.3 },
  'boiled egg': { unit: 'count', baseAmount: 1, calories: 74, protein: 6.3, carbs: 0.4, fat: 5.0, fiber: 0 },
  'whole egg': { unit: 'count', baseAmount: 1, calories: 74, protein: 6.3, carbs: 0.4, fat: 5.0, fiber: 0 },
  'egg white': { unit: 'count', baseAmount: 1, calories: 17, protein: 3.6, carbs: 0.2, fat: 0.1, fiber: 0 },
  'whey protein': { unit: 'count', baseAmount: 1, calories: 125, protein: 24.0, carbs: 3.0, fat: 1.5, fiber: 0 },
  'paneer': { unit: 'grams', baseAmount: 100, calories: 265, protein: 18.3, carbs: 3.4, fat: 20.8, fiber: 0 },
  'low fat paneer': { unit: 'grams', baseAmount: 100, calories: 175, protein: 25.0, carbs: 4.0, fat: 6.0, fiber: 0 },
  'soya chunks': { unit: 'grams', baseAmount: 100, calories: 345, protein: 52.0, carbs: 33.0, fat: 0.5, fiber: 13.0 },
  'chicken breast': { unit: 'grams', baseAmount: 100, calories: 165, protein: 31.0, carbs: 0, fat: 3.6, fiber: 0 },
  'roti': { unit: 'count', baseAmount: 1, calories: 105, protein: 3.2, carbs: 20.0, fat: 1.5, fiber: 2.5 },
  'chapati': { unit: 'count', baseAmount: 1, calories: 105, protein: 3.2, carbs: 20.0, fat: 1.5, fiber: 2.5 },
  'oats': { unit: 'grams', baseAmount: 100, calories: 389, protein: 16.9, carbs: 66.3, fat: 6.9, fiber: 10.6 },
  'milk': { unit: 'ml', baseAmount: 100, calories: 62, protein: 3.2, carbs: 4.8, fat: 3.5, fiber: 0 },
  'curd': { unit: 'grams', baseAmount: 100, calories: 61, protein: 3.5, carbs: 4.7, fat: 3.3, fiber: 0 },
  'boiled chana': { unit: 'grams', baseAmount: 100, calories: 164, protein: 8.9, carbs: 27.4, fat: 2.6, fiber: 7.6 },
  'moong sprouts': { unit: 'grams', baseAmount: 100, calories: 30, protein: 3.0, carbs: 5.9, fat: 0.2, fiber: 1.8 },
  'idli': { unit: 'count', baseAmount: 1, calories: 65, protein: 2.0, carbs: 12.0, fat: 0.2, fiber: 0.8 },
  'dosa': { unit: 'count', baseAmount: 1, calories: 135, protein: 3.0, carbs: 23.0, fat: 3.5, fiber: 1.0 },
};

export function parseFoodQuery(rawText: string): { cleanName: string; quantity: number; unit: 'count' | 'grams' | 'ml' } {
  let text = rawText.trim();
  let quantity = 1;
  let unit: 'count' | 'grams' | 'ml' = 'count';

  const gramsMatch = text.match(/^(\d+(\.\d+)?)\s*(g|gm|grams|gram)\b/i) || text.match(/\b(\d+(\.\d+)?)\s*(g|gm|grams|gram)\b/i);
  if (gramsMatch) {
    quantity = parseFloat(gramsMatch[1]) || 100;
    unit = 'grams';
    text = text.replace(gramsMatch[0], '').trim();
  } else {
    const mlMatch = text.match(/^(\d+(\.\d+)?)\s*(ml|milliliters|millilitres)\b/i) || text.match(/\b(\d+(\.\d+)?)\s*(ml|milliliters|millilitres)\b/i);
    if (mlMatch) {
      quantity = parseFloat(mlMatch[1]) || 250;
      unit = 'ml';
      text = text.replace(mlMatch[0], '').trim();
    } else {
      const countMatch = text.match(/^(\d+(\.\d+)?)\s*(x|nos|piece|pieces|scoop|scoops|cup|cups|serving|servings)?\b/i);
      if (countMatch && !isNaN(parseFloat(countMatch[1]))) {
        quantity = parseFloat(countMatch[1]);
        unit = 'count';
        text = text.replace(countMatch[0], '').trim();
      }
    }
  }

  text = text.replace(/^of\s+/i, '').replace(/^[-,]\s*/, '').trim();
  return {
    cleanName: text || rawText.trim(),
    quantity: quantity > 0 ? quantity : 1,
    unit,
  };
}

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
    daily_calories: 2199,
    protein_grams: 150,
    carbs_grams: 180,
    fat_grams: 60,
    fiber_grams: 30,
  });
  const [transformationPace, setTransformationPace] = useState<'light' | 'optimal' | 'aggressive'>('optimal');
  const [foodLogs, setFoodLogs] = useState<FoodLogItem[]>([]);
  const [userWeightKg, setUserWeightKg] = useState<number>(75);
  const [recentWeightLogs, setRecentWeightLogs] = useState<WeightRecord[]>([]);
  const [todayWorkouts, setTodayWorkouts] = useState<WorkoutSummaryItem[]>([]);

  // Hierarchical Expansion States (CLOSED BY DEFAULT)
  const [isAiReportExpanded, setIsAiReportExpanded] = useState<boolean>(false);
  const [isChecklistExpanded, setIsChecklistExpanded] = useState<boolean>(false);
  const [isIntakeLoggerExpanded, setIsIntakeLoggerExpanded] = useState<boolean>(false);
  const [isAiPlannerExpanded, setIsAiPlannerExpanded] = useState<boolean>(false);
  const [isLoggedMealsExpanded, setIsLoggedMealsExpanded] = useState<boolean>(false);
  const [collapsedMealSlots, setCollapsedMealSlots] = useState<Record<string, boolean>>({});

  // AI Coach Report State
  const [dailyReport, setDailyReport] = useState<ScopeAuditReport | null>(null);
  const [isGeneratingAudit, setIsGeneratingAudit] = useState<boolean>(false);

  // Daily Compulsory Intake Checklist State
  const [compulsoryItems, setCompulsoryItems] = useState<CompulsoryItem[]>([]);
  const [completedCompulsoryIds, setCompletedCompulsoryIds] = useState<Set<string>>(new Set());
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

  // Interactive Single Item Logger State
  const [mealSlot, setMealSlot] = useState<string>('Breakfast');
  const [mealTime, setMealTime] = useState<string>('');
  const [foodName, setFoodName] = useState<string>('');
  const [unitType, setUnitType] = useState<'count' | 'grams' | 'ml'>('count');
  const [portionValue, setPortionValue] = useState<string>('1');
  const [saveToLibraryChecked, setSaveToLibraryChecked] = useState<boolean>(false);
  const [isLoggingFood, setIsLoggingFood] = useState<boolean>(false);
  const [loggedFromCacheNotice, setLoggedFromCacheNotice] = useState<string | null>(null);

  // Natural Language Fast-Log State
  const [naturalMealSlot, setNaturalMealSlot] = useState<string>('Breakfast');
  const [naturalMealTime, setNaturalMealTime] = useState<string>('');
  const [naturalMealQuery, setNaturalMealQuery] = useState<string>('');
  const [isParsingNaturalText, setIsParsingNaturalText] = useState<boolean>(false);

  // Custom Food Library State
  const [foodLibrary, setFoodLibrary] = useState<LibraryFoodItem[]>([]);
  const [showLibraryPicker, setShowLibraryPicker] = useState<boolean>(false);

  // AI Diet Schedule Planner State
  const [planStartDate, setPlanStartDate] = useState<string>(() => getLocalDateString());
  const [planEndDate, setPlanEndDate] = useState<string>(() => addDaysToLocalDate(getLocalDateString(), 6));
  const [plannerGoal, setPlannerGoal] = useState<string>('Lean Muscle Hypertrophy & Protein Anchor');
  const [selectedProteinStaples, setSelectedProteinStaples] = useState<string[]>([
    'Whole eggs, egg whites',
    'Low-fat paneer',
    'Whey protein isolate',
    'Dry soya chunks',
  ]);
  const [customProteinInput, setCustomProteinInput] = useState<string>('Sprouted moong, Greek yogurt, Boiled chana');
  const [wakeTime, setWakeTime] = useState<string>('06:30');
  const [bedTime, setBedTime] = useState<string>('22:30');
  const [plannerMealsPerDay, setPlannerMealsPerDay] = useState<number>(4);
  const [isGeneratingPlan, setIsGeneratingPlan] = useState<boolean>(false);
  const [generationSeconds, setGenerationSeconds] = useState<number>(0);
  const [weeklyDietPlan, setWeeklyDietPlan] = useState<DayDietPlan[]>([]);
  const [selectedDayPlanIndex, setSelectedDayPlanIndex] = useState<number>(0);
  const [aiCoachingAdvice, setAiCoachingAdvice] = useState<string | null>(null);

  // Individual Meal Swap State
  const [swapTargetItem, setSwapTargetItem] = useState<GeneratedConstituentItem | null>(null);
  const [swapReason, setSwapReason] = useState<string>('');
  const [isSwappingItem, setIsSwappingItem] = useState<boolean>(false);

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

  // Educational "Why & How?" State
  const [showWhyHowSection, setShowWhyHowSection] = useState<boolean>(false);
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
    fetchTodayWorkouts(selectedDate);
    fetchCompulsoryChecklist(selectedDate);
    fetchFoodLibrary();
    loadCachedWeeklyPlan();
    loadCachedReport(selectedDate);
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

  const loadCachedReport = (dateStr: string) => {
    const dailyCached = localStorage.getItem(`zeno_report_daily_${userId}_${dateStr}`);
    setDailyReport(dailyCached ? JSON.parse(dailyCached) : null);
  };

  const fetchBodyWeightLogs = async () => {
    try {
      const { data } = await supabase
        .from('body_metrics')
        .select('log_date, weight_kg, transformation_pace')
        .eq('user_id', userId)
        .order('log_date', { ascending: false })
        .limit(10);

      if (data && data.length > 0) {
        setRecentWeightLogs(data);
        const parsedWeight = parseFloat(String(data[0].weight_kg));
        if (!isNaN(parsedWeight) && parsedWeight > 0) {
          setUserWeightKg(parsedWeight);
        }
        if (data[0].transformation_pace) {
          setTransformationPace(data[0].transformation_pace);
        }
      }
    } catch (e) {
      console.warn('Body weight logs note:', e);
    }
  };

  const fetchTodayWorkouts = async (dateStr: string) => {
    try {
      const { data } = await supabase
        .from('compulsory_workout_logs')
        .select('item_id, is_completed, workout_items(item_name, sets_reps_desc)')
        .eq('user_id', userId)
        .eq('log_date', dateStr)
        .eq('is_completed', true);

      if (data && data.length > 0) {
        setTodayWorkouts(
          data.map((w: any) => ({
            id: w.item_id,
            exercise_name: w.workout_items?.item_name || 'Training Session',
            sets_completed: 1,
          }))
        );
      } else {
        setTodayWorkouts([]);
      }
    } catch (e) {
      setTodayWorkouts([]);
    }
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
      }
    } catch (e) {}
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

    const { data } = await supabase.from('food_library').upsert(payload, { onConflict: 'user_id,food_name' }).select().single();
    if (data) {
      setFoodLibrary((prev) => [...prev.filter((f) => f.food_name.toLowerCase() !== payload.food_name.toLowerCase()), data]);
    }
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
        daily_calories: Number(data.daily_calories),
        protein_grams: Number(data.protein_grams),
        carbs_grams: Number(data.carbs_grams),
        fat_grams: Number(data.fat_grams),
        fiber_grams: Number(data.fiber_grams),
      });
    }
  };

  const fetchFoodLogs = async (dateStr: string) => {
    const { data, error } = await supabase
      .from('food_logs')
      .select('*')
      .eq('user_id', userId)
      .eq('log_date', dateStr)
      .order('created_at', { ascending: true });

    if (!error && data) {
      setFoodLogs(
        data.map((item) => ({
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
        }))
      );
    } else {
      setFoodLogs([]);
    }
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
      setCompletedCompulsoryIds(new Set());
    }
  };

  // Deterministic Macro Evaluator: 1. Cache -> 2. Standard DB -> 3. Gemini Fallback
  const calculateMacrosAccurate = async (cleanFoodName: string, quantity: number, unit: 'count' | 'grams' | 'ml') => {
    const lower = cleanFoodName.toLowerCase().trim();

    // 1. Check local user storage cache first (Resolves getCachedNutrition TS warning)
    const cached = getCachedNutrition(lower, unit);
    if (cached && cached.base_amount > 0) {
      const ratio = quantity / cached.base_amount;
      return {
        calories: Math.round(cached.calories * ratio),
        protein_g: parseFloat((cached.protein_g * ratio).toFixed(1)),
        carbs_g: parseFloat((cached.carbs_g * ratio).toFixed(1)),
        fat_g: parseFloat((cached.fat_g * ratio).toFixed(1)),
        fiber_g: parseFloat((cached.fiber_g * ratio).toFixed(1)),
        source: 'Cached Local Memory',
      };
    }

    // 2. Check local ground truth dictionary
    for (const [key, val] of Object.entries(STANDARD_FOOD_DATABASE)) {
      if (lower.includes(key)) {
        let ratio = quantity / val.baseAmount;
        if (unit === 'grams' && val.unit === 'grams') ratio = quantity / val.baseAmount;
        else if (unit === 'ml' && val.unit === 'ml') ratio = quantity / val.baseAmount;
        else if (unit === 'count' && val.unit === 'count') ratio = quantity;

        const result = {
          calories: Math.round(val.calories * ratio),
          protein_g: parseFloat((val.protein * ratio).toFixed(1)),
          carbs_g: parseFloat((val.carbs * ratio).toFixed(1)),
          fat_g: parseFloat((val.fat * ratio).toFixed(1)),
          fiber_g: parseFloat((val.fiber * ratio).toFixed(1)),
          source: 'Verified Standard Table',
        };

        setCachedNutrition({
          food_key: lower,
          unit_type: unit,
          base_amount: quantity,
          calories: result.calories,
          protein_g: result.protein_g,
          carbs_g: result.carbs_g,
          fat_g: result.fat_g,
          fiber_g: result.fiber_g,
        });

        return result;
      }
    }

    // 3. Query Gemini if staple is unlisted
    try {
      const apiKey = getApiKey();
      if (!apiKey) throw new Error('Missing API Key');

      const ai = new GoogleGenAI({ apiKey });
      const prompt = `State the nutritional profile for: "${quantity} ${unit} of ${cleanFoodName}".
Be clinically accurate for COOKED vs RAW state. Never output more than 9 calories per gram.
Return ONLY a valid JSON object matching:
{"calories": integer, "protein_g": number, "carbs_g": number, "fat_g": number, "fiber_g": number}`;

      const response: any = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: prompt,
        })
      );

      let cleanText = response.text || '';
      cleanText = cleanText.replace(/```json/g, '').replace(/```/g, '').trim();
      const match = cleanText.match(/\{[\s\S]*\}/);

      if (match) {
        const parsed = JSON.parse(match[0]);
        let cals = parseInt(parsed.calories, 10) || 0;
        const p = parseFloat(parsed.protein_g) || 0;
        const c = parseFloat(parsed.carbs_g) || 0;
        const f = parseFloat(parsed.fat_g) || 0;
        const fib = parseFloat(parsed.fiber_g) || 0;

        if (unit === 'grams' && cals > quantity * 9) {
          cals = Math.round(p * 4 + c * 4 + f * 9);
        }

        const result = {
          calories: cals,
          protein_g: p,
          carbs_g: c,
          fat_g: f,
          fiber_g: fib,
          source: 'Gemini AI Verified',
        };

        setCachedNutrition({
          food_key: lower,
          unit_type: unit,
          base_amount: quantity,
          calories: result.calories,
          protein_g: result.protein_g,
          carbs_g: result.carbs_g,
          fat_g: result.fat_g,
          fiber_g: result.fiber_g,
        });

        return result;
      }
    } catch (err) {
      console.warn('AI lookup fallback triggered:', err);
    }

    const safeCals = unit === 'grams' ? Math.round(quantity * 1.3) : unit === 'ml' ? Math.round(quantity * 0.6) : Math.round(quantity * 100);
    return {
      calories: safeCals,
      protein_g: parseFloat((safeCals * 0.05).toFixed(1)),
      carbs_g: parseFloat((safeCals * 0.15).toFixed(1)),
      fat_g: parseFloat((safeCals * 0.02).toFixed(1)),
      fiber_g: 1,
      source: 'Conservative Estimate',
    };
  };

  // AI Scope Audit Report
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

      const remainingCals = targets.daily_calories - totals.cals;
      const remainingProtein = targets.protein_grams - totals.protein;
      const remainingCarbs = targets.carbs_grams - totals.carbs;
      const remainingFat = targets.fat_grams - totals.fat;

      const prompt = `You are a clinical sports nutritionist and high-performance physique coach analyzing holistic nutrition, body weight, and workout logs.

USER CONTEXT:
- Local Time: ${currentTimeLocal} (${getUserTimezone()})
- Transformation Pace: ${transformationPace}
- Accurate Weight: ${userWeightKg} kg. Recent Weight Logs: ${JSON.stringify(recentWeightLogs.slice(0, 5))}
- Daily Targets: ${targets.daily_calories} kcal | Protein: ${targets.protein_grams}g | Carbs: ${targets.carbs_grams}g | Fat: ${targets.fat_grams}g | Fiber: ${targets.fiber_grams}g
- Consumed Today: ${totals.cals} kcal | Protein: ${totals.protein.toFixed(1)}g | Carbs: ${totals.carbs.toFixed(1)}g | Fat: ${totals.fat.toFixed(1)}g
- Remaining Budget: ${remainingCals} kcal | Protein: ${remainingProtein.toFixed(1)}g | Carbs: ${remainingCarbs.toFixed(1)}g | Fat: ${remainingFat.toFixed(1)}g
- Meals Logged Today: ${foodLogs.map((f) => `${f.meal_slot} (${formatTo12Hour(f.time_consumed) || 'Logged'}): ${f.food_name} [${f.calories} kcal, ${f.protein_g}g P]`).join('; ') || 'No meals logged yet'}
- Daily Checklist Done: ${compulsoryCompletedCount}/${compulsoryItems.length}
- Workouts Today: ${todayWorkouts.map(w => w.exercise_name).join(', ') || 'No active workout logged'}
- Trailing 7-Day Total Entries: ${trailing7Logs.length}

COACHING RULES:
1. TIME-OF-DAY SENSITIVITY:
   - Late Night (>= 21:30): Do NOT instruct the user to eat heavy meals right before bed.
   - Midday (11:00 AM - 5:00 PM): Guide exact food additions/swaps for the remaining dinner/snacks.
2. MULTI-DAY DISCIPLINE & REMEDIATION:
   - Review trailing 7-day consistency and provide clear, encouraging remediation steps.
3. BODY WEIGHT & TRAINING CORRELATION:
   - Connect calorie deficit, workout exertion, and weight trends together based on ${userWeightKg} kg.

Return ONLY a valid JSON object matching:
{
  "alignment_score": integer (0 to 100),
  "status_headline": "Short punchy status headline",
  "time_context_analysis": "2 concise sentences evaluating current intake against the time of day (${currentTimeLocal}).",
  "multi_day_trend_analysis": "2 concise sentences analyzing consistency, identifying any poor tracking habits, and providing clear remediation.",
  "body_weight_correlation": "2 concise sentences correlating diet adherence, workouts, and weight trends (${userWeightKg} kg).",
  "actionable_recommendation": "1 specific immediate action or blueprint for tomorrow."
}`;

      const response: any = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: prompt,
        })
      );

      let cleanText = response.text || '';
      cleanText = cleanText.replace(/```json/g, '').replace(/```/g, '').trim();

      const jsonMatch = cleanText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        const report: ScopeAuditReport = {
          generation_time_str: currentTimeLocal,
          alignment_score: Math.min(100, Math.max(0, parseInt(parsed.alignment_score, 10) || 88)),
          status_headline: parsed.status_headline || 'Nutrition Alignment Verified',
          time_context_analysis: parsed.time_context_analysis || 'Intake timing is aligned with your current daily window.',
          multi_day_trend_analysis: parsed.multi_day_trend_analysis || 'Consistency is key to driving measurable body transformation.',
          body_weight_correlation: parsed.body_weight_correlation || 'Caloric deficit aligns well with target weight pacing.',
          actionable_recommendation: parsed.actionable_recommendation || 'Prioritize your protein quota in your next meal.',
        };

        setDailyReport(report);
        localStorage.setItem(`zeno_report_daily_${userId}_${selectedDate}`, JSON.stringify(report));
      }
    } catch (err) {
      console.error('Scope Report Generation Error:', err);
    } finally {
      setIsGeneratingAudit(false);
    }
  };

  // AI Diet Schedule Planner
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

      const activeStaples = [...selectedProteinStaples, customProteinInput.trim()].filter(Boolean).join(', ');
      const ai = new GoogleGenAI({ apiKey });

      const prompt = `You are a clinical sports nutritionist. Generate a tailored daily diet schedule from Start Date ${planStartDate} to End Date ${planEndDate} in timezone "${getUserTimezone()}".

USER TARGETS & CONSTRAINTS:
- Current Body Weight: ${userWeightKg} kg
- Daily Energy Goal: ${targets.daily_calories} kcal/day
- Target Macros: Protein: ${targets.protein_grams}g | Carbs: ${targets.carbs_grams}g | Fat: ${targets.fat_grams}g
- Primary Focus Goal: ${plannerGoal}
- MANDATORY PROTEIN ANCHORS: "${activeStaples}" (Center the main protein quota around these exact staples)
- Daily Meal Frequency: ${plannerMealsPerDay} Meals / Day
- Daily Schedule Window: Wake up at ${wakeTime}, Bed/Rest at ${bedTime}

CRITICAL ARCHITECTURE REQUIREMENT:
DO NOT generate monolithic single-block meals (e.g. do NOT combine eggs, idli, and whey into one description).
Instead, provide EACH CONSTITUENT FOOD ITEM SEPARATELY inside each meal slot!
For example:
- Slot "Breakfast": Item 1 = "3 Whole Eggs & 3 Whites Scramble", Item 2 = "2 Oats Idlis", Item 3 = "1 Scoop Whey".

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
          "meal_slot": "Breakfast",
          "time_consumed": "08:00",
          "food_name": "Whole & White Egg Scramble",
          "portion_desc": "3 whole eggs, 3 egg whites",
          "unit_type": "count",
          "portion_value": 6,
          "calories": 280,
          "protein_g": 32.0,
          "carbs_g": 2.0,
          "fat_g": 15.0,
          "fiber_g": 0.0
        },
        {
          "meal_slot": "Breakfast",
          "time_consumed": "08:00",
          "food_name": "Oats Idli with Mint Chutney",
          "portion_desc": "2 medium idlis, 2 tbsp chutney",
          "unit_type": "count",
          "portion_value": 2,
          "calories": 270,
          "protein_g": 12.0,
          "carbs_g": 43.0,
          "fat_g": 9.0,
          "fiber_g": 4.0
        }
      ]
    }
  ]
}`;

      const response: any = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-2.5-flash',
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

  const handleLogSingleConstituentMeal = async (item: GeneratedConstituentItem) => {
    if (item.is_logged) return;

    const payload: FoodLogItem = {
      log_date: selectedDate,
      meal_slot: item.meal_slot,
      time_consumed: item.time_consumed,
      food_name: item.food_name,
      unit_type: item.unit_type || 'count',
      portion_value: item.portion_value || 1,
      calories: Math.round(Number(item.calories) || 0),
      protein_g: Number(item.protein_g) || 0,
      carbs_g: Number(item.carbs_g) || 0,
      fat_g: Number(item.fat_g) || 0,
      fiber_g: Number(item.fiber_g) || 0,
    };

    const dbPayload = {
      user_id: userId,
      ...payload,
      servings_count: payload.portion_value,
      weight_grams: payload.unit_type === 'grams' ? payload.portion_value : 100,
    };

    const { error } = await supabase.from('food_logs').insert(dbPayload);
    if (!error) {
      const updatedPlan = weeklyDietPlan.map((day) => ({
        ...day,
        meals: day.meals.map((m) => (m.id === item.id ? { ...m, is_logged: true } : m)),
      }));
      saveCachedWeeklyPlan(updatedPlan);
      fetchFoodLogs(selectedDate);
    }
  };

  const handleLogEntireSlot = async (slotName: string, items: GeneratedConstituentItem[]) => {
    for (const item of items) {
      if (!item.is_logged) {
        await supabase.from('food_logs').insert({
          user_id: userId,
          log_date: selectedDate,
          meal_slot: item.meal_slot,
          time_consumed: item.time_consumed,
          food_name: item.food_name,
          unit_type: item.unit_type || 'count',
          portion_value: item.portion_value || 1,
          servings_count: item.portion_value || 1,
          weight_grams: item.unit_type === 'grams' ? item.portion_value : 100,
          calories: item.calories,
          protein_g: item.protein_g,
          carbs_g: item.carbs_g,
          fat_g: item.fat_g,
          fiber_g: item.fiber_g,
        });
      }
    }

    const itemIds = new Set(items.map((i) => i.id));
    const updated = weeklyDietPlan.map((day) => ({
      ...day,
      meals: day.meals.map((m) => (itemIds.has(m.id) ? { ...m, is_logged: true } : m)),
    }));
    saveCachedWeeklyPlan(updated);
    fetchFoodLogs(selectedDate);
    setLoggedFromCacheNotice(`✓ Successfully logged all items in ${slotName}`);
    setTimeout(() => setLoggedFromCacheNotice(null), 3000);
  };

  const handleExecuteIndividualSwap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!swapTargetItem) return;

    setIsSwappingItem(true);
    try {
      const apiKey = getApiKey();
      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Provide an equivalent nutritional replacement for:
- Existing item: "${swapTargetItem.food_name}" (${swapTargetItem.portion_desc}) [${swapTargetItem.calories} kcal, ${swapTargetItem.protein_g}g P]
- Meal Slot: ${swapTargetItem.meal_slot} at ${swapTargetItem.time_consumed}
- User Specific Preference: "${swapReason || 'Provide a healthy whole-food swap with similar protein and calories'}"

Return ONLY valid JSON:
{
  "food_name": "clean item name",
  "portion_desc": "portion size",
  "unit_type": "count" | "grams" | "ml",
  "portion_value": number,
  "calories": integer,
  "protein_g": number,
  "carbs_g": number,
  "fat_g": number,
  "fiber_g": number
}`;

      const response: any = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: prompt,
        })
      );

      let cleanText = response.text || '';
      cleanText = cleanText.replace(/```json/g, '').replace(/```/g, '').trim();
      const match = cleanText.match(/\{[\s\S]*\}/);

      if (match) {
        const replacement = JSON.parse(match[0]);
        const newItem: GeneratedConstituentItem = {
          ...swapTargetItem,
          ...replacement,
          is_logged: false,
        };

        const updated = weeklyDietPlan.map((day) => ({
          ...day,
          meals: day.meals.map((m) => (m.id === swapTargetItem.id ? newItem : m)),
        }));
        saveCachedWeeklyPlan(updated);
        setSwapTargetItem(null);
        setSwapReason('');
      }
    } catch (err) {
      alert('Swap failed. Check network connection.');
    } finally {
      setIsSwappingItem(false);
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
    const autoLogName = `📌 ${item.item_name} (${item.portion_desc})`;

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

    fetchCompulsoryChecklist(selectedDate);
    fetchFoodLogs(selectedDate);
  };

  const confirmCompulsoryLog = async () => {
    if (!pendingCompulsoryItem) return;

    const item = pendingCompulsoryItem;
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

    await supabase.from('compulsory_food_logs').upsert({
      user_id: userId,
      item_id: item.id,
      log_date: selectedDate,
      is_completed: true,
    }, { onConflict: 'user_id,item_id,log_date' });

    const dbPayload = {
      user_id: userId,
      ...payload,
      servings_count: portionVal,
      weight_grams: item.unit_type === 'grams' ? portionVal : 100,
    };

    await supabase.from('food_logs').insert(dbPayload);

    setPendingCompulsoryItem(null);
    fetchCompulsoryChecklist(selectedDate);
    fetchFoodLogs(selectedDate);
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

      const parsed = parseFoodQuery(naturalCompulsoryQuery);
      name = parsed.cleanName;
      unit = parsed.unit;
      val = parsed.quantity;
      const calculated = await calculateMacrosAccurate(parsed.cleanName, parsed.quantity, parsed.unit);
      nutrition = {
        calories: calculated.calories,
        protein_g: calculated.protein_g,
        carbs_g: calculated.carbs_g,
        fat_g: calculated.fat_g,
        fiber_g: calculated.fiber_g,
      };
    } else {
      if (!newCompulsoryName.trim()) {
        setIsAddingCompulsory(false);
        return;
      }

      name = newCompulsoryName.trim();
      unit = newCompulsoryUnit;
      val = parseFloat(newCompulsoryValue) || 1;
      const calculated = await calculateMacrosAccurate(name, val, unit);
      nutrition = {
        calories: calculated.calories,
        protein_g: calculated.protein_g,
        carbs_g: calculated.carbs_g,
        fat_g: calculated.fat_g,
        fiber_g: calculated.fiber_g,
      };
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

    if (data) {
      setCompulsoryItems((prev) => [...prev, data]);
    }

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
    const cleanFoodName = foodName.trim();
    const calculated = await calculateMacrosAccurate(cleanFoodName, enteredVal, unitType);

    const payload: FoodLogItem = {
      log_date: selectedDate,
      meal_slot: mealSlot,
      time_consumed: mealTime || undefined,
      food_name: cleanFoodName,
      unit_type: unitType,
      portion_value: enteredVal,
      calories: calculated.calories,
      protein_g: calculated.protein_g,
      carbs_g: calculated.carbs_g,
      fat_g: calculated.fat_g,
      fiber_g: calculated.fiber_g,
    };

    const dbPayload = {
      user_id: userId,
      ...payload,
      servings_count: enteredVal,
      weight_grams: unitType === 'grams' ? enteredVal : 100,
    };

    const { error } = await supabase.from('food_logs').insert(dbPayload);
    if (!error) {
      fetchFoodLogs(selectedDate);
      setLoggedFromCacheNotice(`⚡ Calculated & Logged "${cleanFoodName}" (${enteredVal} ${unitType}) via ${calculated.source}`);
      setTimeout(() => setLoggedFromCacheNotice(null), 4000);
    } else {
      alert(`Database Insert Error: ${error.message}`);
    }

    if (saveToLibraryChecked) {
      handleSaveToFoodLibrary({
        food_name: cleanFoodName,
        unit_type: unitType,
        base_amount: enteredVal,
        calories: calculated.calories,
        protein_g: calculated.protein_g,
        carbs_g: calculated.carbs_g,
        fat_g: calculated.fat_g,
        fiber_g: calculated.fiber_g,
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
    const rawSplits = naturalMealQuery.split(',').map((s) => s.trim()).filter(Boolean);

    for (const rawItem of rawSplits) {
      const parsed = parseFoodQuery(rawItem);
      const calculated = await calculateMacrosAccurate(parsed.cleanName, parsed.quantity, parsed.unit);

      const payload: FoodLogItem = {
        log_date: selectedDate,
        meal_slot: naturalMealSlot,
        time_consumed: naturalMealTime || undefined,
        food_name: parsed.cleanName,
        unit_type: parsed.unit,
        portion_value: parsed.quantity,
        calories: calculated.calories,
        protein_g: calculated.protein_g,
        carbs_g: calculated.carbs_g,
        fat_g: calculated.fat_g,
        fiber_g: calculated.fiber_g,
      };

      const dbPayload = {
        user_id: userId,
        ...payload,
        servings_count: parsed.quantity,
        weight_grams: parsed.unit === 'grams' ? parsed.quantity : 100,
      };

      await supabase.from('food_logs').insert(dbPayload);
    }

    fetchFoodLogs(selectedDate);
    setNaturalMealQuery('');
    setIsParsingNaturalText(false);
  };

  const deleteFoodLog = async (itemToDelete: FoodLogItem) => {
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
    fetchFoodLogs(selectedDate);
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
    fetchFoodLogs(selectedDate);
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

  // Group Plan Meals by Meal Slot for Constituent Card View
  const currentDayPlan = weeklyDietPlan[selectedDayPlanIndex];
  const groupedPlanSlots: Record<string, { time: string; items: GeneratedConstituentItem[]; totalCals: number; totalProt: number }> = {};

  if (currentDayPlan && currentDayPlan.meals) {
    for (const meal of currentDayPlan.meals) {
      if (!groupedPlanSlots[meal.meal_slot]) {
        groupedPlanSlots[meal.meal_slot] = {
          time: meal.time_consumed,
          items: [],
          totalCals: 0,
          totalProt: 0,
        };
      }
      groupedPlanSlots[meal.meal_slot].items.push(meal);
      groupedPlanSlots[meal.meal_slot].totalCals += meal.calories;
      groupedPlanSlots[meal.meal_slot].totalProt += meal.protein_g;
    }
  }

  return (
    <div className="space-y-4 sm:space-y-6">

      {/* 1. TOP: VERIFIED DAILY NUTRITION FACT */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-2">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
          <span className="text-xl shrink-0">🥗</span>
          <span className="text-xs sm:text-sm font-semibold uppercase tracking-wider text-emerald-700 leading-snug">
            Verified Daily Nutrition Fact — {todaysFact.category}
          </span>
        </div>
        <p className="text-xs sm:text-sm font-medium text-slate-800 leading-relaxed italic">
          "{todaysFact.fact}"
        </p>
      </div>

      {/* 2. DIET LOG DATE SELECTOR */}
      <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-slate-900">🥗 Diet Log Date:</span>
          <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
            {selectedDate}
          </span>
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

      {/* 3. DAILY CALORIE & MACRO TARGETS */}
      <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col items-center justify-center gap-1 border-b border-slate-100 pb-3 text-center">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center justify-center gap-2">
            <span>📊</span>
            <span>Daily Calorie & Macro Targets</span>
          </h2>
          <p className="text-xs text-slate-500">Calculated using Mifflin-St Jeor formula based on height & weight</p>

          <div className="flex items-center justify-center gap-1.5 pt-1">
            <span className="text-xs font-medium text-slate-500">Sync from Body Tracker:</span>
            <span className="px-2.5 py-0.5 bg-slate-100 text-slate-800 text-xs font-semibold rounded-lg border border-slate-200 capitalize">
              {transformationPace} ({transformationPace === 'light' ? '-300 kcal' : transformationPace === 'aggressive' ? '-750 kcal' : '-500 kcal'})
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl space-y-1 col-span-2 md:col-span-1">
            <span className="text-[10px] font-bold uppercase text-emerald-800 block">Calories</span>
            <span className="text-lg font-bold text-emerald-950">{totals.cals} / {targets.daily_calories} kcal</span>
            <div className="w-full bg-emerald-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-emerald-600 h-full transition-all duration-300" style={{ width: `${Math.min(100, (totals.cals / (targets.daily_calories || 1)) * 100)}%` }} />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1 col-span-1">
            <span className="text-[10px] font-bold uppercase text-slate-500 block">Protein</span>
            <span className="text-lg font-bold text-slate-900">{totals.protein.toFixed(1)} / {targets.protein_grams}g</span>
            <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-slate-800 h-full transition-all duration-300" style={{ width: `${Math.min(100, (totals.protein / (targets.protein_grams || 1)) * 100)}%` }} />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1 col-span-1">
            <span className="text-[10px] font-bold uppercase text-slate-500 block">Carbs</span>
            <span className="text-lg font-bold text-slate-900">{totals.carbs.toFixed(1)} / {targets.carbs_grams}g</span>
            <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-slate-700 h-full transition-all duration-300" style={{ width: `${Math.min(100, (totals.carbs / (targets.carbs_grams || 1)) * 100)}%` }} />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1 col-span-1">
            <span className="text-[10px] font-bold uppercase text-slate-500 block">Fat</span>
            <span className="text-lg font-bold text-slate-900">{totals.fat.toFixed(1)} / {targets.fat_grams}g</span>
            <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-amber-600 h-full transition-all duration-300" style={{ width: `${Math.min(100, (totals.fat / (targets.fat_grams || 1)) * 100)}%` }} />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1 col-span-1">
            <span className="text-[10px] font-bold uppercase text-slate-500 block">Fiber</span>
            <span className="text-lg font-bold text-slate-900">{totals.fiber.toFixed(1)} / {targets.fiber_grams}g</span>
            <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
              <div className="bg-teal-600 h-full transition-all duration-300" style={{ width: `${Math.min(100, (totals.fiber / (targets.fiber_grams || 1)) * 100)}%` }} />
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 1: AI SUGGESTIONS & FEEDBACK (CLOSED BY DEFAULT) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div
          onClick={() => setIsAiReportExpanded(!isAiReportExpanded)}
          className="p-3.5 sm:p-4 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-all select-none border-b border-slate-100"
        >
          <div className="flex items-center gap-2">
            <span className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-1.5">
              <span>🤖</span>
              <span>AI Suggestions & Feedback</span>
            </span>
          </div>
          <span className="text-slate-400 text-xs">{isAiReportExpanded ? '▲' : '▼'}</span>
        </div>

        {isAiReportExpanded && (
          <div className="p-3.5 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="font-medium">⚖️ Body Tracker:</span>
                <span className="font-semibold text-slate-800">{userWeightKg} kg</span>
                {recentWeightLogs.length > 1 && (
                  <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    {recentWeightLogs[0].weight_kg <= recentWeightLogs[recentWeightLogs.length - 1].weight_kg ? '📉 Consistent' : '📈 Tracked'}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleGenerateScopeReport}
                disabled={isGeneratingAudit}
                className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                <span>⚡</span>
                <span>{isGeneratingAudit ? `Analyzing...` : dailyReport ? `Refresh AI Report` : `Generate AI Report`}</span>
              </button>
            </div>

            {dailyReport ? (
              <div className="p-4 bg-slate-50/80 border border-slate-200/90 rounded-2xl space-y-3.5 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 bg-emerald-100 text-emerald-900 font-bold rounded-xl flex items-center justify-center text-xs shadow-2xs">
                      {dailyReport.alignment_score}%
                    </span>
                    <div>
                      <span className="text-xs sm:text-sm font-bold text-slate-900 block">{dailyReport.status_headline}</span>
                      <span className="text-[10px] font-medium text-emerald-800">
                        🕒 Generated at {dailyReport.generation_time_str}
                      </span>
                    </div>
                  </div>

                  <span className="text-[10px] font-semibold bg-emerald-100/70 text-emerald-900 border border-emerald-200 px-2.5 py-1 rounded-lg self-start sm:self-auto uppercase tracking-wide">
                    Daily Synthesis
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <div className="p-3.5 bg-white border border-slate-200 border-l-4 border-l-emerald-500 rounded-xl space-y-1 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 block">
                      1. Timing Context Analysis
                    </span>
                    <p className="text-xs text-slate-700 leading-relaxed font-normal">
                      {dailyReport.time_context_analysis}
                    </p>
                  </div>

                  <div className="p-3.5 bg-white border border-slate-200 border-l-4 border-l-indigo-500 rounded-xl space-y-1 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-800 block">
                      2. Multi-Day Discipline
                    </span>
                    <p className="text-xs text-slate-700 leading-relaxed font-normal">
                      {dailyReport.multi_day_trend_analysis}
                    </p>
                  </div>

                  <div className="p-3.5 bg-white border border-slate-200 border-l-4 border-l-teal-500 rounded-xl space-y-1 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-teal-800 block">
                      3. Body Weight Correlation
                    </span>
                    <p className="text-xs text-slate-700 leading-relaxed font-normal">
                      {dailyReport.body_weight_correlation}
                    </p>
                  </div>

                  <div className="p-3.5 bg-white border border-slate-200 border-l-4 border-l-amber-500 rounded-xl space-y-1 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 block">
                      4. Strategic Action Plan
                    </span>
                    <p className="text-xs text-slate-700 leading-relaxed font-normal">
                      {dailyReport.actionable_recommendation}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-center space-y-1">
                <p className="text-xs font-semibold text-slate-800">No report generated yet for today.</p>
                <p className="text-[11px] text-slate-500">Tap "Generate AI Report" above to review time-sensitive feedback, consistency improvements, and weight correlation.</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* SECTION 2: DAILY CHECKLIST */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div
          onClick={() => setIsChecklistExpanded(!isChecklistExpanded)}
          className="p-3.5 sm:p-4 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-all select-none"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-1.5 truncate">
              <span>📌</span>
              <span>Daily Checklist</span>
            </span>
            <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200 shrink-0">
              {compulsoryCompletedCount}/{compulsoryItems.length} Done
            </span>
          </div>
          <span className="text-slate-400 text-xs">{isChecklistExpanded ? '▲' : '▼'}</span>
        </div>

        {isChecklistExpanded && (
          <div className="p-3.5 sm:p-5 pt-0 space-y-3 border-t border-slate-100">
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowAddCompulsoryModal(true)}
                className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer transition-all shrink-0"
              >
                + Add Item
              </button>
            </div>

            {compulsoryItems.length > 0 && (
              <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                <div
                  className="bg-emerald-600 h-full transition-all duration-500 rounded-full"
                  style={{ width: `${compulsoryPct}%` }}
                />
              </div>
            )}

            {compulsoryItems.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 pt-1">
                {compulsoryItems.map((item) => {
                  const isDone = completedCompulsoryIds.has(item.id);

                  return (
                    <div
                      key={item.id}
                      onClick={() => handleCompulsoryClick(item)}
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
                            {item.item_name}
                          </span>
                          <span className="text-[10px] font-medium text-emerald-800 block truncate">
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
                No checklist items added yet. Click "+ Add Item" above to configure your daily staples.
              </p>
            )}
          </div>
        )}
      </div>

      {/* SECTION 3: DAILY INTAKE LOGGER */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div
          onClick={() => setIsIntakeLoggerExpanded(!isIntakeLoggerExpanded)}
          className="p-3.5 sm:p-4 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-all select-none"
        >
          <div className="flex items-center gap-2">
            <span className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-1.5">
              <span>🍽️</span>
              <span>Daily Intake Logger</span>
            </span>
          </div>
          <span className="text-slate-400 text-xs">{isIntakeLoggerExpanded ? '▲' : '▼'}</span>
        </div>

        {isIntakeLoggerExpanded && (
          <div className="p-3.5 sm:p-5 pt-0 space-y-4 border-t border-slate-100">
            {loggedFromCacheNotice && (
              <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-semibold rounded-xl flex items-center gap-2 mt-3">
                <span>⚡</span>
                <span>{loggedFromCacheNotice}</span>
              </div>
            )}

            <form onSubmit={handleAddFood} className="p-3.5 sm:p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-4 mt-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3 items-end">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Meal Slot *
                  </label>
                  <select
                    value={mealSlot}
                    onChange={(e) => setMealSlot(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all cursor-pointer"
                  >
                    {MEAL_SLOTS.map((slot) => (
                      <option key={slot} value={slot}>{slot}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Time (Optional)
                  </label>
                  <input
                    type="time"
                    value={mealTime}
                    onChange={(e) => setMealTime(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Food Name & Amount *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 150g cooked rice, 2 boiled eggs, 1 scoop whey"
                    value={foodName}
                    onChange={(e) => {
                      setFoodName(e.target.value);
                      const parsed = parseFoodQuery(e.target.value);
                      setUnitType(parsed.unit);
                      setPortionValue(String(parsed.quantity));
                    }}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Portion / Unit
                  </label>
                  <div className="flex gap-1">
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={portionValue}
                      onChange={(e) => setPortionValue(e.target.value)}
                      className="w-16 bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-bold text-slate-900 outline-none"
                    />
                    <select
                      value={unitType}
                      onChange={(e) => setUnitType(e.target.value as any)}
                      className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none cursor-pointer"
                    >
                      <option value="count">count</option>
                      <option value="grams">grams</option>
                      <option value="ml">ml</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="space-y-3 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveToLibraryChecked}
                    onChange={(e) => setSaveToLibraryChecked(e.target.checked)}
                    className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500 cursor-pointer"
                  />
                  <span className="text-xs font-medium text-slate-700 flex items-center gap-1">
                    <span>⭐</span> Save this item to Food Library for quick re-use
                  </span>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowLibraryPicker(true)}
                    className="w-full py-2.5 px-3 bg-white hover:bg-slate-100 text-slate-800 font-semibold text-xs rounded-xl border border-slate-300 cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs transition-all"
                  >
                    <span>📖</span>
                    <span>Browse Food Library ({foodLibrary.length})</span>
                  </button>

                  <button
                    type="submit"
                    disabled={isLoggingFood}
                    className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5 transition-all"
                  >
                    <span>+</span>
                    <span>{isLoggingFood ? 'Analyzing Nutrition...' : 'Log Food & Calculate Macros'}</span>
                  </button>
                </div>
              </div>
            </form>

            <div className="pt-2 border-t border-slate-100 space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                <span>⚡</span>
                <span>Natural Language Fast-Log</span>
              </span>

              <form onSubmit={handleNaturalLanguageLog} className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Meal Slot
                    </label>
                    <select
                      value={naturalMealSlot}
                      onChange={(e) => setNaturalMealSlot(e.target.value)}
                      className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1 text-xs font-semibold text-slate-900 outline-none transition-all cursor-pointer"
                    >
                      {MEAL_SLOTS.map((slot) => (
                        <option key={slot} value={slot}>{slot}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Meal Time (Optional)
                    </label>
                    <input
                      type="time"
                      value={naturalMealTime}
                      onChange={(e) => setNaturalMealTime(e.target.value)}
                      className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1 text-xs font-semibold text-slate-900 outline-none transition-all"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    type="text"
                    required
                    placeholder="e.g. 150g cooked rice, 2 boiled eggs, 1 scoop whey protein"
                    value={naturalMealQuery}
                    onChange={(e) => setNaturalMealQuery(e.target.value)}
                    className="flex-1 bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                  />
                  <button
                    type="submit"
                    disabled={isParsingNaturalText}
                    className="px-4 py-2 bg-slate-900 hover:bg-black text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {isParsingNaturalText ? 'Parsing...' : '⚡ Quick Parse & Log'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>

      {/* SECTION 4: AI DIET SCHEDULE PLANNER */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div
          onClick={() => setIsAiPlannerExpanded(!isAiPlannerExpanded)}
          className="p-3.5 sm:p-4 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-all select-none"
        >
          <div className="flex items-center gap-2">
            <span className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-1.5">
              <span>🤖</span>
              <span>AI Diet Schedule Planner (Constituent Meals)</span>
            </span>
          </div>
          <span className="text-slate-400 text-xs">{isAiPlannerExpanded ? '▲' : '▼'}</span>
        </div>

        {isAiPlannerExpanded && (
          <div className="p-3.5 sm:p-5 pt-0 space-y-4 border-t border-slate-100">
            <form onSubmit={handleGenerateWeeklyDietPlan} className="p-3.5 sm:p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-4 mt-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Start Date (From) *
                  </label>
                  <input
                    type="date"
                    required
                    value={planStartDate}
                    onChange={(e) => setPlanStartDate(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all cursor-pointer"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    End Date (To) *
                  </label>
                  <input
                    type="date"
                    required
                    value={planEndDate}
                    onChange={(e) => setPlanEndDate(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all cursor-pointer"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Goal *
                  </label>
                  <select
                    value={plannerGoal}
                    onChange={(e) => setPlannerGoal(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all cursor-pointer"
                  >
                    <option value="Fat Loss & Muscle Retention">Fat Loss & Muscle Retention</option>
                    <option value="Lean Muscle Hypertrophy">Lean Muscle Hypertrophy</option>
                    <option value="Body Recomposition">Body Recomposition</option>
                    <option value="Endurance & Performance">Endurance & Performance</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Meals Per Day *
                  </label>
                  <select
                    value={plannerMealsPerDay}
                    onChange={(e) => setPlannerMealsPerDay(Number(e.target.value))}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all cursor-pointer"
                  >
                    <option value={3}>3 Main Meals</option>
                    <option value={4}>4 Meals (with Afternoon Snack)</option>
                    <option value={5}>5 Meals (with Pre & Post Workout)</option>
                    <option value={6}>6 Frequent Fuel Blocks</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Wake-Up Time *
                  </label>
                  <input
                    type="time"
                    required
                    value={wakeTime}
                    onChange={(e) => setWakeTime(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Bed / Rest Time *
                  </label>
                  <input
                    type="time"
                    required
                    value={bedTime}
                    onChange={(e) => setBedTime(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                  />
                </div>

                {/* Categorized Protein Selection Chips */}
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-700 mb-1">
                    Select Your Preferred Protein Staples
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {PROTEIN_STAPLE_PRESETS.map((p) => {
                      const isSelected = selectedProteinStaples.includes(p.query);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            if (isSelected) setSelectedProteinStaples(selectedProteinStaples.filter((x) => x !== p.query));
                            else setSelectedProteinStaples([...selectedProteinStaples, p.query]);
                          }}
                          className={`p-2 rounded-xl border text-left text-[11px] font-bold transition-all cursor-pointer ${
                            isSelected ? 'bg-emerald-50 border-emerald-500 text-emerald-950' : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="sm:col-span-2 md:col-span-4">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Custom Foods & Carb Staples
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Sambar, Cooked Basmati Rice, Oats Idlis, Almonds"
                    value={customProteinInput}
                    onChange={(e) => setCustomProteinInput(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={isGeneratingPlan}
                  className="w-full sm:w-auto px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isGeneratingPlan ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Generating ({generationSeconds}s)...</span>
                    </>
                  ) : (
                    '⚡ Generate Schedule'
                  )}
                </button>
              </div>
            </form>

            {aiCoachingAdvice && (
              <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 block">
                  💡 Gemini AI Nutrition Strategy
                </span>
                <p className="text-xs font-medium text-slate-800 leading-relaxed italic">
                  "{aiCoachingAdvice}"
                </p>
              </div>
            )}

            {weeklyDietPlan.length > 0 && currentDayPlan && (
              <div className="space-y-3">
                <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                  {weeklyDietPlan.map((day, idx) => (
                    <button
                      key={day.day_label || idx}
                      type="button"
                      onClick={() => setSelectedDayPlanIndex(idx)}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all border cursor-pointer shrink-0 ${
                        selectedDayPlanIndex === idx
                          ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      {day.day_label || `Day ${idx + 1}`}
                    </button>
                  ))}
                </div>

                <div className="p-3.5 sm:p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        {currentDayPlan.day_label}
                      </h3>
                      <p className="text-xs text-slate-500 font-medium">
                        Focus: <span className="font-semibold text-emerald-800">{currentDayPlan.daily_focus}</span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                      <span className="px-2 py-0.5 bg-emerald-100 text-emerald-900 rounded-lg">
                        🔥 {currentDayPlan.total_calories || targets.daily_calories} kcal
                      </span>
                      <span className="px-2 py-0.5 bg-slate-200 text-slate-800 rounded-lg">
                        P: {currentDayPlan.total_protein || targets.protein_grams}g
                      </span>
                    </div>
                  </div>

                  {/* Grouped by Meal Slot with Constituent Items */}
                  <div className="space-y-3">
                    {Object.entries(groupedPlanSlots).map(([slotName, slotData]) => (
                      <div key={slotName} className="p-3.5 bg-white border border-slate-200 rounded-xl space-y-2.5 shadow-2xs">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                          <span className="text-xs font-black uppercase text-slate-800 flex items-center gap-1.5">
                            <span>🕒</span>
                            <span>{slotName} ({formatTo12Hour(slotData.time)})</span>
                          </span>
                          <span className="text-xs font-bold text-emerald-800">
                            {slotData.totalCals} kcal • P: {slotData.totalProt.toFixed(0)}g
                          </span>
                        </div>

                        {/* Individual Constituent Items */}
                        <div className="space-y-2">
                          {slotData.items.map((item) => (
                            <div key={item.id} className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <span className="text-xs font-bold text-slate-900 block truncate">{item.food_name}</span>
                                <span className="text-[11px] text-slate-500 block truncate">{item.portion_desc}</span>
                                <span className="text-[10px] font-semibold text-emerald-800">
                                  {item.calories} kcal • P: {item.protein_g}g | C: {item.carbs_g}g | F: {item.fat_g}g
                                </span>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {!item.is_logged ? (
                                  <button
                                    type="button"
                                    onClick={() => handleLogSingleConstituentMeal(item)}
                                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px] rounded-lg shadow-2xs cursor-pointer transition-all"
                                  >
                                    ✓ Log
                                  </button>
                                ) : (
                                  <span className="text-[11px] font-semibold text-emerald-800 italic">Logged ✓</span>
                                )}

                                <button
                                  type="button"
                                  onClick={() => setSwapTargetItem(item)}
                                  className="px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer"
                                  title="Swap this specific item"
                                >
                                  🔄 Swap
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="flex justify-end pt-1">
                          <button
                            type="button"
                            onClick={() => handleLogEntireSlot(slotName, slotData.items)}
                            className="px-3 py-1.5 bg-slate-900 hover:bg-black text-white font-bold text-xs rounded-xl cursor-pointer"
                          >
                            ✓ Log Entire {slotName} ({slotData.totalCals} kcal)
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* SECTION 5: LOGGED MEALS */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div
          onClick={() => setIsLoggedMealsExpanded(!isLoggedMealsExpanded)}
          className="p-3.5 sm:p-4 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-all select-none"
        >
          <div className="flex items-center gap-2">
            <span className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-1.5">
              <span>📋</span>
              <span>Logged Meals</span>
            </span>
            <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200">
              {foodLogs.length} Entries
            </span>
          </div>

          <span className="text-xs font-semibold text-emerald-900 bg-emerald-100/90 px-2.5 py-1 rounded-lg">
            {totals.cals} kcal
          </span>
        </div>

        {isLoggedMealsExpanded && (
          <div className="p-3.5 sm:p-5 pt-0 space-y-3 border-t border-slate-100">
            {MEAL_SLOTS.map((slot) => {
              const items = foodLogs.filter((item) => item.meal_slot === slot);
              if (items.length === 0) return null;

              const slotCals = items.reduce((acc, i) => acc + (Number(i.calories) || 0), 0);
              const isCollapsed = !!collapsedMealSlots[slot];

              return (
                <div key={slot} className="space-y-2 mt-2">
                  <div
                    onClick={() => setCollapsedMealSlots((prev) => ({ ...prev, [slot]: !isCollapsed }))}
                    className="flex items-center justify-between bg-slate-100 hover:bg-slate-200/90 px-3.5 py-2 rounded-xl cursor-pointer transition-all select-none border border-slate-200/60 shadow-2xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">{slot}</span>
                      <span className="text-[10px] font-semibold text-slate-600 bg-white px-2 py-0.5 rounded-full border border-slate-200 shadow-2xs">
                        {items.length}
                      </span>
                    </div>

                    <span className="text-xs font-semibold text-emerald-900 bg-emerald-100/90 px-2.5 py-0.5 rounded-lg">
                      {slotCals} kcal
                    </span>
                  </div>

                  {!isCollapsed && (
                    <div className="space-y-2 pl-1 sm:pl-2 pt-1">
                      {items.map((item, idx) => (
                        <div
                          key={item.id || `${item.food_name}-${idx}`}
                          className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <span className="text-xs sm:text-sm font-semibold text-slate-900 truncate">{item.food_name}</span>
                              <span className="text-[10px] font-medium text-slate-600 bg-slate-200/80 px-2 py-0.5 rounded-md shrink-0">
                                {formatPortionValue(item.portion_value, item.unit_type)}
                              </span>
                              {item.time_consumed && (
                                <span className="text-[10px] font-medium bg-slate-200 text-slate-700 px-2 py-0.5 rounded-md shrink-0">
                                  🕒 {formatTo12Hour(item.time_consumed)}
                                </span>
                              )}
                            </div>

                            <span className="text-xs font-bold text-emerald-900 bg-emerald-100/90 px-2.5 py-1 rounded-lg shrink-0">
                              {item.calories} kcal
                            </span>
                          </div>

                          <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/60 text-xs">
                            <span className="text-[10px] font-medium text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                              P: {item.protein_g}g | C: {item.carbs_g}g | F: {item.fat_g}g | Fiber: {item.fiber_g}g
                            </span>

                            <div className="flex items-center gap-2.5">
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
                                className="text-xs font-semibold text-amber-700 hover:text-amber-900 cursor-pointer flex items-center gap-1"
                                title="Add to permanent library"
                              >
                                ⭐ Save
                              </button>

                              <button
                                type="button"
                                onClick={() => openEditLogModal(item)}
                                className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                              >
                                Edit
                              </button>

                              <button
                                type="button"
                                onClick={() => deleteFoodLog(item)}
                                className="text-xs font-medium text-rose-500 hover:text-rose-700 cursor-pointer"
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
        )}
      </div>

      {/* 8. BOTTOM: INTERACTIVE "WHY & HOW?" USER GUIDE CARDS */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div
          onClick={() => setShowWhyHowSection(!showWhyHowSection)}
          className="flex items-center justify-between gap-3 cursor-pointer select-none"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="text-lg shrink-0">💡</span>
            <h3 className="text-xs sm:text-sm font-semibold text-slate-800 leading-snug">
              Understand the Diet Protocol: Why It Matters & How to Win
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
                1. Step 1: Log & Tick Daily Meals
              </span>
              <p className="text-xs text-slate-600 font-normal leading-relaxed">
                Check items off your <strong>Daily Checklist</strong> or use the <strong>Intake Logger</strong> to instantly log food. Real-time macro progress bars ensure you hit your Protein, Carb, and Fat goals without guesswork.
              </p>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-800 block">
                2. Step 2: Swap & Save Staples
              </span>
              <p className="text-xs text-slate-600 font-normal leading-relaxed">
                Need meal alternatives? Use the <strong>🔄 Swap</strong> button in the AI planner for matching macro substitutes. Click <strong>⭐ Save</strong> on logged foods to store them in your permanent Food Library.
              </p>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-800 block">
                3. The 'Why': Why Diet Tracking Matters
              </span>
              <p className="text-xs text-slate-600 font-normal leading-relaxed">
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
                <h3 className="text-base font-bold text-slate-900">Custom Food Library</h3>
                <p className="text-xs text-slate-500">Pick any pre-calculated staple to fill the logger instantly.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowLibraryPicker(false)}
                className="text-slate-400 hover:text-slate-600 font-bold text-sm cursor-pointer p-1"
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
                    <span className="text-xs font-semibold text-slate-900 block truncate">{item.food_name}</span>
                    <span className="text-[10px] font-medium text-slate-500 block">
                      Base: {item.base_amount} {item.unit_type} • 🔥 {item.calories} kcal (P: {item.protein_g}g | C: {item.carbs_g}g | F: {item.fat_g}g)
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSelectFromLibrary(item)}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-lg shadow-2xs cursor-pointer shrink-0"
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

      {/* MODAL: SWAP INDIVIDUAL CONSTITUENT MEAL */}
      {swapTargetItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="w-full max-w-sm bg-white rounded-2xl p-5 shadow-2xl space-y-4">
            <h3 className="text-sm font-extrabold text-slate-900">
              Swap "{swapTargetItem.food_name}"
            </h3>
            <p className="text-xs text-slate-500">
              Current: {swapTargetItem.portion_desc} ({swapTargetItem.calories} kcal, {swapTargetItem.protein_g}g P)
            </p>

            <form onSubmit={handleExecuteIndividualSwap} className="space-y-3">
              <input
                type="text"
                placeholder="Preference (e.g. Vegetarian only / Prefer Paneer or Oats)"
                value={swapReason}
                onChange={(e) => setSwapReason(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs outline-none"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setSwapTargetItem(null)} className="px-3 py-1.5 text-xs text-slate-600">Cancel</button>
                <button type="submit" disabled={isSwappingItem} className="px-4 py-1.5 bg-emerald-600 text-white font-bold text-xs rounded-xl">
                  {isSwappingItem ? 'Swapping...' : '🔄 Confirm Swap'}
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
              <h3 className="text-base font-bold text-slate-900">Confirm Meal Details</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Logging: <strong>{pendingCompulsoryItem.item_name}</strong> ({pendingCompulsoryItem.portion_desc})
              </p>
            </div>

            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-emerald-900">
              🔥 {pendingCompulsoryItem.calories} kcal | P: {pendingCompulsoryItem.protein_g}g | C: {pendingCompulsoryItem.carbs_g}g | F: {pendingCompulsoryItem.fat_g}g
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Which Meal Slot? *
                </label>
                <select
                  value={selectedSlotForCompulsory}
                  onChange={(e) => setSelectedSlotForCompulsory(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all cursor-pointer"
                >
                  {MEAL_SLOTS.map((slot) => (
                    <option key={slot} value={slot}>{slot}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Meal Time (Optional)
                </label>
                <input
                  type="time"
                  value={selectedTimeForCompulsory}
                  onChange={(e) => setSelectedTimeForCompulsory(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPendingCompulsoryItem(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmCompulsoryLog}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer"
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
              <h3 className="text-lg font-bold text-slate-900">
                Add to Daily Checklist
              </h3>
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setCompulsoryAddMode('natural')}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg transition-all cursor-pointer ${
                    compulsoryAddMode === 'natural' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                  }`}
                >
                  ⚡ Quick AI
                </button>
                <button
                  type="button"
                  onClick={() => setCompulsoryAddMode('form')}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg transition-all cursor-pointer ${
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
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Describe Item in Natural Language *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 1 scoop whey protein, 2 boiled eggs, 250ml milk"
                    value={naturalCompulsoryQuery}
                    onChange={(e) => setNaturalCompulsoryQuery(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                  />
                  <p className="text-[10px] text-slate-400 mt-1 font-normal">
                    AI will calculate accurate macros based on standard nutrition tables.
                  </p>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Item Name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Low-Fat Paneer / Boiled Eggs / Whey"
                      value={newCompulsoryName}
                      onChange={(e) => setNewCompulsoryName(e.target.value)}
                      className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                        Measurement Unit *
                      </label>
                      <select
                        value={newCompulsoryUnit}
                        onChange={(e) => setNewCompulsoryUnit(e.target.value as any)}
                        className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all cursor-pointer"
                      >
                        <option value="count">Count / Servings</option>
                        <option value="grams">Grams (g)</option>
                        <option value="ml">Milliliters (ml)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                        Portion Value *
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        required
                        value={newCompulsoryValue}
                        onChange={(e) => setNewCompulsoryValue(e.target.value)}
                        className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none transition-all"
                      />
                    </div>
                  </div>
                </>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddCompulsoryModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isAddingCompulsory}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {isAddingCompulsory ? 'Calculating...' : 'Save Item'}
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
            <h3 className="text-lg font-bold text-slate-900 border-b border-slate-100 pb-2">
              Edit Logged Food Item
            </h3>

            <form onSubmit={handleSaveEditedLogItem} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Meal Slot *
                  </label>
                  <select
                    value={editMealSlot}
                    onChange={(e) => setEditMealSlot(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1 text-xs font-semibold text-slate-900 outline-none cursor-pointer"
                  >
                    {MEAL_SLOTS.map((slot) => (
                      <option key={slot} value={slot}>{slot}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Time (Optional)
                  </label>
                  <input
                    type="time"
                    value={editMealTime}
                    onChange={(e) => setEditMealTime(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1 text-xs font-semibold text-slate-900 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Food Name *
                </label>
                <input
                  type="text"
                  required
                  value={editFoodName}
                  onChange={(e) => setEditFoodName(e.target.value)}
                  className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Unit Mode *
                  </label>
                  <select
                    value={editUnitType}
                    onChange={(e) => setEditUnitType(e.target.value as any)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none cursor-pointer"
                  >
                    <option value="count">Count / Servings</option>
                    <option value="grams">Grams (g)</option>
                    <option value="ml">Milliliters (ml)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Quantity / Portion *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={editPortionValue}
                    onChange={(e) => setEditPortionValue(e.target.value)}
                    className="w-full bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 py-1.5 text-xs font-semibold text-slate-900 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 uppercase">Calories</label>
                  <input
                    type="number"
                    value={editCalories}
                    onChange={(e) => setEditCalories(e.target.value)}
                    className="w-full px-2 py-1 text-xs font-semibold border border-slate-300 rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 uppercase">Protein (g)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={editProtein}
                    onChange={(e) => setEditProtein(e.target.value)}
                    className="w-full px-2 py-1 text-xs font-semibold border border-slate-300 rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 uppercase">Carbs (g)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={editCarbs}
                    onChange={(e) => setEditCarbs(e.target.value)}
                    className="w-full px-2 py-1 text-xs font-semibold border border-slate-300 rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 uppercase">Fat (g)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={editFat}
                    onChange={(e) => setEditFat(e.target.value)}
                    className="w-full px-2 py-1 text-xs font-semibold border border-slate-300 rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 uppercase">Fiber (g)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={editFiber}
                    onChange={(e) => setEditFiber(e.target.value)}
                    className="w-full px-2 py-1 text-xs font-semibold border border-slate-300 rounded bg-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingLogItem(null)}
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

      {/* MODAL: ZENO PRO SUBSCRIPTION / AI LIMIT MODAL */}
      {showSubscriptionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 p-6 sm:p-7 shadow-2xl space-y-5 text-center">
            <div className="inline-flex items-center justify-center w-14 h-14 bg-emerald-100 rounded-2xl text-3xl">
              🚀
            </div>

            <div className="space-y-1">
              <h3 className="text-xl font-bold text-slate-900">
                Daily AI Access Limit Reached
              </h3>
              <p className="text-xs text-slate-500 font-normal">
                Your daily free Gemini AI quota is temporarily exhausted. Upgrade to Zeno Pro for unlimited AI diet generation, meal swaps, and real-time macro analysis.
              </p>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-left space-y-2 text-xs font-semibold text-slate-700">
              <div className="flex items-center gap-2">
                <span className="text-emerald-600">✓</span> Unlimited AI Multi-Day & Weekly Meal Plan Generations
              </div>
              <div className="flex items-center gap-2">
                <span className="text-emerald-600">✓</span> Instant Natural Language Fast-Log & Food Library Sync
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
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl transition-all shadow-xs cursor-pointer"
              >
                Upgrade to Zeno Pro Unlimited
              </button>

              <button
                type="button"
                onClick={() => setShowSubscriptionModal(false)}
                className="w-full py-2.5 text-xs font-semibold text-slate-500 hover:text-slate-800 transition-all cursor-pointer"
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