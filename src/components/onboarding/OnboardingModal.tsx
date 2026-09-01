import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { getLocalDateString } from '../../lib/dateUtils';

interface OnboardingModalProps {
  userId: string;
  onComplete: () => void;
}

const STARTER_HABITS: Record<string, { title: string; category: string }[]> = {
  weight_loss: [
    { title: 'Log Daily Weight', category: 'fitness' },
    { title: 'Hit 10,000 Daily Steps', category: 'fitness' },
    { title: 'Zero Refined Sugar & Soda', category: 'nutrition' },
  ],
  muscle_gain: [
    { title: 'Hit Daily Protein Target', category: 'nutrition' },
    { title: 'Resistance Training Session', category: 'fitness' },
    { title: '7.5+ Hours Sleep Recovery', category: 'wellness' },
    { title: 'Post-Workout Protein Shake', category: 'nutrition' },
  ],
  habit_building: [
    { title: 'Morning Hydration (500ml)', category: 'wellness' },
    { title: '10 Min Daily Meditation', category: 'mindset' },
    { title: 'Read 10 Pages (Deep Work)', category: 'learning' },
  ],
  general_fitness: [
    { title: '30 Min Daily Activity', category: 'fitness' },
    { title: 'Drink 3L Water Daily', category: 'wellness' },
    { title: '10 Min Mobility & Stretch', category: 'wellness' },
  ],
};

export const OnboardingModal: React.FC<OnboardingModalProps> = ({ userId, onComplete }) => {
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState('');
  const [gender, setGender] = useState<'male' | 'female' | 'other' | 'prefer_not_to_say'>('male');
  const [unitSystem, setUnitSystem] = useState<'metric' | 'imperial'>('metric');
  const [heightCm, setHeightCm] = useState(175);
  const [currentWeightKg, setCurrentWeightKg] = useState(75);
  const [targetWeightKg, setTargetWeightKg] = useState(70);
  const [targetPace, setTargetPace] = useState<'steady' | 'optimal' | 'aggressive'>('optimal');
  
  const [selectedGoals, setSelectedGoals] = useState<string[]>(['weight_loss']);
  const [aiTone, setAiTone] = useState<'supportive' | 'strict' | 'analytical' | 'casual'>('strict');

  const [selectedHabits, setSelectedHabits] = useState<string[]>(
    STARTER_HABITS.weight_loss.map((h) => h.title)
  );

  const isMetric = unitSystem === 'metric';

  // Dynamic Phase Detection
  const isWeightGain = targetWeightKg > currentWeightKg;
  const isRecomposition = targetWeightKg === currentWeightKg;

  const calculateTargetWeeks = () => {
    if (isRecomposition) return 8;
    const diff = Math.abs(currentWeightKg - targetWeightKg);
    let rate = 0.5;

    if (isWeightGain) {
      rate = targetPace === 'steady' ? 0.25 : targetPace === 'optimal' ? 0.35 : 0.50;
    } else {
      rate = targetPace === 'steady' ? 0.50 : targetPace === 'optimal' ? 0.80 : 1.00;
    }

    const weeks = Math.ceil(diff / rate);
    return weeks > 0 ? weeks : 1;
  };

  const handleWeightChange = (current: number, target: number) => {
    setCurrentWeightKg(current);
    setTargetWeightKg(target);

    if (target > current && !selectedGoals.includes('muscle_gain')) {
      setSelectedGoals(['muscle_gain']);
      setSelectedHabits(STARTER_HABITS.muscle_gain.map((h) => h.title));
    } else if (target < current && !selectedGoals.includes('weight_loss')) {
      setSelectedGoals(['weight_loss']);
      setSelectedHabits(STARTER_HABITS.weight_loss.map((h) => h.title));
    }
  };

  const handleGoalToggle = (goalId: string) => {
    let updatedGoals: string[];
    if (selectedGoals.includes(goalId)) {
      if (selectedGoals.length === 1) return;
      updatedGoals = selectedGoals.filter((g) => g !== goalId);
    } else {
      updatedGoals = [...selectedGoals, goalId];
    }
    setSelectedGoals(updatedGoals);

    const combinedHabits = updatedGoals.flatMap((g) => STARTER_HABITS[g].map((h) => h.title));
    setSelectedHabits(Array.from(new Set(combinedHabits)));
  };

  const toggleHabit = (title: string) => {
    if (selectedHabits.includes(title)) {
      setSelectedHabits(selectedHabits.filter((h) => h !== title));
    } else {
      setSelectedHabits([...selectedHabits, title]);
    }
  };

  const handleNext = () => {
    if (step === 1 && !displayName.trim()) {
      setError('Please enter your display name to continue.');
      return;
    }
    setError(null);
    setStep((prev) => prev + 1);
  };

  const handleSubmit = async () => {
    setLoading(true);
    setError(null);

    try {
      const todayStr = getLocalDateString();

      // 1. Profile Upsert
      const profilePayload = {
        user_id: userId,
        display_name: displayName.trim(),
        gender,
        unit_system: unitSystem,
        height_cm: heightCm,
        current_weight_kg: currentWeightKg,
        target_weight_kg: targetWeightKg,
        target_pace: targetPace,
        primary_goal: selectedGoals.join(','),
        ai_coaching_persona: aiTone === 'strict' ? 'Stoic / No-Excuses' : aiTone === 'analytical' ? 'Data-Driven Scientist' : 'Supportive Coach',
        onboarding_completed: true,
        updated_at: new Date().toISOString(),
      };

      await supabase.from('profiles').upsert(profilePayload, { onConflict: 'user_id' });

      // 2. Initial Body Metrics Baseline
      await supabase.from('body_metrics').upsert({
        user_id: userId,
        log_date: todayStr,
        weight_kg: currentWeightKg,
        target_weight_kg: targetWeightKg,
        height_cm: heightCm,
        transformation_pace: targetPace === 'steady' ? 'light' : targetPace === 'aggressive' ? 'aggressive' : 'optimal',
      }, { onConflict: 'user_id,log_date' });

      // 3. Initial Diet Target Calculation (Mifflin-St Jeor)
      const bmr = 10 * currentWeightKg + 6.25 * heightCm - 5 * 26 + 5;
      const tdee = bmr * 1.375;
      let calculatedCalories = Math.round(tdee);

      if (isWeightGain) {
        calculatedCalories = targetPace === 'steady' ? Math.round(tdee + 200) : targetPace === 'aggressive' ? Math.round(tdee + 500) : Math.round(tdee + 350);
      } else if (!isRecomposition) {
        calculatedCalories = targetPace === 'steady' ? Math.round(tdee - 300) : targetPace === 'aggressive' ? Math.max(1200, Math.round(tdee - 750)) : Math.round(tdee - 500);
      }

      const proteinGrams = Math.round(currentWeightKg * 2.0);
      const fatGrams = Math.round((calculatedCalories * 0.25) / 9);
      const carbGrams = Math.max(0, Math.round((calculatedCalories - (proteinGrams * 4 + fatGrams * 9)) / 4));
      const fiberGrams = Math.round((calculatedCalories / 1000) * 14);

      await supabase.from('diet_targets').upsert({
        user_id: userId,
        log_date: todayStr,
        daily_calories: calculatedCalories,
        protein_grams: proteinGrams,
        carbs_grams: carbGrams,
        fat_grams: fatGrams,
        fiber_grams: fiberGrams,
      }, { onConflict: 'user_id,log_date' });

      // 4. Starter Habits Seeding
      if (selectedHabits.length > 0) {
        const allAvailableHabits = Object.values(STARTER_HABITS).flat();
        const habitsToInsert = allAvailableHabits
          .filter((h) => selectedHabits.includes(h.title))
          .map((h) => ({
            user_id: userId,
            title: h.title,
            category: h.category,
            frequency: 'daily',
            target_days_per_week: 7,
            is_active: true,
          }));

        const uniqueHabits = Array.from(
          new Map(habitsToInsert.map((h) => [h.title, h])).values()
        );

        await supabase.from('habits').insert(uniqueHabits);
      }

      onComplete();
    } catch (err: any) {
      setError(err.message || 'Failed to complete setup. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const activeHabitSeeds = Array.from(
    new Map(
      selectedGoals
        .flatMap((g) => STARTER_HABITS[g])
        .map((h) => [h.title, h])
    ).values()
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white text-slate-900 p-6 md:p-8 shadow-xl">
        
        {/* Progress Header */}
        <div className="mb-6">
          <div className="flex justify-between items-center text-xs font-bold uppercase tracking-wider mb-2 text-slate-500">
            <span>Step {step} of 4</span>
            <span className="text-emerald-700">
              {step === 1 ? 'Identity' : step === 2 ? 'Body Baseline' : step === 3 ? 'Starter Habits' : 'AI Coach'}
            </span>
          </div>
          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-600 transition-all duration-300"
              style={{ width: `${(step / 4) * 100}%` }}
            />
          </div>
        </div>

        {error && (
          <div className="mb-4 p-3 text-xs font-semibold rounded-lg bg-rose-50 text-rose-700 border border-rose-200">
            {error}
          </div>
        )}

        {/* STEP 1: IDENTITY */}
        {step === 1 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-2xl font-extrabold text-slate-900">Welcome to UyirMei OS 👋</h2>
              <p className="text-xs text-slate-500 mt-1">Let's configure your baseline physique and cognitive profile.</p>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider mb-1.5 text-slate-600">
                Display Name
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Subu"
                className="w-full px-4 py-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm font-medium focus:border-emerald-600 outline-none transition-all"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider mb-1.5 text-slate-600">
                Unit Preference
              </label>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { id: 'metric', label: 'Metric (kg, cm)' },
                  { id: 'imperial', label: 'Imperial (lbs, in)' },
                ].map((unit) => (
                  <button
                    type="button"
                    key={unit.id}
                    onClick={() => setUnitSystem(unit.id as any)}
                    className={`py-3 px-4 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                      unitSystem === unit.id
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {unit.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider mb-1.5 text-slate-600">
                Gender
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'male', label: '👨 Male' },
                  { id: 'female', label: '👩 Female' },
                  { id: 'other', label: '✨ Other' },
                ].map((g) => (
                  <button
                    type="button"
                    key={g.id}
                    onClick={() => setGender(g.id as any)}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                      gender === g.id
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: BODY BASELINE */}
        {step === 2 && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-2xl font-extrabold text-slate-900">Body Baseline 📏</h2>
                <p className="text-xs text-slate-500 mt-0.5">Enter your baseline metrics for energy targets.</p>
              </div>

              <span className={`px-2.5 py-1 rounded-lg text-xs font-bold uppercase tracking-wider border ${
                isWeightGain 
                  ? 'bg-indigo-50 text-indigo-900 border-indigo-200' 
                  : isRecomposition 
                  ? 'bg-purple-50 text-purple-900 border-purple-200'
                  : 'bg-emerald-50 text-emerald-900 border-emerald-200'
              }`}>
                {isWeightGain ? '💪 Muscle Hypertrophy Phase' : isRecomposition ? '⚖️ Body Recomposition' : '🔥 Fat Loss Deficit Phase'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider mb-1 text-slate-600">
                  Height ({isMetric ? 'cm' : 'in'})
                </label>
                <input
                  type="number"
                  value={heightCm}
                  onChange={(e) => setHeightCm(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider mb-1 text-slate-600">
                  Current ({isMetric ? 'kg' : 'lbs'})
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={currentWeightKg}
                  onChange={(e) => handleWeightChange(Number(e.target.value), targetWeightKg)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider mb-1 text-slate-600">
                  Target ({isMetric ? 'kg' : 'lbs'})
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={targetWeightKg}
                  onChange={(e) => handleWeightChange(currentWeightKg, Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider mb-1.5 text-slate-600">
                {isWeightGain ? 'Hypertrophy Surplus Pace' : 'Deficit Rate / Pace'}
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { 
                    id: 'steady', 
                    label: isWeightGain ? '🌱 Lean Mass' : '🐢 Steady', 
                    rate: isWeightGain ? '+0.25 kg/wk (+200 kcal)' : '-0.5 kg/wk (-300 kcal)' 
                  },
                  { 
                    id: 'optimal', 
                    label: isWeightGain ? '⚡ Optimal Bulk' : '⚡ Optimal Cut', 
                    rate: isWeightGain ? '+0.35 kg/wk (+350 kcal)' : '-0.8 kg/wk (-500 kcal)' 
                  },
                  { 
                    id: 'aggressive', 
                    label: isWeightGain ? '🔥 Mass Builder' : '🔥 Aggressive', 
                    rate: isWeightGain ? '+0.50 kg/wk (+500 kcal)' : '-1.0 kg/wk (-750 kcal)' 
                  },
                ].map((p) => (
                  <button
                    type="button"
                    key={p.id}
                    onClick={() => setTargetPace(p.id as any)}
                    className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                      targetPace === p.id
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <div className="text-xs font-bold">{p.label}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">{p.rate}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-between">
              <span className="text-xs font-bold">
                {isWeightGain ? 'Estimated Hypertrophy Timeline:' : 'Projected Deficit Timeline:'}
              </span>
              <span className="text-xs font-black">~{calculateTargetWeeks()} Weeks</span>
            </div>
          </div>
        )}

        {/* STEP 3: HABIT SEEDS */}
        {step === 3 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-2xl font-extrabold text-slate-900">Starter Habit Seeds 🌱</h2>
              <p className="text-xs text-slate-500 mt-1">Select focus areas to auto-configure daily non-negotiables.</p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'weight_loss', label: '🔥 Fat Loss' },
                { id: 'muscle_gain', label: '💪 Muscle Gain' },
                { id: 'habit_building', label: '🧠 Deep Focus' },
                { id: 'general_fitness', label: '⚡ Wellness & Recovery' },
              ].map((g) => {
                const isSelected = selectedGoals.includes(g.id);
                return (
                  <button
                    type="button"
                    key={g.id}
                    onClick={() => handleGoalToggle(g.id)}
                    className={`p-2.5 rounded-xl border text-xs font-bold text-left transition-all cursor-pointer flex justify-between items-center ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span>{g.label}</span>
                    <span className="text-[10px] font-black">{isSelected ? '✓' : '+'}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-2 mt-3 max-h-48 overflow-y-auto pr-1">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Active Habit Seeds:
              </label>
              {activeHabitSeeds.map((h) => {
                const isSelected = selectedHabits.includes(h.title);
                return (
                  <button
                    type="button"
                    key={h.title}
                    onClick={() => toggleHabit(h.title)}
                    className={`w-full p-3 rounded-xl border flex items-center justify-between text-xs font-bold transition-all cursor-pointer ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-slate-50 text-slate-400 hover:bg-slate-100'
                    }`}
                  >
                    <span>{h.title}</span>
                    <span>{isSelected ? '✓ Added' : '+ Add'}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* STEP 4: AI COACH TONE */}
        {step === 4 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-2xl font-extrabold text-slate-900">AI Coach Persona 🤖</h2>
              <p className="text-xs text-slate-500 mt-1">Select your preferred communication style for daily synthesis.</p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {[
                { id: 'strict', title: '🏛️ Stoic / No-Excuses', desc: 'Direct, disciplined, zero fluff accountability' },
                { id: 'analytical', title: '📊 Data-Driven Scientist', desc: 'Physiological precision & trend metrics' },
                { id: 'supportive', title: '🌱 Supportive Coach', desc: 'Warm, empathetic & solution-oriented' },
                { id: 'casual', title: '☕ Casual Peer', desc: 'Relaxed, high-energy accountability' },
              ].map((t) => (
                <button
                  type="button"
                  key={t.id}
                  onClick={() => setAiTone(t.id as any)}
                  className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                    aiTone === t.id
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <div className="text-xs font-bold">{t.title}</div>
                  <div className="text-[11px] text-slate-500 mt-1 leading-relaxed">{t.desc}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* FOOTER ACTIONS */}
        <div className="flex items-center justify-between mt-8 pt-4 border-t border-slate-100">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((prev) => prev - 1)}
              className="px-4 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs transition-all cursor-pointer"
            >
              Back
            </button>
          ) : <div />}

          {step < 4 ? (
            <button
              type="button"
              onClick={handleNext}
              className="px-6 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-all shadow-xs cursor-pointer"
            >
              Continue
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={loading}
              className="px-6 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-all shadow-xs cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Saving Setup...' : 'Complete Setup & Launch'}
            </button>
          )}
        </div>

      </div>
    </div>
  );
};

export default OnboardingModal;