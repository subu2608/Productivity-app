import React, { useState, useEffect, useRef } from 'react';
import { supabase } from './lib/supabase';
import { DashboardTab } from './components/DashboardTab';
import { HabitChallengeTab } from './components/HabitChallengeTab';
import { BodyChallengeTab } from './components/BodyChallengeTab';
import { DietTrackerTab } from './components/DietTrackerTab';
import { GoalsChallengeTab } from './components/GoalsChallengeTab';
import { RewardsTrackerTab } from './components/RewardsTrackerTab';
import { ProfileTab } from './components/ProfileTab';
import type { Session } from '@supabase/supabase-js';

const TABS = [
  { id: 'dashboard', label: '📊 Dashboard' },
  { id: 'habits', label: '⚡ Mind & Habits' },
  { id: 'body', label: '🏋️ Body & Training' },
  { id: 'diet', label: '🥗 Fuel & Diet' },
  { id: 'goals', label: '🎯 Strategic Goals' },
  { id: 'rewards', label: '🏆 Rewards Vault' },
  { id: 'profile', label: '👤 Profile & Baseline' },
] as const;

type TabType = typeof TABS[number]['id'];

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<TabType>('dashboard');

  // User Profile Name State
  const [displayName, setDisplayName] = useState<string>('');

  // Auth Form State
  const [isSignUp, setIsSignUp] = useState<boolean>(false);
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [authError, setAuthError] = useState<string>('');
  const [authLoading, setAuthLoading] = useState<boolean>(false);

  // Auto-Centering Tab Ref
  const activeTabButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session?.user?.id) fetchUserProfile(session.user.id);
      setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session?.user?.id) fetchUserProfile(session.user.id);
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  // Smoothly auto-scroll the active tab into the center of the viewport
  useEffect(() => {
    if (activeTabButtonRef.current) {
      activeTabButtonRef.current.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [activeTab]);

  const fetchUserProfile = async (userId: string) => {
    const { data } = await supabase
      .from('profiles')
      .select('display_name')
      .eq('id', userId)
      .maybeSingle();

    if (data?.display_name) {
      setDisplayName(data.display_name);
    }
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);

    if (isSignUp) {
      const { error } = await supabase.auth.signUp({ email, password });
      if (error) setAuthError(error.message);
      else alert('Check your email for the confirmation link!');
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setAuthError(error.message);
    }

    setAuthLoading(false);
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="flex items-center gap-3 bg-white px-5 py-3 rounded-2xl border border-slate-200 shadow-xs">
          <div className="w-4 h-4 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin shrink-0" />
          <span className="text-xs font-bold text-slate-700">Initializing UyirMei...</span>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xl space-y-6">
          <div className="text-center space-y-2">
            <img
              src="/logo.png"
              alt="UyirMei Logo"
              className="w-16 h-16 rounded-2xl object-contain mx-auto shadow-md"
            />
            <div>
              <h1 className="text-2xl font-black text-slate-900 tracking-tight">UYIRMEI</h1>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400 mt-0.5">
                Mind • Body • Fuel OS
              </p>
            </div>
          </div>

          {authError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-600">
              {authError}
            </div>
          )}

          <form onSubmit={handleAuth} className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                Email Address
              </label>
              <input
                type="email"
                required
                placeholder="you@domain.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600 bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                Password
              </label>
              <input
                type="password"
                required
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600 bg-white"
              />
            </div>

            <button
              type="submit"
              disabled={authLoading}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-all shadow-xs cursor-pointer disabled:opacity-50"
            >
              {authLoading ? 'Processing...' : isSignUp ? 'Create UyirMei Account' : 'Sign In to Dashboard'}
            </button>
          </form>

          <div className="text-center pt-2">
            <button
              type="button"
              onClick={() => {
                setIsSignUp(!isSignUp);
                setAuthError('');
              }}
              className="text-xs font-bold text-slate-500 hover:text-emerald-700 transition-all cursor-pointer"
            >
              {isSignUp ? 'Already have an account? Sign In' : "Don't have an account? Sign Up"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      
      {/* HEADER BAR */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/logo.png"
              alt="UyirMei"
              className="w-8 h-8 rounded-xl object-contain shadow-xs shrink-0"
            />
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-black tracking-tight text-slate-900 leading-none">
                UYIRMEI
              </h1>
              <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-400 block mt-0.5 truncate">
                Mind • Body • Fuel OS
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] sm:text-xs font-bold text-slate-800 bg-slate-100 px-2.5 sm:px-3 py-1 rounded-lg border border-slate-200 max-w-32.5 sm:max-w-50 truncate block">
              👤 {displayName || session.user.email}
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              className="text-[11px] sm:text-xs font-bold text-slate-600 hover:text-rose-600 hover:bg-rose-50 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg border border-slate-200 transition-all cursor-pointer shrink-0"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      {/* MAIN CONTAINER */}
      <main className="max-w-5xl w-full mx-auto px-3 sm:px-4 py-3 sm:py-5 flex-1 flex flex-col">
        
        {/* NATIVE SLIDING TAB BAR (AUTO-CENTERING & ZERO SCROLLBAR TRACK) */}
        <div className="relative mb-3 sm:mb-5">
          <div className="flex items-center gap-2 overflow-x-auto py-1 px-1 -mx-1 flex-nowrap scroll-smooth touch-pan-x [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-None]">
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={isActive ? activeTabButtonRef : null}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all shrink-0 cursor-pointer select-none active:scale-95 ${
                    isActive
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* ACTIVE TAB CONTENT */}
        <div className="flex-1">
          {activeTab === 'dashboard' && <DashboardTab userId={session.user.id} />}
          {activeTab === 'habits' && (
            <HabitChallengeTab userId={session.user.id} displayName={displayName} />
          )}
          {activeTab === 'body' && <BodyChallengeTab userId={session.user.id} />}
          {activeTab === 'diet' && <DietTrackerTab userId={session.user.id} />}
          {activeTab === 'goals' && <GoalsChallengeTab userId={session.user.id} />}
          {activeTab === 'rewards' && <RewardsTrackerTab userId={session.user.id} />}
          {activeTab === 'profile' && (
            <ProfileTab
              userId={session.user.id}
              userEmail={session.user.email || ''}
              onProfileUpdate={() => fetchUserProfile(session.user.id)}
            />
          )}
        </div>

      </main>
    </div>
  );
}

export default App;