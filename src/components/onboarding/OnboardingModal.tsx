import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';

interface OnboardingModalProps {
  userId: string;
  onComplete: () => void;
}

const STARTER_HABITS: Record<string, { title: string; category: string }[]> = {
  weight_loss: [
    { title: 'Log Daily Weight', category: 'fitness' },
    { title: 'Hit 10,000 Daily Steps', category: 'fitness' },
    { title: 'Zero Sugar & Soda', category: 'nutrition' },
  ],
  muscle_gain: [
    { title: 'Hit Protein Goal', category: 'nutrition' },
    { title: '30-45m Resistance Training', category: 'fitness' },
    { title: '7.5+ Hours Sleep', category: 'wellness' },
  ],
  habit_building: [
    { title: 'Morning Hydration (500ml)', category: 'wellness' },
    { title: '10 Min Daily Meditation', category: 'mindset' },
    { title: 'Read 10 Pages', category: 'learning' },
  ],
  general_fitness: [
    { title: '30 Min Daily Activity', category: 'fitness' },
    { title: 'Drink 3L Water', category: 'wellness' },
    { title: '10 Min Daily Stretch', category: 'wellness' },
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
  const [aiTone, setAiTone] = useState<'supportive' | 'strict' | 'analytical' | 'casual'>('supportive');

  const [selectedHabits, setSelectedHabits] = useState<string[]>(
    STARTER_HABITS.weight_loss.map((h) => h.title)
  );

  const isMetric = unitSystem === 'metric';

  const calculateTargetWeeks = () => {
    const rate = targetPace === 'steady' ? 0.5 : targetPace === 'optimal' ? 0.8 : 1.0;
    const diff = Math.abs(currentWeightKg - targetWeightKg);
    const weeks = Math.ceil(diff / rate);
    return weeks > 0 ? weeks : 1;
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
      const profilePayload = {
        user_id: userId,
        display_name: displayName,
        gender,
        unit_system: unitSystem,
        height_cm: heightCm,
        current_weight_kg: currentWeightKg,
        target_weight_kg: targetWeightKg,
        target_pace: targetPace,
        primary_goal: selectedGoals.join(','),
        ai_tone: aiTone,
        onboarding_completed: true,
        updated_at: new Date().toISOString(),
      };

      const { error: profileError } = await supabase
        .from('profiles')
        .upsert(profilePayload, { onConflict: 'user_id' });

      if (profileError) throw profileError;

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

        const { error: habitsError } = await supabase.from('habits').insert(uniqueHabits);
        if (habitsError) console.error('Habits insertion warning:', habitsError);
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
              <h2 className="text-2xl font-extrabold text-slate-900">Welcome to Zeno 👋</h2>
              <p className="text-xs text-slate-500 mt-1">Let's set up your personal tracking profile.</p>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider mb-1.5 text-slate-600">
                Display Name
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Vicky"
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
            <div>
              <h2 className="text-2xl font-extrabold text-slate-900">Body Baseline 📏</h2>
              <p className="text-xs text-slate-500 mt-1">Enter your metrics for goal projections.</p>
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
                  onChange={(e) => setCurrentWeightKg(Number(e.target.value))}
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
                  onChange={(e) => setTargetWeightKg(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider mb-1.5 text-slate-600">
                Target Speed / Pace
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'steady', label: '🐢 Steady', rate: '0.5 kg/wk' },
                  { id: 'optimal', label: '⚡ Optimal', rate: '0.8 kg/wk' },
                  { id: 'aggressive', label: '🔥 Aggressive', rate: '1.0 kg/wk' },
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
              <span className="text-xs font-bold">Projected Goal Timeline:</span>
              <span className="text-xs font-black">~{calculateTargetWeeks()} Weeks</span>
            </div>
          </div>
        )}

        {/* STEP 3: HABIT SEEDS */}
        {step === 3 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-2xl font-extrabold text-slate-900">Starter Habit Seeds 🌱</h2>
              <p className="text-xs text-slate-500 mt-1">Select goals to add relevant starter habits.</p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'weight_loss', label: '🔥 Weight Loss' },
                { id: 'muscle_gain', label: '💪 Muscle Gain' },
                { id: 'habit_building', label: '🧠 Habit Focus' },
                { id: 'general_fitness', label: '⚡ General Wellness' },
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
                Included Habits:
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
              <p className="text-xs text-slate-500 mt-1">Select your preferred communication style.</p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {[
                { id: 'supportive', title: '🤝 Supportive', desc: 'Warm, positive & encouraging' },
                { id: 'strict', title: '⚡ Direct / Strict', desc: 'No excuses, zero fluff accountability' },
                { id: 'analytical', title: '📊 Analytical', desc: 'Data-driven stats & trend analysis' },
                { id: 'casual', title: '☕ Casual', desc: 'Relaxed, peer-to-peer vibe' },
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