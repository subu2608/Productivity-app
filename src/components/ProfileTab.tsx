import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';

interface ProfileData {
  display_name: string;
  career_goal: string;
  fitness_goal: string;
  primary_focus: string;
}

export function ProfileTab({ userId, userEmail, onProfileUpdate }: { userId: string; userEmail: string; onProfileUpdate?: () => void }) {
  const [displayName, setDisplayName] = useState<string>('');
  const [careerGoal, setCareerGoal] = useState<string>('');
  const [fitnessGoal, setFitnessGoal] = useState<string>('');
  const [primaryFocus, setPrimaryFocus] = useState<string>('');

  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [savedStatus, setSavedStatus] = useState<boolean>(false);

  useEffect(() => {
    fetchProfile();
  }, [userId]);

  const fetchProfile = async () => {
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (data) {
      setDisplayName(data.display_name || '');
      setCareerGoal(data.career_goal || '');
      setFitnessGoal(data.fitness_goal || '');
      setPrimaryFocus(data.primary_focus || '');
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();

    const payload: ProfileData = {
      display_name: displayName.trim(),
      career_goal: careerGoal.trim(),
      fitness_goal: fitnessGoal.trim(),
      primary_focus: primaryFocus.trim(),
    };

    const { error } = await supabase
      .from('profiles')
      .upsert({ id: userId, ...payload, updated_at: new Date().toISOString() });

    if (!error) {
      setSavedStatus(true);
      setIsEditing(false);
      if (onProfileUpdate) onProfileUpdate();
      setTimeout(() => setSavedStatus(false), 3000);
    }
  };

  return (
    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
      <div className="flex items-center justify-between border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-xl font-black text-slate-900">User Profile & Onboarding Baseline</h2>
          <p className="text-xs text-slate-500 mt-0.5">Logged in as: <strong className="text-slate-800">{userEmail}</strong></p>
        </div>

        {!isEditing && (
          <button
            type="button"
            onClick={() => setIsEditing(true)}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition-all cursor-pointer"
          >
            Edit Profile
          </button>
        )}
      </div>

      {savedStatus && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-800">
          Profile & Onboarding details updated successfully! ✓
        </div>
      )}

      {isEditing ? (
        <form onSubmit={saveProfile} className="space-y-4">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
              Display Name *
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Developer / Champion"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold text-slate-900 outline-none focus:border-emerald-600"
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
              Career Goal / Target
            </label>
            <textarea
              rows={2}
              placeholder="e.g. AI & Coding Mastery, secure target role"
              value={careerGoal}
              onChange={(e) => setCareerGoal(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600"
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
              Fitness Baseline & Targets
            </label>
            <textarea
              rows={2}
              placeholder="e.g. 56km Agasthyarkoodam Trek Prep & Weight Loss to 90kg"
              value={fitnessGoal}
              onChange={(e) => setFitnessGoal(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600"
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
              Primary Focus / Non-Negotiables Strategy
            </label>
            <textarea
              rows={2}
              placeholder="e.g. 16-Hour Conscious Focus & Consistent Sleep Protocol"
              value={primaryFocus}
              onChange={(e) => setPrimaryFocus(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-all cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-all shadow-xs cursor-pointer"
            >
              Save Profile
            </button>
          </div>
        </form>
      ) : (
        /* Readonly View */
        <div className="space-y-4">
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Display Name</span>
            <p className="text-base font-black text-slate-900">{displayName || 'Not Set'}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Career Goal</span>
              <p className="text-xs font-semibold text-slate-800">{careerGoal || 'Not specified'}</p>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Fitness Baseline</span>
              <p className="text-xs font-semibold text-slate-800">{fitnessGoal || 'Not specified'}</p>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Primary Focus</span>
              <p className="text-xs font-semibold text-slate-800">{primaryFocus || 'Not specified'}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ProfileTab;