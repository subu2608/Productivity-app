import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { GoogleGenAI } from '@google/genai';

export interface RewardItem {
  id?: string;
  user_id?: string;
  title: string;
  xp_cost: number;
  is_claimed: boolean;
  claimed_at?: string;
  created_at?: string;
}

export interface WeeklyMedal {
  week_label: string;
  medal_type: 'Bronze' | 'Silver' | 'Gold' | 'Diamond';
  score_pct: number;
  ai_debrief: string;
}

const REWARD_TEMPLATES = [
  { title: '☕ Specialty Coffee / Treat', cost: 300 },
  { title: '🎬 Guilt-Free Movie Night', cost: 750 },
  { title: '🍕 Favorite Cheat Meal', cost: 1200 },
  { title: '👟 New Fitness / Tech Gear', cost: 3500 },
];

const callGeminiWithRetry = async <T,>(
  apiCall: () => Promise<T>,
  retries = 2,
  delay = 1000
): Promise<T> => {
  try {
    return await apiCall();
  } catch (error: any) {
    const isQuotaError =
      error?.status === 429 ||
      error?.message?.includes('429') ||
      error?.message?.includes('RESOURCE_EXHAUSTED');

    if (retries > 0 && isQuotaError) {
      await new Promise((res) => setTimeout(res, delay));
      return callGeminiWithRetry(apiCall, retries - 1, delay * 2);
    }
    throw error;
  }
};

export function RewardsTrackerTab({ userId }: { userId: string }) {
  // Total XP & Breakdown State
  const [totalXpEarned, setTotalXpEarned] = useState<number>(0);
  const [xpBreakdown, setXpBreakdown] = useState({
    habitsXp: 0,
    bodyXp: 0,
    goalsXp: 0,
    dailyLogXp: 0,
  });

  // User Coaching Persona
  const [aiPersona, setAiPersona] = useState<string>('Stoic / No-Excuses');

  // Self-Reward Vault State
  const [rewards, setRewards] = useState<RewardItem[]>([]);
  const [showRewardModal, setShowRewardModal] = useState<boolean>(false);
  const [newRewardTitle, setNewRewardTitle] = useState<string>('');
  const [newRewardCost, setNewRewardCost] = useState<string>('500');

  // Medal Cabinet & Weekly Audit State
  const [weeklyMedals, setWeeklyMedals] = useState<WeeklyMedal[]>([]);
  const [isAuditingWeek, setIsAuditingWeek] = useState<boolean>(false);

  const getApiKey = () => {
    return (
      (import.meta as any).env?.VITE_GEMINI_API_KEY ||
      (import.meta as any).env?.GEMINI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      ''
    );
  };

  useEffect(() => {
    fetchUserPersona();
    calculateTotalUserXp();
    fetchUserRewards();
    loadCachedMedals();
  }, [userId]);

  const fetchUserPersona = async () => {
    const { data } = await supabase
      .from('profiles')
      .select('ai_coaching_persona')
      .eq('id', userId)
      .maybeSingle();

    if (data?.ai_coaching_persona) {
      setAiPersona(data.ai_coaching_persona);
    }
  };

  // Load Weekly Medals from LocalStorage
  const loadCachedMedals = () => {
    const cached = localStorage.getItem(`zeno_weekly_medals_${userId}`);
    if (cached) {
      try {
        setWeeklyMedals(JSON.parse(cached));
        return;
      } catch (e) {}
    }

    setWeeklyMedals([
      {
        week_label: 'Protocol Launch Week',
        medal_type: 'Gold',
        score_pct: 90,
        ai_debrief: 'Solid execution in setting baseline tracking and non-negotiables.',
      },
    ]);
  };

  // XP Engine: Dynamically calculates earned XP across all database logs
  const calculateTotalUserXp = async () => {
    const [{ data: habitLogs }, { data: workouts }, { data: dailyLogs }, { data: goals }] =
      await Promise.all([
        supabase.from('habit_logs').select('is_completed, logged_duration_mins').eq('user_id', userId),
        supabase.from('daily_workout_logs').select('is_completed').eq('user_id', userId),
        supabase.from('daily_logs').select('id').eq('user_id', userId),
        supabase.from('user_goals').select('status').eq('user_id', userId),
      ]);

    // 1. Habit XP: +15 XP per habit, +1 XP per 3 focus minutes logged
    const habitsXp = (habitLogs || []).reduce((acc, h) => {
      let pts = h.is_completed ? 15 : 0;
      pts += Math.floor((h.logged_duration_mins || 0) / 3);
      return acc + pts;
    }, 0);

    // 2. Workout XP: +30 XP per completed workout
    const bodyXp = (workouts || []).filter((w) => w.is_completed).length * 30;

    // 3. Daily Log XP: +20 XP per logged day
    const dailyLogXp = (dailyLogs || []).length * 20;

    // 4. Goals XP: +150 XP per Achieved Goal
    const goalsXp = (goals || []).filter((g) => g.status === 'Achieved').length * 150;

    const total = habitsXp + bodyXp + dailyLogXp + goalsXp;

    setXpBreakdown({ habitsXp, bodyXp, dailyLogXp, goalsXp });
    setTotalXpEarned(total);
  };

  const fetchUserRewards = async () => {
    const { data, error } = await supabase
      .from('user_rewards')
      .select('*')
      .eq('user_id', userId)
      .order('xp_cost', { ascending: true });

    if (!error && data) {
      setRewards(data);
    }
  };

  const handleAddReward = async (e?: React.FormEvent, customTitle?: string, customCost?: number) => {
    if (e) e.preventDefault();

    const titleToSave = customTitle || newRewardTitle.trim();
    const costToSave = customCost || parseInt(newRewardCost, 10);

    if (!titleToSave || isNaN(costToSave) || costToSave <= 0) return;

    const payload = {
      user_id: userId,
      title: titleToSave,
      xp_cost: costToSave,
      is_claimed: false,
    };

    const { error } = await supabase.from('user_rewards').insert(payload);

    if (!error) {
      setNewRewardTitle('');
      setNewRewardCost('500');
      setShowRewardModal(false);
      fetchUserRewards();
    }
  };

  const handleClaimReward = async (reward: RewardItem) => {
    if (!reward.id || reward.is_claimed) return;

    if (availableXp < reward.xp_cost) {
      alert(`You need ${reward.xp_cost - availableXp} more XP to unlock this reward. Keep executing!`);
      return;
    }

    const confirmClaim = window.confirm(`Claim "${reward.title}"? Enjoy your reward for earning ${reward.xp_cost} XP!`);
    if (!confirmClaim) return;

    await supabase
      .from('user_rewards')
      .update({ is_claimed: true, claimed_at: new Date().toISOString() })
      .eq('id', reward.id);

    fetchUserRewards();
  };

  const handleDeleteReward = async (id: string) => {
    await supabase.from('user_rewards').delete().eq('id', id);
    fetchUserRewards();
  };

  // On-Demand Weekly Performance Audit
  const runWeeklyMedalAudit = async () => {
    setIsAuditingWeek(true);

    try {
      const apiKey = getApiKey();
      if (!apiKey) {
        alert('API key missing');
        setIsAuditingWeek(false);
        return;
      }

      const ai = new GoogleGenAI({ apiKey });
      const prompt = `You are Zeno's Executive Performance Coach with persona "${aiPersona}".
Perform a weekly discipline and reward audit:
- Total Protocol XP: ${totalXpEarned}
- Habits & Deep Focus XP: ${xpBreakdown.habitsXp}
- Fitness Training XP: ${xpBreakdown.bodyXp}
- Goal Checkpoints XP: ${xpBreakdown.goalsXp}

TASKS:
1. Determine weekly completion percentage score (integer 50-100).
2. Award medal_type ("Bronze", "Silver", "Gold", or "Diamond").
3. Write a 1-sentence punchy debrief in your persona's tone.

Return ONLY JSON:
{
  "score_pct": number,
  "medal_type": "Bronze" | "Silver" | "Gold" | "Diamond",
  "ai_debrief": "string"
}`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-flash',
          contents: prompt,
        })
      );

      let text = response.text || '';
      text = text.replace(/```json/g, '').replace(/```/g, '').trim();
      const match = text.match(/\{[\s\S]*\}/);

      if (match) {
        const parsed = JSON.parse(match[0]);
        const newMedal: WeeklyMedal = {
          week_label: `Week of ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`,
          medal_type: parsed.medal_type || 'Gold',
          score_pct: parsed.score_pct || 88,
          ai_debrief: parsed.ai_debrief || 'Consistent protocol execution across habits and training.',
        };

        const updatedList = [newMedal, ...weeklyMedals];
        setWeeklyMedals(updatedList);
        localStorage.setItem(`zeno_weekly_medals_${userId}`, JSON.stringify(updatedList));
      }
    } catch (err) {
      console.error('Weekly Audit Error:', err);
    } finally {
      setIsAuditingWeek(false);
    }
  };

  // Level & Rank System
  const currentLevel = Math.floor(totalXpEarned / 500) + 1;
  const xpInCurrentLevel = totalXpEarned % 500;
  const levelProgressPct = Math.round((xpInCurrentLevel / 500) * 100);

  const getRankTitle = (lvl: number) => {
    if (lvl >= 31) return 'Sovereign Transcendent 👑';
    if (lvl >= 16) return 'Apex Executioner 💎';
    if (lvl >= 6) return 'Discipline Sentinel 🛡️';
    return 'Initiate Protocol ⚡';
  };

  const spentXp = rewards
    .filter((r) => r.is_claimed)
    .reduce((acc, r) => acc + r.xp_cost, 0);

  const availableXp = Math.max(0, totalXpEarned - spentXp);

  return (
    <div className="space-y-4 sm:space-y-6">
      
      {/* 1. EXECUTIVE LEVEL & XP PROGRESS BANNER */}
      <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-black uppercase tracking-wider text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-lg border border-emerald-300">
                Level {currentLevel}
              </span>
              <span className="text-sm sm:text-base font-black text-slate-900">
                {getRankTitle(currentLevel)}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Earn XP across Habits, Workouts, Reflections, and Strategic Milestones
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 self-start sm:self-auto w-full sm:w-auto">
            <div className="p-2.5 sm:p-3 bg-slate-50 border border-slate-200 rounded-xl text-center">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                Total Lifetime XP
              </span>
              <span className="text-base sm:text-lg font-black text-slate-900">
                ⭐ {totalXpEarned.toLocaleString()}
              </span>
            </div>
            <div className="p-2.5 sm:p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-center">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 block">
                Spendable Vault XP
              </span>
              <span className="text-base sm:text-lg font-black text-emerald-950">
                💎 {availableXp.toLocaleString()}
              </span>
            </div>
          </div>
        </div>

        {/* Level Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs font-bold text-slate-600">
            <span>Level {currentLevel} Progress</span>
            <span>{xpInCurrentLevel} / 500 XP to Level {currentLevel + 1} ({levelProgressPct}%)</span>
          </div>
          <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
            <div
              className="bg-emerald-600 h-full transition-all duration-500 rounded-full"
              style={{ width: `${levelProgressPct}%` }}
            />
          </div>
        </div>

        {/* XP Breakdown Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs font-bold">
          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex flex-col justify-between">
            <span className="text-[10px] text-slate-400 uppercase">⚡ Habits & Focus</span>
            <span className="text-slate-900 mt-0.5">+{xpBreakdown.habitsXp} XP</span>
          </div>
          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex flex-col justify-between">
            <span className="text-[10px] text-slate-400 uppercase">🏋️ Workouts</span>
            <span className="text-slate-900 mt-0.5">+{xpBreakdown.bodyXp} XP</span>
          </div>
          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex flex-col justify-between">
            <span className="text-[10px] text-slate-400 uppercase">✍️ Daily Logs</span>
            <span className="text-slate-900 mt-0.5">+{xpBreakdown.dailyLogXp} XP</span>
          </div>
          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex flex-col justify-between">
            <span className="text-[10px] text-slate-400 uppercase">🎯 Goals</span>
            <span className="text-slate-900 mt-0.5">+{xpBreakdown.goalsXp} XP</span>
          </div>
        </div>
      </div>

      {/* 2. SELF-REWARD VAULT */}
      <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900">🎁 Self-Reward Vault</h2>
            <p className="text-xs text-slate-500">
              Set real-world rewards and redeem them using earned spendable XP
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowRewardModal(true)}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-all cursor-pointer shadow-xs self-start sm:self-auto"
          >
            + Add Reward
          </button>
        </div>

        {/* 1-Tap Quick Reward Preset Chips */}
        <div className="space-y-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Quick Add Templates:
          </span>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {REWARD_TEMPLATES.map((tmpl, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleAddReward(undefined, tmpl.title, tmpl.cost)}
                className="px-2.5 py-1.5 bg-slate-50 hover:bg-emerald-50 text-slate-700 hover:text-emerald-900 border border-slate-200 hover:border-emerald-300 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer transition-all shrink-0"
              >
                + {tmpl.title} ({tmpl.cost} XP)
              </button>
            ))}
          </div>
        </div>

        {/* Rewards List */}
        {rewards.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            {rewards.map((reward) => {
              const canAfford = availableXp >= reward.xp_cost;

              return (
                <div
                  key={reward.id}
                  className={`p-3.5 sm:p-4 rounded-2xl border transition-all flex items-center justify-between gap-2.5 ${
                    reward.is_claimed
                      ? 'bg-slate-50 border-slate-200 opacity-60'
                      : canAfford
                      ? 'bg-emerald-50/40 border-emerald-300 shadow-2xs'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <span className={`text-xs sm:text-sm font-bold block wrap-break-word ${reward.is_claimed ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                      {reward.title}
                    </span>
                    <span className="text-xs font-black text-emerald-700 mt-0.5 block">
                      ⭐ {reward.xp_cost.toLocaleString()} XP Cost
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {reward.is_claimed ? (
                      <span className="text-[11px] font-bold text-emerald-900 bg-emerald-100 px-2.5 py-1 rounded-lg">
                        Claimed ✓
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleClaimReward(reward)}
                        disabled={!canAfford}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                          canAfford
                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                            : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                        }`}
                      >
                        {canAfford ? 'Redeem 🎁' : 'Locked'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => reward.id && handleDeleteReward(reward.id)}
                      className="text-xs font-bold text-rose-500 hover:bg-rose-50 p-1.5 rounded-lg cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="py-8 bg-slate-50 border border-slate-200 rounded-2xl text-center space-y-1.5">
            <span className="text-2xl">🎁</span>
            <p className="text-xs font-bold text-slate-700">No custom rewards in your vault yet.</p>
            <p className="text-[11px] text-slate-400">
              Tap a quick template above or create your own custom incentives.
            </p>
          </div>
        )}
      </div>

      {/* 3. WEEKLY PERFORMANCE MEDAL CABINET */}
      <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900">🏅 Weekly Medal Cabinet</h2>
            <p className="text-xs text-slate-500">
              Weekly execution badges awarded by AI performance audits
            </p>
          </div>

          <button
            type="button"
            onClick={runWeeklyMedalAudit}
            disabled={isAuditingWeek}
            className="px-3.5 py-2 bg-slate-900 hover:bg-black text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50 transition-all self-start sm:self-auto flex items-center gap-1.5"
          >
            <span>⚡</span>
            <span>{isAuditingWeek ? 'Auditing Week...' : 'Audit Weekly Performance'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {weeklyMedals.map((medal, idx) => {
            const medalIcon =
              medal.medal_type === 'Diamond' ? '💎' :
              medal.medal_type === 'Gold' ? '🥇' :
              medal.medal_type === 'Silver' ? '🥈' : '🥉';

            const badgeColor =
              medal.medal_type === 'Diamond' ? 'bg-purple-100 text-purple-900 border-purple-300' :
              medal.medal_type === 'Gold' ? 'bg-amber-100 text-amber-900 border-amber-300' :
              medal.medal_type === 'Silver' ? 'bg-slate-200 text-slate-800 border-slate-300' :
              'bg-amber-800/10 text-amber-900 border-amber-800/20';

            return (
              <div
                key={idx}
                className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-1.5 flex items-start gap-3"
              >
                <span className="text-2xl sm:text-3xl shrink-0">{medalIcon}</span>
                <div className="space-y-1 flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-slate-900 truncate">{medal.week_label}</span>
                    <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-md border shrink-0 ${badgeColor}`}>
                      {medal.medal_type} ({medal.score_pct}%)
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 font-medium italic leading-relaxed wrap-break-word">
                    "{medal.ai_debrief}"
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ADD PERSONAL REWARD MODAL */}
      {showRewardModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-base sm:text-lg font-black text-slate-900">
                Add Custom Reward
              </h3>
              <button
                type="button"
                onClick={() => setShowRewardModal(false)}
                className="text-slate-400 hover:text-slate-700 font-bold p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddReward} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Reward Title *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Favorite Cheat Meal / Buy Tech Accessory"
                  value={newRewardTitle}
                  onChange={(e) => setNewRewardTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Required XP Price *
                </label>
                <input
                  type="number"
                  min="50"
                  step="50"
                  required
                  placeholder="e.g. 500"
                  value={newRewardCost}
                  onChange={(e) => setNewRewardCost(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowRewardModal(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer"
                >
                  Save Reward
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}

export default RewardsTrackerTab;