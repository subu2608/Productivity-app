import React, { useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import { AuthScreen } from './components/auth/AuthScreen';
import { OnboardingModal } from './components/onboarding/OnboardingModal';
import { HabitChallengeTab } from './components/HabitChallengeTab';
import type { Session } from '@supabase/supabase-js';
import type { UserProfile } from './types';

export const App: React.FC = () => {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  // Active Challenge for Dashboard (FIX #7)
  const [activeChallenge, setActiveChallenge] = useState<any>(null);
  const [challengeHistory, setChallengeHistory] = useState<any[]>([]);

  const [activeTab, setActiveTab] = useState<'dashboard' | 'habits' | 'body' | 'diet' | 'profile'>('dashboard');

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
        fetchDashboardChallengeData(userId);
      }
    } catch (err) {
      setNeedsOnboarding(true);
    } finally {
      setLoading(false);
    }
  };

  // FIX #7: Fetch active and past discipline sprint records for Dashboard
  const fetchDashboardChallengeData = async (userId: string) => {
    const { data: activeData } = await supabase
      .from('challenges')
      .select('*')
      .eq('user_id', userId)
      .eq('is_active', true)
      .maybeSingle();

    if (activeData) setActiveChallenge(activeData);

    const { data: historyData } = await supabase
      .from('challenge_history')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (historyData) setChallengeHistory(historyData);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-700 font-bold text-sm">
        Loading Zeno...
      </div>
    );
  }

  if (!session) {
    return <AuthScreen />;
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans antialiased">
      
      {needsOnboarding && (
        <OnboardingModal
          userId={session.user.id}
          onComplete={() => checkUserData(session.user.id)}
        />
      )}

      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-xs">
        <div className="max-w-5xl mx-auto px-4 md:px-6 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="text-2xl font-black tracking-tight text-emerald-600">ZENO</span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 uppercase tracking-wider">
              Discipline Engine
            </span>
          </div>

          <nav className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0">
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`text-xs font-bold px-3.5 py-2 rounded-xl cursor-pointer ${
                activeTab === 'dashboard' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Dashboard
            </button>
            <button
              onClick={() => setActiveTab('habits')}
              className={`text-xs font-bold px-3.5 py-2 rounded-xl cursor-pointer ${
                activeTab === 'habits' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Habit Challenge
            </button>
            <button
              onClick={() => setActiveTab('body')}
              className={`text-xs font-bold px-3.5 py-2 rounded-xl cursor-pointer ${
                activeTab === 'body' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Body Challenge
            </button>
            <button
              onClick={() => setActiveTab('diet')}
              className={`text-xs font-bold px-3.5 py-2 rounded-xl cursor-pointer ${
                activeTab === 'diet' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Diet Tracker
            </button>
            <button
              onClick={() => setActiveTab('profile')}
              className={`text-xs font-bold px-3.5 py-2 rounded-xl cursor-pointer ${
                activeTab === 'profile' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Profile
            </button>
            <button
              onClick={() => supabase.auth.signOut()}
              className="text-xs font-bold text-rose-600 hover:bg-rose-50 px-3 py-2 rounded-xl cursor-pointer ml-1"
            >
              Sign Out
            </button>
          </nav>
        </div>
      </header>

      {/* Main Body */}
      <main className="max-w-5xl mx-auto p-4 md:p-8 space-y-6">
        
        {/* DASHBOARD TAB (FIX #7) */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <h1 className="text-xl md:text-2xl font-extrabold text-slate-900">
                Welcome back, {profile?.display_name || 'Vicky'}! 👋
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">Overview of active discipline protocol and sprint achievements.</p>
            </div>

            {/* Active Protocol Status */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-3">
              <h2 className="text-base font-black text-slate-900 border-b border-slate-100 pb-2">
                Active Discipline Protocol Status
              </h2>
              {activeChallenge ? (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex justify-between items-center">
                  <div>
                    <span className="text-xs font-black text-emerald-800 uppercase tracking-wider block">
                      ⚡ In Progress
                    </span>
                    <p className="text-sm font-bold text-slate-900 mt-0.5">
                      {activeChallenge.duration_days}-Day Sprint Protocol
                    </p>
                    <p className="text-xs text-slate-500">
                      Started: {new Date(activeChallenge.start_date).toLocaleDateString()}
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveTab('habits')}
                    className="px-3.5 py-2 bg-emerald-600 text-white font-bold text-xs rounded-xl hover:bg-emerald-700 cursor-pointer"
                  >
                    View Challenge Timer
                  </button>
                </div>
              ) : (
                <p className="text-xs text-slate-400 py-2">No active protocol running. Launch one in the Habit Challenge tab!</p>
              )}
            </div>

            {/* Completed / Historical Protocol Records */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-3">
              <h2 className="text-base font-black text-slate-900 border-b border-slate-100 pb-2">
                Completed Discipline Protocols
              </h2>
              {challengeHistory.length > 0 ? (
                <div className="space-y-2">
                  {challengeHistory.map((ch) => (
                    <div key={ch.id} className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex justify-between items-center">
                      <div>
                        <span className="text-xs font-bold text-slate-800 block">
                          🏆 {ch.duration_days}-Day Sprint ({ch.status})
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {new Date(ch.start_date).toLocaleDateString()} — {new Date(ch.end_date).toLocaleDateString()}
                        </span>
                      </div>
                      <span className="text-xs font-black text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200 capitalize">
                        {ch.status}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400 py-2">No completed protocol history recorded yet.</p>
              )}
            </div>
          </div>
        )}

        {/* HABIT CHALLENGE TAB */}
        {activeTab === 'habits' && <HabitChallengeTab userId={session.user.id} />}

        {/* PLACEHOLDERS */}
        {activeTab === 'body' && (
          <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center shadow-xs">
            <h2 className="text-xl font-black text-slate-900">Body Challenge Module</h2>
          </div>
        )}

        {activeTab === 'diet' && (
          <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center shadow-xs">
            <h2 className="text-xl font-black text-slate-900">Diet Tracker Module</h2>
          </div>
        )}

        {activeTab === 'profile' && (
          <div className="bg-white p-8 rounded-2xl border border-slate-200 max-w-2xl mx-auto shadow-xs">
            <h2 className="text-xl font-black text-slate-900">Profile & Configuration</h2>
          </div>
        )}

      </main>
    </div>
  );
};

export default App;