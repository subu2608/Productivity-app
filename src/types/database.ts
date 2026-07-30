export interface Profile {
  id: string;
  dob?: string;
  sex: 'male' | 'female';
  created_at?: string;
}

export interface Challenge {
  id: string;
  user_id: string;
  name: string;
  start_date: string;
  duration_days: number;
}

export interface Task {
  id: string;
  user_id: string;
  challenge_id?: string;
  name: string;
  target_minutes: number;
  archived: boolean;
}

export interface TaskEntry {
  id?: string;
  user_id: string;
  task_id: string;
  entry_date: string;
  focused_minutes: number;
  source: 'stopwatch' | 'manual';
}

export interface DailyLog {
  id?: string;
  user_id: string;
  log_date: string;
  screen_time_minutes?: number;
  sleep_hours?: number;
}

export interface WorkoutEntry {
  id?: string;
  user_id: string;
  entry_date: string;
  exercise_type: 'pushups' | 'squats' | 'jumping_jacks' | 'mountain_climbers' | 'plank' | 'custom';
  custom_name?: string;
  reps?: number;
  minutes?: number;
  calories?: number;
}

export interface BodyMetric {
  id?: string;
  user_id: string;
  recorded_date: string;
  weight_kg?: number;
  height_cm?: number;
  waist_cm?: number;
  arm_cm?: number;
  shoulder_cm?: number;
}

export interface FoodCatalogItem {
  id: string;
  user_id: string;
  name: string;
  default_unit: 'g' | 'scoop' | 'count';
  protein_per_unit: number;
  carbs_per_unit: number;
  fat_per_unit: number;
  fiber_per_unit: number;
  calories_per_unit: number;
  source: 'local' | 'ai';
}

export interface DietEntry {
  id?: string;
  user_id: string;
  entry_date: string;
  food_id?: string;
  food_name: string;
  quantity: number;
  unit: string;
  protein_g?: number;
  carbs_g?: number;
  fat_g?: number;
  fiber_g?: number;
  calories?: number;
}