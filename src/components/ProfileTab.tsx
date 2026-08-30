import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';

const PRIMARY_FOCUS_OPTIONS = [
  'Caloric Deficit & Fat Loss Protocol',
  'Hypertrophy & Controlled Surplus Protocol',
  'Body Recomposition & Macro Precision',
  '16-Hour Conscious Focus & Peak Productivity',
  'Strict Habit Execution & Circadian Sleep Discipline',
  'Career & Tech Skill Mastery (AI & Coding)',
];

const EQUIPMENT_OPTIONS = [
  'Full Commercial Gym Access',
  'Home Dumbbells & Bench',
  'Bodyweight & Calisthenics Only',
  'Outdoor & Endurance Rucking',
];

const MEAL_PATTERN_OPTIONS = [
  '3 Square Meals (Standard)',
  'Intermittent Fasting (16:8 Window)',
  '4-5 High-Protein Frequent Meals (Hypertrophy)',
  '2 Meals + 1 Post-Workout Shake',
];

const PEAK_ENERGY_WINDOWS = [
  'Early Morning (5:00 AM - 9:00 AM)',
  'Midday Flow (10:00 AM - 2:00 PM)',
  'Evening Forge (4:00 PM - 8:00 PM)',
  'Night Owl (9:00 PM+)',
];

const DISTRACTION_TRIGGERS = [
  'Phone Screen Time & Reels',
  'Video Streaming & Gaming',
  'Context Switching & Multitasking',
  'Fatigue & Procrastination',
];

export function ProfileTab({
  userId,
  userEmail,
  onProfileUpdate,
}: {
  userId: string;
  userEmail: string;
  onProfileUpdate?: () => void;
}) {
  // Core Identity
  const [displayName, setDisplayName] = useState<string>('');
  const [dob, setDob] = useState<string>('');
  const [heightCm, setHeightCm] = useState<string>('175');
  const [coachingPersona, setCoachingPersona] = useState<string>('Stoic / No-Excuses');

  // Transformation Trajectory
  const [currentWeightKg, setCurrentWeightKg] = useState<string>('75');
  const [targetWeightKg, setTargetWeightKg] = useState<string>('70');

  // Multi-Select Primary Focus State
  const [selectedFocuses, setSelectedFocuses] = useState<string[]>([]);

  // Circadian & Recovery Timing
  const [targetWakeTime, setTargetWakeTime] = useState<string>('06:00');
  const [targetBedTime, setTargetBedTime] = useState<string>('22:30');
  const [sleepTargetHours, setSleepTargetHours] = useState<string>('7.5');

  // Nutrition & Physical Setup
  const [dietaryPreference, setDietaryPreference] = useState<string>('Standard Non-Veg');
  const [mealPattern, setMealPattern] = useState<string>('3 Square Meals (Standard)');
  const [foodAllergies, setFoodAllergies] = useState<string>('');
  const [equipmentAccess, setEquipmentAccess] = useState<string>('Full Commercial Gym Access');
  const [preferredWorkoutTime, setPreferredWorkoutTime] = useState<string>('Morning (6:00 AM - 9:00 AM)');
  const [fitnessGoal, setFitnessGoal] = useState<string>('');

  // Cognitive Focus & Productivity
  const [peakEnergyWindow, setPeakEnergyWindow] = useState<string>('Early Morning (5:00 AM - 9:00 AM)');
  const [topDistraction, setTopDistraction] = useState<string>('Phone Screen Time & Reels');
  const [targetRole, setTargetRole] = useState<string>('');
  const [keySkills, setKeySkills] = useState<string>('');
  const [weeklyLearningHours, setWeeklyLearningHours] = useState<string>('15');
  const [careerGoal, setCareerGoal] = useState<string>('');

  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [savedStatus, setSavedStatus] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    fetchProfile();
  }, [userId]);

  const fetchProfile = async () => {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      console.warn('Profile fetch warning:', error.message);
      return;
    }

    if (data) {
      setDisplayName(data.display_name || '');
      setDob(data.dob || '');
      setHeightCm(String(data.height_cm || '175'));
      setCoachingPersona(data.ai_coaching_persona || 'Stoic / No-Excuses');

      if (data.current_weight_kg) setCurrentWeightKg(String(data.current_weight_kg));
      if (data.target_weight_kg) setTargetWeightKg(String(data.target_weight_kg));

      if (data.primary_focus) {
        if (data.primary_focus === 'All of the above') {
          setSelectedFocuses([...PRIMARY_FOCUS_OPTIONS]);
        } else {
          setSelectedFocuses(
            data.primary_focus.split(', ').filter((f: string) => f.trim().length > 0)
          );
        }
      }

      setTargetWakeTime(data.target_wake_time || '06:00');
      setTargetBedTime(data.target_bed_time || '22:30');
      setSleepTargetHours(String(data.sleep_target_hours || 7.5));

      setDietaryPreference(data.dietary_preference || 'Standard Non-Veg');
      setMealPattern(data.meal_pattern || '3 Square Meals (Standard)');
      setFoodAllergies(data.food_allergies || '');
      setEquipmentAccess(data.equipment_access || 'Full Commercial Gym Access');
      setPreferredWorkoutTime(data.preferred_workout_time || 'Morning (6:00 AM - 9:00 AM)');
      setFitnessGoal(data.fitness_goal || '');

      setPeakEnergyWindow(data.peak_energy_window || 'Early Morning (5:00 AM - 9:00 AM)');
      setTopDistraction(data.top_distraction || 'Phone Screen Time & Reels');
      setTargetRole(data.target_role || '');
      setKeySkills(data.key_skills || '');
      setWeeklyLearningHours(String(data.weekly_learning_hours || '15'));
      setCareerGoal(data.career_goal || '');
    }
  };

  const handleToggleFocusOption = (option: string) => {
    if (selectedFocuses.includes(option)) {
      setSelectedFocuses(selectedFocuses.filter((item) => item !== option));
    } else {
      setSelectedFocuses([...selectedFocuses, option]);
    }
  };

  const handleToggleAllFocuses = () => {
    if (selectedFocuses.length === PRIMARY_FOCUS_OPTIONS.length) {
      setSelectedFocuses([]);
    } else {
      setSelectedFocuses([...PRIMARY_FOCUS_OPTIONS]);
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setErrorMessage(null);

    let primaryFocusFormatted = '';
    if (selectedFocuses.length === PRIMARY_FOCUS_OPTIONS.length) {
      primaryFocusFormatted = 'All of the above';
    } else {
      primaryFocusFormatted = selectedFocuses.join(', ');
    }

    const payload: Record<string, any> = {
      id: userId,
      display_name: displayName.trim(),
      dob: dob || null,
      height_cm: parseFloat(heightCm) || null,
      current_weight_kg: parseFloat(currentWeightKg) || null,
      target_weight_kg: parseFloat(targetWeightKg) || null,
      ai_coaching_persona: coachingPersona,
      primary_focus: primaryFocusFormatted,
      target_wake_time: targetWakeTime,
      target_bed_time: targetBedTime,
      sleep_target_hours: parseFloat(sleepTargetHours) || 7.5,
      dietary_preference: dietaryPreference,
      meal_pattern: mealPattern,
      food_allergies: foodAllergies.trim(),
      equipment_access: equipmentAccess,
      preferred_workout_time: preferredWorkoutTime,
      fitness_goal: fitnessGoal.trim(),
      peak_energy_window: peakEnergyWindow,
      top_distraction: topDistraction,
      target_role: targetRole.trim(),
      key_skills: keySkills.trim(),
      weekly_learning_hours: parseFloat(weeklyLearningHours) || 0,
      career_goal: careerGoal.trim(),
      updated_at: new Date().toISOString(),
    };

    let { error } = await supabase.from('profiles').upsert(payload, { onConflict: 'id' });

    if (error && error.code === 'PGRST204') {
      const fallbackPayload = {
        id: userId,
        display_name: displayName.trim(),
        career_goal: careerGoal.trim(),
        fitness_goal: fitnessGoal.trim(),
        primary_focus: primaryFocusFormatted,
        ai_coaching_persona: coachingPersona,
        updated_at: new Date().toISOString(),
      };
      const fallbackResult = await supabase.from('profiles').upsert(fallbackPayload, { onConflict: 'id' });
      error = fallbackResult.error;
    }

    setIsSaving(false);

    if (error) {
      console.error('Profile save error:', error);
      setErrorMessage(`Failed to save: ${error.message}`);
    } else {
      setSavedStatus(true);
      setIsEditing(false);
      if (onProfileUpdate) onProfileUpdate();
      setTimeout(() => setSavedStatus(false), 3000);
    }
  };

  const currentW = parseFloat(currentWeightKg) || 75;
  const targetW = parseFloat(targetWeightKg) || 70;
  const phaseLabel = targetW > currentW ? '💪 Hypertrophy (Muscle Gain)' : targetW < currentW ? '🔥 Fat Loss (Caloric Deficit)' : '⚖️ Body Recomposition';

  return (
    <div className="space-y-4 sm:space-y-6">
      
      {/* HEADER BAR */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-black text-slate-900">User Profile & Intelligence Baseline</h2>
          <p className="text-xs text-slate-500">
            Active User: <strong className="text-slate-800">{userEmail}</strong>
          </p>
        </div>

        {!isEditing && (
          <button
            type="button"
            onClick={() => setIsEditing(true)}
            className="px-4 py-2 bg-slate-900 hover:bg-black text-white font-bold text-xs rounded-xl transition-all cursor-pointer shadow-xs self-start sm:self-auto"
          >
            ✏️ Edit Baseline Survey
          </button>
        )}
      </div>

      {savedStatus && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-900">
          ✓ Baseline profile successfully updated! All AI coaches, diet engines, and trackers are now aligned.
        </div>
      )}

      {errorMessage && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-900">
          ⚠️ {errorMessage}
        </div>
      )}

      {/* EDITABLE SURVEY FORM */}
      {isEditing ? (
        <form onSubmit={saveProfile} className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
          
          {/* SECTION 1: IDENTITY & TRANSFORMATION TRAJECTORY */}
          <div className="space-y-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 border-b border-slate-100 pb-2">
              1. Identity, Baseline Scale Metrics & Persona
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Display Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Subu"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Date of Birth *
                </label>
                <input
                  type="date"
                  required
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Height (cm) *
                </label>
                <input
                  type="number"
                  required
                  placeholder="e.g. 175"
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  AI Coaching Persona *
                </label>
                <select
                  value={coachingPersona}
                  onChange={(e) => setCoachingPersona(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                >
                  <option value="Stoic / No-Excuses">🏛️ Stoic / No-Excuses (Disciplined & Direct)</option>
                  <option value="Data-Driven Scientist">📊 Data-Driven Scientist (Metrics & Precision)</option>
                  <option value="Supportive Coach">🌱 Supportive Coach (Empathetic & Solution-Oriented)</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Current Weight (kg) *
                </label>
                <input
                  type="number"
                  step="0.1"
                  required
                  value={currentWeightKg}
                  onChange={(e) => setCurrentWeightKg(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Target Weight (kg) *
                </label>
                <input
                  type="number"
                  step="0.1"
                  required
                  value={targetWeightKg}
                  onChange={(e) => setTargetWeightKg(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Primary Transformation Trajectory
                </label>
                <div className="p-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 flex items-center justify-between">
                  <span>Current Phase:</span>
                  <span className="text-emerald-800 uppercase">
                    {phaseLabel}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 2: PRIMARY PROTOCOLS (MULTI-CHOICE) */}
          <div className="space-y-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 border-b border-slate-100 pb-2">
              2. Core Focus Protocols (Multi-Choice)
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PRIMARY_FOCUS_OPTIONS.map((option) => {
                const isChecked = selectedFocuses.includes(option);
                return (
                  <button
                    key={option}
                    type="button"
                    onClick={() => handleToggleFocusOption(option)}
                    className={`p-3 rounded-xl border text-left text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                      isChecked
                        ? 'bg-emerald-50 border-emerald-600 text-emerald-950 shadow-2xs'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <span>{option}</span>
                    <span className={`w-4 h-4 rounded flex items-center justify-center text-[10px] ${
                      isChecked ? 'bg-emerald-600 text-white' : 'border border-slate-300'
                    }`}>
                      {isChecked && '✓'}
                    </span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={handleToggleAllFocuses}
                className={`p-3 rounded-xl border text-left text-xs font-bold transition-all flex items-center justify-between cursor-pointer sm:col-span-2 ${
                  selectedFocuses.length === PRIMARY_FOCUS_OPTIONS.length
                    ? 'bg-emerald-700 border-emerald-800 text-white shadow-xs'
                    : 'bg-slate-900 border-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                <span>🌟 All Protocols Active</span>
                <span className="text-[11px] font-black">
                  {selectedFocuses.length === PRIMARY_FOCUS_OPTIONS.length ? 'Selected ✓' : 'Select All'}
                </span>
              </button>
            </div>
          </div>

          {/* SECTION 3: NUTRITION, BODY & CIRCADIAN TIMING */}
          <div className="space-y-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 border-b border-slate-100 pb-2">
              3. Nutrition, Physical Modality & Circadian Timing
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Dietary Category *
                </label>
                <select
                  value={dietaryPreference}
                  onChange={(e) => setDietaryPreference(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                >
                  <option value="Standard Non-Veg">Standard Non-Vegetarian</option>
                  <option value="Eggetarian">Eggetarian</option>
                  <option value="Pure Veg">Pure Vegetarian</option>
                  <option value="Vegan">Vegan</option>
                  <option value="Keto / High Protein">Keto / High Protein</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Daily Meal Pattern *
                </label>
                <select
                  value={mealPattern}
                  onChange={(e) => setMealPattern(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                >
                  {MEAL_PATTERN_OPTIONS.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Equipment & Training Setup *
                </label>
                <select
                  value={equipmentAccess}
                  onChange={(e) => setEquipmentAccess(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                >
                  {EQUIPMENT_OPTIONS.map((eq) => (
                    <option key={eq} value={eq}>{eq}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Target Wake-Up Time
                </label>
                <input
                  type="time"
                  value={targetWakeTime}
                  onChange={(e) => setTargetWakeTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Target Sleep Bedtime
                </label>
                <input
                  type="time"
                  value={targetBedTime}
                  onChange={(e) => setTargetBedTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Preferred Workout Window
                </label>
                <select
                  value={preferredWorkoutTime}
                  onChange={(e) => setPreferredWorkoutTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                >
                  <option value="Morning (6:00 AM - 9:00 AM)">Morning (6:00 AM - 9:00 AM)</option>
                  <option value="Afternoon (12:00 PM - 3:00 PM)">Afternoon (12:00 PM - 3:00 PM)</option>
                  <option value="Evening (5:00 PM - 8:00 PM)">Evening (5:00 PM - 8:00 PM)</option>
                </select>
              </div>

              <div className="sm:col-span-2 md:col-span-3">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Food Allergies & Dislikes (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. No Lactose, No Pork, Peanut allergy"
                  value={foodAllergies}
                  onChange={(e) => setFoodAllergies(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>
            </div>
          </div>

          {/* SECTION 4: COGNITIVE FOCUS, CAREER & HABIT VULNERABILITIES */}
          <div className="space-y-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 border-b border-slate-100 pb-2">
              4. Deep Work, Learning & Distraction Safeguards
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Peak Mental Energy Window *
                </label>
                <select
                  value={peakEnergyWindow}
                  onChange={(e) => setPeakEnergyWindow(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                >
                  {PEAK_ENERGY_WINDOWS.map((w) => (
                    <option key={w} value={w}>{w}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Primary Distraction Risk *
                </label>
                <select
                  value={topDistraction}
                  onChange={(e) => setTopDistraction(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                >
                  {DISTRACTION_TRIGGERS.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Weekly Learning Target (Hours)
                </label>
                <input
                  type="number"
                  placeholder="e.g. 15"
                  value={weeklyLearningHours}
                  onChange={(e) => setWeeklyLearningHours(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Target Role / Professional Vision
                </label>
                <input
                  type="text"
                  placeholder="e.g. AI & Software Engineering Role"
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Key Skills & Stacks to Master
                </label>
                <input
                  type="text"
                  placeholder="e.g. React, Agentic AI, Supabase, Python"
                  value={keySkills}
                  onChange={(e) => setKeySkills(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div className="sm:col-span-2 md:col-span-3">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Primary Objective & Motivation Statement
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. 6-month intense self-mastery, peak fitness, secure high-impact AI engineering role."
                  value={careerGoal}
                  onChange={(e) => setCareerGoal(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 outline-none focus:border-emerald-600 bg-white resize-y"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-all cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-all shadow-xs cursor-pointer disabled:opacity-50"
            >
              {isSaving ? 'Saving...' : 'Save Profile Baseline'}
            </button>
          </div>
        </form>
      ) : (
        /* READONLY SUMMARY VIEW */
        <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
          
          {/* Top Identity Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Display Name</span>
              <p className="text-xs sm:text-sm font-black text-slate-900 truncate">{displayName || 'Not Set'}</p>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Height / Weight</span>
              <p className="text-xs sm:text-sm font-black text-slate-900 truncate">{heightCm} cm • {currentWeightKg}kg</p>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Target Sleep</span>
              <p className="text-xs sm:text-sm font-black text-slate-900 truncate">{targetWakeTime} – {targetBedTime}</p>
            </div>

            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 block">Persona</span>
              <p className="text-xs sm:text-sm font-black text-emerald-950 truncate">{coachingPersona}</p>
            </div>
          </div>

          {/* Core Protocols */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Active Protocols</span>
            <div className="flex flex-wrap gap-1.5">
              {selectedFocuses.length === PRIMARY_FOCUS_OPTIONS.length ? (
                <span className="px-2.5 py-1 bg-emerald-100 text-emerald-950 font-bold text-xs rounded-lg border border-emerald-300">
                  🌟 All Core Protocols Active
                </span>
              ) : selectedFocuses.length > 0 ? (
                selectedFocuses.map((f) => (
                  <span key={f} className="px-2.5 py-1 bg-white border border-slate-200 font-semibold text-xs text-slate-800 rounded-lg">
                    {f}
                  </span>
                ))
              ) : (
                <span className="text-xs text-slate-400">None selected</span>
              )}
            </div>
          </div>

          {/* Nutrition & Training Setup */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-0.5">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Nutrition & Meal Pattern</span>
              <p className="text-xs font-bold text-slate-900">{dietaryPreference} • {mealPattern}</p>
              {foodAllergies && <p className="text-[11px] text-slate-500 italic">Dislikes: {foodAllergies}</p>}
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-0.5">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Training & Gear Setup</span>
              <p className="text-xs font-bold text-slate-900">{equipmentAccess}</p>
              <p className="text-[11px] text-slate-500">Preferred Slot: {preferredWorkoutTime}</p>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-0.5">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Focus & Risk Control</span>
              <p className="text-xs font-bold text-slate-900">Peak: {peakEnergyWindow}</p>
              <p className="text-[11px] text-amber-900 font-medium">Risk: {topDistraction}</p>
            </div>
          </div>

          {/* Career & Motivation Objective */}
          {(targetRole || careerGoal || keySkills) && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                <span>🎯 {targetRole || 'Professional Trajectory'} ({weeklyLearningHours}h/wk)</span>
                {keySkills && <span className="text-slate-500 font-normal">{keySkills}</span>}
              </div>
              {careerGoal && (
                <p className="text-xs text-slate-600 italic font-medium pt-0.5">
                  "{careerGoal}"
                </p>
              )}
            </div>
          )}
        </div>
      )}

    </div>
  );
}

export default ProfileTab;