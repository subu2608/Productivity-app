export interface UserProfile {
  id?: string;
  user_id?: string;
  display_name: string;
  gender: 'male' | 'female' | 'other' | 'prefer_not_to_say';
  unit_system: 'metric' | 'imperial';
  height_cm: number;
  current_weight_kg: number;
  target_weight_kg: number;
  target_pace: 'steady' | 'optimal' | 'aggressive';
  primary_goal: 'weight_loss' | 'muscle_gain' | 'habit_building' | 'general_fitness';
  ai_tone: 'supportive' | 'strict' | 'analytical' | 'casual';
  onboarding_completed: boolean;
}

export interface Habit {
  id?: string;
  user_id: string;
  title: string;
  category: string;
  frequency: string;
  target_days_per_week: number;
  is_active: boolean;
}