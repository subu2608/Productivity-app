import { supabase } from '../lib/supabase';
import  { ai }  from '../lib/gemini';
// Add 'type' inside the braces:
import type { 
  TaskEntry, 
  WorkoutEntry, 
  DietEntry, 
  FoodCatalogItem, 
  BodyMetric 
} from '../types/database';

// Helper to get current authenticated user ID
export async function getUserId(): Promise<string> {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new Error("User not authenticated");
  return user.id;
}

// ==========================================
// 1. PRODUCTIVITY & TASKS
// ==========================================

export async function fetchUserTasks() {
  const userId = await getUserId();
  const { data, error } = await supabase
    .from('tasks')
    .select('*')
    .eq('user_id', userId)
    .eq('archived', false);

  if (error) throw error;
  return data;
}

export async function logTaskTime(entry: Omit<TaskEntry, 'user_id'>) {
  const userId = await getUserId();
  const { data, error } = await supabase
    .from('task_entries')
    .insert([{ ...entry, user_id: userId }])
    .select();

  if (error) throw error;
  return data[0];
}

// ==========================================
// 2. WORKOUTS
// ==========================================

export async function logWorkout(entry: Omit<WorkoutEntry, 'user_id'>) {
  const userId = await getUserId();
  const { data, error } = await supabase
    .from('workout_entries')
    .insert([{ ...entry, user_id: userId }])
    .select();

  if (error) throw error;
  return data[0];
}

export async function fetchDailyWorkouts(dateStr: string) {
  const userId = await getUserId();
  const { data, error } = await supabase
    .from('workout_entries')
    .select('*')
    .eq('user_id', userId)
    .eq('entry_date', dateStr);

  if (error) throw error;
  return data;
}

// ==========================================
// 3. DIET & GEMINI MACRO LOOKUP (Smart Cache)
// ==========================================

// Step A: Search local food catalog first, fallback to Gemini AI if missing
export async function getOrFetchFoodMacros(foodName: string, unit: 'g' | 'scoop' | 'count' = 'g'): Promise<FoodCatalogItem> {
  const userId = await getUserId();
  const cleanName = foodName.trim().toLowerCase();

  // 1. Check user's food_catalog table
  const { data: existingFood } = await supabase
    .from('food_catalog')
    .select('*')
    .eq('user_id', userId)
    .ilike('name', cleanName)
    .maybeSingle();

  if (existingFood) {
    return existingFood as FoodCatalogItem;
  }

  // 2. Fallback to Gemini API if not found in food_catalog
  const prompt = `Provide exact macro estimates for 1 unit (${unit}) of "${foodName}".
  Return ONLY a valid raw JSON object with no markdown fences, matching this schema:
  {
    "protein": number,
    "carbs": number,
    "fat": number,
    "fiber": number,
    "calories": number
  }`;

  
    const model = ai.getGenerativeModel({ model: 'gemini-1.5-flash' });
    const result = await model.generateContent(prompt);

    const textResponse = result.response.text() || '{}';
    const cleanJson = textResponse.replace(/```json|```/g, '').trim();
    const parsed = JSON.parse(cleanJson);

  // 3. Save new AI lookup to food_catalog for instant future access
  const { data: newCatalogItem, error } = await supabase
    .from('food_catalog')
    .insert([{
      user_id: userId,
      name: foodName,
      default_unit: unit,
      protein_per_unit: parsed.protein || 0,
      carbs_per_unit: parsed.carbs || 0,
      fat_per_unit: parsed.fat || 0,
      fiber_per_unit: parsed.fiber || 0,
      calories_per_unit: parsed.calories || 0,
      source: 'ai'
    }])
    .select()
    .single();

  if (error) throw error;
  return newCatalogItem as FoodCatalogItem;
}

// Step B: Save Diet Entry calculating totals based on quantity
export async function logDietEntry(foodName: string, quantity: number, unit: 'g' | 'scoop' | 'count', dateStr: string) {
  const userId = await getUserId();
  const foodItem = await getOrFetchFoodMacros(foodName, unit);

  const entry: Omit<DietEntry, 'user_id'> = {
    entry_date: dateStr,
    food_id: foodItem.id,
    food_name: foodItem.name,
    quantity,
    unit,
    protein_g: Number((foodItem.protein_per_unit * quantity).toFixed(1)),
    carbs_g: Number((foodItem.carbs_per_unit * quantity).toFixed(1)),
    fat_g: Number((foodItem.fat_per_unit * quantity).toFixed(1)),
    fiber_g: Number((foodItem.fiber_per_unit * quantity).toFixed(1)),
    calories: Math.round(foodItem.calories_per_unit * quantity)
  };

  const { data, error } = await supabase
    .from('diet_entries')
    .insert([{ ...entry, user_id: userId }])
    .select();

  if (error) throw error;
  return data[0];
}

// ==========================================
// 4. BODY METRICS & PROGRESS
// ==========================================

export async function logBodyMetrics(metrics: Omit<BodyMetric, 'user_id'>) {
  const userId = await getUserId();
  const { data, error } = await supabase
    .from('body_metrics')
    .insert([{ ...metrics, user_id: userId }])
    .select();

  if (error) throw error;
  return data[0];
}