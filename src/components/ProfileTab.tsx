import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { GoogleGenAI } from '@google/genai';

const PRIMARY_FOCUS_OPTIONS = [
  '16-Hour Conscious Focus & Peak Productivity',
  'Strict Habit Execution & Sleep Discipline',
  'Caloric Deficit & Weight Loss Protocol',
  'Career & Tech Skill Mastery (AI & Coding)',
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
  const [coachingPersona, setCoachingPersona] = useState<string>('Stoic / No-Excuses');

  // Multi-Select Primary Focus State
  const [selectedFocuses, setSelectedFocuses] = useState<string[]>([]);

  // Structured Life Strategy & Career Targets
  const [targetRole, setTargetRole] = useState<string>('');
  const [keySkills, setKeySkills] = useState<string>('');
  const [weeklyLearningHours, setWeeklyLearningHours] = useState<string>('15');
  const [careerGoal, setCareerGoal] = useState<string>('');

  // Fitness, Nutrition & Schedule Preferences
  const [fitnessGoal, setFitnessGoal] = useState<string>('');
  const [dietaryPreference, setDietaryPreference] = useState<string>('Standard Non-Veg');
  const [activityLevel, setActivityLevel] = useState<string>('Moderate Activity');
  const [preferredWorkoutTime, setPreferredWorkoutTime] = useState<string>('Morning (6:00 AM - 9:00 AM)');
  const [sleepTargetHours, setSleepTargetHours] = useState<string>('7.5');
  const [targetTimelineWeeks, setTargetTimelineWeeks] = useState<string>('12');

  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [savedStatus, setSavedStatus] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // AI Milestone Estimator
  const [isEstimatingMilestone, setIsEstimatingMilestone] = useState<boolean>(false);
  const [milestoneEstimate, setMilestoneEstimate] = useState<{
    target_date: string;
    weekly_burn_rate: string;
    roadmap_summary: string;
  } | null>(null);

  const getApiKey = () => {
    return (
      (import.meta as any).env?.VITE_GEMINI_API_KEY ||
      (import.meta as any).env?.GEMINI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      ''
    );
  };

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
      setCoachingPersona(data.ai_coaching_persona || 'Stoic / No-Excuses');

      // Parse Primary Focus
      if (data.primary_focus) {
        if (data.primary_focus === 'All of the above') {
          setSelectedFocuses([...PRIMARY_FOCUS_OPTIONS]);
        } else {
          setSelectedFocuses(
            data.primary_focus.split(', ').filter((f: string) => f.trim().length > 0)
          );
        }
      }

      setTargetRole(data.target_role || '');
      setKeySkills(data.key_skills || '');
      setWeeklyLearningHours(String(data.weekly_learning_hours || '15'));
      setCareerGoal(data.career_goal || '');

      setFitnessGoal(data.fitness_goal || '');
      setDietaryPreference(data.dietary_preference || 'Standard Non-Veg');
      setActivityLevel(data.activity_level || 'Moderate Activity');
      setPreferredWorkoutTime(data.preferred_workout_time || 'Morning (6:00 AM - 9:00 AM)');
      setSleepTargetHours(String(data.sleep_target_hours || 7.5));
      setTargetTimelineWeeks(String(data.target_timeline_weeks || 12));
    }
  };

  // Toggle Single Option
  const handleToggleFocusOption = (option: string) => {
    if (selectedFocuses.includes(option)) {
      setSelectedFocuses(selectedFocuses.filter((item) => item !== option));
    } else {
      setSelectedFocuses([...selectedFocuses, option]);
    }
  };

  // Toggle All Options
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

    // Format Primary Focus Text
    let primaryFocusFormatted = '';
    if (selectedFocuses.length === PRIMARY_FOCUS_OPTIONS.length) {
      primaryFocusFormatted = 'All of the above';
    } else {
      primaryFocusFormatted = selectedFocuses.join(', ');
    }

    // Baseline Payload
    const payload: Record<string, any> = {
      id: userId,
      display_name: displayName.trim(),
      dob: dob || null,
      career_goal: careerGoal.trim(),
      fitness_goal: fitnessGoal.trim(),
      primary_focus: primaryFocusFormatted,
      target_role: targetRole.trim(),
      key_skills: keySkills.trim(),
      weekly_learning_hours: parseFloat(weeklyLearningHours) || 0,
      dietary_preference: dietaryPreference,
      activity_level: activityLevel,
      ai_coaching_persona: coachingPersona,
      preferred_workout_time: preferredWorkoutTime,
      sleep_target_hours: parseFloat(sleepTargetHours) || 7.5,
      target_timeline_weeks: parseInt(targetTimelineWeeks, 10) || 12,
      updated_at: new Date().toISOString(),
    };

    let { error } = await supabase.from('profiles').upsert(payload, { onConflict: 'id' });

    // Fallback if missing schema columns caused 400 Error
    if (error && error.code === 'PGRST204') {
      console.warn('Falling back to basic profiles schema columns...');
      const fallbackPayload = {
        id: userId,
        display_name: displayName.trim(),
        career_goal: careerGoal.trim(),
        fitness_goal: fitnessGoal.trim(),
        primary_focus: primaryFocusFormatted,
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
      generateAiMilestoneEstimate();
    }
  };

  const generateAiMilestoneEstimate = async () => {
    setIsEstimatingMilestone(true);

    try {
      const apiKey = getApiKey();
      if (!apiKey) {
        setIsEstimatingMilestone(false);
        return;
      }

      const { data: latestMetric } = await supabase
        .from('body_metrics')
        .select('weight_kg, target_weight_kg')
        .eq('user_id', userId)
        .order('log_date', { ascending: false })
        .limit(1)
        .maybeSingle();

      const currentW = latestMetric?.weight_kg || 85;
      const targetW = latestMetric?.target_weight_kg || 75;

      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Act as an AI Fitness & Life Strategist.
      Profile Data:
      - Current Weight: ${currentW} kg, Target Weight: ${targetW} kg
      - Target Timeline: ${targetTimelineWeeks} weeks
      - Career Target: Role - "${targetRole}", Skills - "${keySkills}", ${weeklyLearningHours} hours/week learning
      - Primary Focus Protocol: ${selectedFocuses.join(', ')}

      Estimate:
      1. Estimated Target Reach Date (YYYY-MM-DD format).
      2. Required Weekly Weight Loss Rate.
      3. A concise 2-sentence actionable roadmap strategy.

      Return ONLY a JSON object:
      {
        "target_date": "YYYY-MM-DD",
        "weekly_burn_rate": "string",
        "roadmap_summary": "string"
      }`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.5-flash',
        contents: prompt,
      });

      let text = response.text || '';
      text = text.replace(/```json/g, '').replace(/```/g, '').trim();
      const match = text.match(/\{[\s\S]*\}/);

      if (match) {
        setMilestoneEstimate(JSON.parse(match[0]));
      }
    } catch (err) {
      console.error('Milestone calculation error:', err);
    } finally {
      setIsEstimatingMilestone(false);
    }
  };

  return (
    <div className="space-y-6">
      
      {/* HEADER BAR */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
        <div>
          <h2 className="text-xl font-black text-slate-900">User Profile & Onboarding Baseline</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Logged in as: <strong className="text-slate-800">{userEmail}</strong>
          </p>
        </div>

        {!isEditing && (
          <button
            type="button"
            onClick={() => setIsEditing(true)}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition-all cursor-pointer"
          >
            ✏️ Edit Baseline Survey
          </button>
        )}
      </div>

      {savedStatus && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-800">
          Profile & Onboarding baseline saved successfully! ✓
        </div>
      )}

      {errorMessage && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-800">
          ⚠️ {errorMessage}
        </div>
      )}

      {/* AI PREDICTIVE MILESTONE ESTIMATOR */}
      <div className="p-5 bg-linear-to-r from-slate-900 via-emerald-950 to-slate-900 rounded-2xl text-white shadow-md space-y-3">
        <div className="flex items-center justify-between border-b border-emerald-800/60 pb-2">
          <div className="flex items-center gap-2">
            <span className="text-xl">📈</span>
            <h3 className="text-sm font-black uppercase tracking-wider text-emerald-400">
              AI Predictive Milestone Estimator
            </h3>
          </div>
          <button
            type="button"
            onClick={generateAiMilestoneEstimate}
            disabled={isEstimatingMilestone}
            className="text-[10px] font-bold text-emerald-300 bg-emerald-900/80 hover:bg-emerald-800 border border-emerald-700 px-3 py-1 rounded-lg cursor-pointer"
          >
            {isEstimatingMilestone ? 'AI Estimating...' : '🔄 Recalculate Date'}
          </button>
        </div>

        {milestoneEstimate ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="bg-white/10 p-3 rounded-xl border border-white/10">
              <span className="text-[10px] font-bold uppercase text-emerald-300 block">Estimated Goal Date</span>
              <span className="text-lg font-black">{milestoneEstimate.target_date}</span>
            </div>

            <div className="bg-white/10 p-3 rounded-xl border border-white/10">
              <span className="text-[10px] font-bold uppercase text-emerald-300 block">Required Loss Rate</span>
              <span className="text-lg font-black">{milestoneEstimate.weekly_burn_rate}</span>
            </div>

            <div className="bg-white/10 p-3 rounded-xl border border-white/10">
              <span className="text-[10px] font-bold uppercase text-emerald-300 block">Strategy Focus</span>
              <p className="text-xs font-medium italic mt-0.5">{milestoneEstimate.roadmap_summary}</p>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-300 italic">
            Click "Recalculate Date" to project your exact target completion calendar based on your profile setup.
          </p>
        )}
      </div>

      {/* EDITABLE FORM OR READONLY VIEW */}
      {isEditing ? (
        <form onSubmit={saveProfile} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
          
          {/* SECTION 1: CORE IDENTITY & DOB */}
          <div className="space-y-4">
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2">
              1. Core Identity & Date of Birth
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Display Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Vicky_Tenacity"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Date of Birth *
                </label>
                <input
                  type="date"
                  required
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  AI Coaching Persona *
                </label>
                <select
                  value={coachingPersona}
                  onChange={(e) => setCoachingPersona(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                >
                  <option value="Stoic / No-Excuses">🏛️ Stoic / No-Excuses (Disciplined & Direct)</option>
                  <option value="Data-Driven Scientist">📊 Data-Driven Scientist (Metrics & Precision)</option>
                  <option value="Supportive Coach">🌱 Supportive Coach (Empathetic & Encouraging)</option>
                </select>
              </div>
            </div>
          </div>

          {/* SECTION 2: MULTI-CHOICE PRIMARY FOCUS */}
          <div className="space-y-3">
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2">
              2. Primary Focus / Non-Negotiables Protocol (Multi-Choice)
            </h3>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
              <p className="text-xs font-bold text-slate-600">Select all protocols that apply to your baseline:</p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {PRIMARY_FOCUS_OPTIONS.map((option) => {
                  const isChecked = selectedFocuses.includes(option);
                  return (
                    <button
                      key={option}
                      type="button"
                      onClick={() => handleToggleFocusOption(option)}
                      className={`p-3 rounded-xl border text-left text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                        isChecked
                          ? 'bg-emerald-50 border-emerald-600 text-emerald-950 shadow-xs'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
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

                {/* ALL OF THE ABOVE BUTTON */}
                <button
                  type="button"
                  onClick={handleToggleAllFocuses}
                  className={`p-3 rounded-xl border text-left text-xs font-bold transition-all flex items-center justify-between cursor-pointer md:col-span-2 ${
                    selectedFocuses.length === PRIMARY_FOCUS_OPTIONS.length
                      ? 'bg-emerald-700 border-emerald-800 text-white shadow-xs'
                      : 'bg-slate-900 border-slate-900 text-white hover:bg-slate-800'
                  }`}
                >
                  <span>🌟 All of the above</span>
                  <span className="text-[11px] font-black">
                    {selectedFocuses.length === PRIMARY_FOCUS_OPTIONS.length ? 'Selected ✓' : 'Select All'}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* SECTION 3: STRUCTURED LIFE STRATEGY & CAREER TARGETS */}
          <div className="space-y-4">
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2">
              3. Life Strategy & Technical Career Targets
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Target Role / Industry Goal *
                </label>
                <input
                  type="text"
                  placeholder="e.g. AI & Software Engineering Role"
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Key Technical Skills to Master *
                </label>
                <input
                  type="text"
                  placeholder="e.g. React, Agentic AI, Supabase, Python"
                  value={keySkills}
                  onChange={(e) => setKeySkills(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Weekly Dedicated Learning Hours
                </label>
                <input
                  type="number"
                  placeholder="e.g. 15"
                  value={weeklyLearningHours}
                  onChange={(e) => setWeeklyLearningHours(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                Primary Career Milestone & Objective
              </label>
              <textarea
                rows={2}
                placeholder="e.g. AI & Coding Mastery, secure high-impact role in India, UK, or Germany"
                value={careerGoal}
                onChange={(e) => setCareerGoal(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          {/* SECTION 4: FITNESS, NUTRITION & SCHEDULE PREFERENCES */}
          <div className="space-y-4">
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2">
              4. Fitness, Nutrition & Schedule Preferences
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Dietary Preference *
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
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Daily Activity Level *
                </label>
                <select
                  value={activityLevel}
                  onChange={(e) => setActivityLevel(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                >
                  <option value="Sedentary (Desk Job)">Sedentary (Desk Job)</option>
                  <option value="Moderate Activity">Moderate Activity</option>
                  <option value="Highly Active">Highly Active</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Preferred Workout Slot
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

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Target Sleep (Hours)
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={sleepTargetHours}
                  onChange={(e) => setSleepTargetHours(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Goal Timeline (Weeks)
                </label>
                <input
                  type="number"
                  value={targetTimelineWeeks}
                  onChange={(e) => setTargetTimelineWeeks(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Fitness Baseline & Target
                </label>
                <input
                  type="text"
                  placeholder="e.g. 56km Trek Prep & Target Weight 75kg"
                  value={fitnessGoal}
                  onChange={(e) => setFitnessGoal(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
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
              {isSaving ? 'Saving Profile...' : 'Save Profile & Update Baseline'}
            </button>
          </div>
        </form>
      ) : (
        /* READONLY SUMMARY DISPLAY */
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Display Name</span>
              <p className="text-base font-black text-slate-900">{displayName || 'Not Set'}</p>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Date of Birth</span>
              <p className="text-base font-black text-slate-900">{dob || 'Not Set'}</p>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">AI Coaching Persona</span>
              <p className="text-base font-black text-emerald-800">{coachingPersona}</p>
            </div>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Primary Focus Protocol</span>
            <div className="flex flex-wrap gap-1.5">
              {selectedFocuses.length === PRIMARY_FOCUS_OPTIONS.length ? (
                <span className="px-3 py-1 bg-emerald-100 text-emerald-900 font-bold text-xs rounded-lg border border-emerald-300">
                  🌟 All of the above
                </span>
              ) : selectedFocuses.length > 0 ? (
                selectedFocuses.map((f) => (
                  <span key={f} className="px-2.5 py-1 bg-white border border-slate-200 font-bold text-xs text-slate-800 rounded-lg">
                    {f}
                  </span>
                ))
              ) : (
                <span className="text-xs text-slate-400 font-medium">None selected</span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Target Role & Industry</span>
              <p className="text-xs font-semibold text-slate-800">{targetRole || 'Not specified'}</p>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Technical Skill Targets</span>
              <p className="text-xs font-semibold text-slate-800">{keySkills || 'Not specified'}</p>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Weekly Learning Commitment</span>
              <p className="text-xs font-semibold text-slate-800">{weeklyLearningHours} Hours / Week</p>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Diet Preference</span>
              <span className="text-xs font-bold text-slate-900">{dietaryPreference}</span>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Activity Level</span>
              <span className="text-xs font-bold text-slate-900">{activityLevel}</span>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Workout Slot</span>
              <span className="text-xs font-bold text-slate-900">{preferredWorkoutTime}</span>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Sleep Target</span>
              <span className="text-xs font-bold text-slate-900">{sleepTargetHours} Hours</span>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl col-span-2 md:col-span-1">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Goal Timeline</span>
              <span className="text-xs font-bold text-slate-900">{targetTimelineWeeks} Weeks</span>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

export default ProfileTab;