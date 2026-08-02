import React, { useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import { AuthScreen } from './components/auth/AuthScreen';
import { OnboardingModal } from './components/onboarding/OnboardingModal';
import type { Session } from '@supabase/supabase-js';
import type { UserProfile, Habit } from './types';

export const App: React.FC = () => {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [habits, setHabits] = useState<Habit[]>([]);
  const [activeTab, setActiveTab] = useState<'dashboard' | 'profile'>('dashboard');

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session) checkUserData(session.user.id);
      else setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session) checkUserData(session.user.id);
      else setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  const checkUserData = async (userId: string) => {
    try {
      const { data: profileData } = await supabase
        .from('profiles')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      if (!profileData || !profileData.onboarding_completed) {
        setNeedsOnboarding(true);
      } else {
        setProfile(profileData);
        setNeedsOnboarding(false);

        const { data: habitsData } = await supabase
          .from('habits')
          .select('*')
          .eq('user_id', userId);
        
        if (habitsData) setHabits(habitsData);
      }
    } catch (err) {
      setNeedsOnboarding(true);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-700 font-semibold text-base">
        Loading Zeno...
      </div>
    );
  }

  if (!session) {
    return <AuthScreen />;
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans antialiased">
      
      {/* Onboarding Modal Overlay */}
      {needsOnboarding && (
        <OnboardingModal
          userId={session.user.id}
          onComplete={() => checkUserData(session.user.id)}
        />
      )}

      {/* Main Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-xs">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-2xl font-black tracking-tight text-emerald-600">ZENO</span>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              Tracker
            </span>
          </div>

          <nav className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`text-sm font-semibold px-4 py-2 rounded-lg transition-all cursor-pointer ${
                activeTab === 'dashboard'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              Dashboard
            </button>
            <button
              onClick={() => setActiveTab('profile')}
              className={`text-sm font-semibold px-4 py-2 rounded-lg transition-all cursor-pointer ${
                activeTab === 'profile'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              Profile
            </button>
            <button
              onClick={() => supabase.auth.signOut()}
              className="text-sm font-semibold text-rose-600 hover:text-rose-700 px-3 py-2 rounded-lg hover:bg-rose-50 transition-all cursor-pointer ml-2"
            >
              Sign Out
            </button>
          </nav>
        </div>
      </header>

      {/* Body Content */}
      <main className="max-w-5xl mx-auto p-6 md:p-8">
        {activeTab === 'dashboard' ? (
          <div className="space-y-6">
            
            {/* Greeting Header */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
              <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900">
                Welcome back, {profile?.display_name || 'Vicky'}! 👋
              </h1>
              <p className="text-sm text-slate-500 mt-1">
                Here is an overview of your daily habits and physical targets.
              </p>
            </div>

            {/* Dashboard Content Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              
              {/* Active Habits Section */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
                <div className="flex items-center justify-between mb-4 border-b border-slate-100 pb-3">
                  <h2 className="text-base font-bold text-slate-900">Active Habits</h2>
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-100">
                    {habits.length} Enrolled
                  </span>
                </div>

                {habits.length > 0 ? (
                  <div className="space-y-2.5">
                    {habits.map((h) => (
                      <div
                        key={h.id || h.title}
                        className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between hover:border-emerald-300 transition-all"
                      >
                        <span className="text-sm font-semibold text-slate-800">{h.title}</span>
                        <span className="text-xs font-medium px-2 py-0.5 rounded bg-white text-slate-500 border border-slate-200 capitalize">
                          {h.category}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-slate-400 py-4 text-center">No active habits found.</p>
                )}
              </div>

              {/* Body Metrics Section */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
                <div className="border-b border-slate-100 pb-3">
                  <h2 className="text-base font-bold text-slate-900">Target Metrics</h2>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-100">
                    <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 block mb-1">
                      Current Weight
                    </span>
                    <span className="text-2xl font-black text-slate-900">
                      {profile?.current_weight_kg ? `${profile.current_weight_kg} kg` : '--'}
                    </span>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500 block mb-1">
                      Target Weight
                    </span>
                    <span className="text-2xl font-black text-slate-900">
                      {profile?.target_weight_kg ? `${profile.target_weight_kg} kg` : '--'}
                    </span>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs text-slate-600">
                  <div className="flex justify-between font-medium">
                    <span>Height:</span>
                    <span className="font-bold text-slate-800">{profile?.height_cm || '--'} cm</span>
                  </div>
                  <div className="flex justify-between font-medium">
                    <span>Target Speed:</span>
                    <span className="font-bold text-emerald-700 capitalize">{profile?.target_pace || 'Optimal'}</span>
                  </div>
                </div>
              </div>

            </div>
          </div>
        ) : (
          /* Profile Tab View */
          <div className="bg-white p-6 md:p-8 rounded-2xl border border-slate-200 shadow-xs max-w-2xl mx-auto space-y-6">
            <div className="border-b border-slate-100 pb-4">
              <h2 className="text-2xl font-black text-slate-900">Profile & Configuration</h2>
              <p className="text-sm text-slate-500 mt-1">Manage your initial app setup and tracking preferences.</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1">Display Name</span>
                <span className="text-base font-bold text-slate-900">{profile?.display_name}</span>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1">Unit Preference</span>
                <span className="text-base font-bold text-slate-900 capitalize">{profile?.unit_system}</span>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1">Pace Strategy</span>
                <span className="text-base font-bold text-emerald-700 capitalize">{profile?.target_pace}</span>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1">AI Coach Tone</span>
                <span className="text-base font-bold text-slate-900 capitalize">{profile?.ai_tone}</span>
              </div>
            </div>
          </div>
        )}
      </main>

    </div>
  );
};

export default App;