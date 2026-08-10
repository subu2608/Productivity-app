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
    calculateTotalUserXp();
    fetchUserRewards();
    loadCachedMedals();
  }, [userId]);

  // Load Weekly Medals from LocalStorage
  const loadCachedMedals = () => {
    const cached = localStorage.getItem(`zeno_weekly_medals_${userId}`);
    if (cached) {
      try {
        setWeeklyMedals(JSON.parse(cached));
      } catch (e) {}
    } else {
      // Default initial milestone medal
      setWeeklyMedals([
        {
          week_label: 'Protocol Launch Week',
          medal_type: 'Gold',
          score_pct: 92,
          ai_debrief: 'Outstanding execution in establishing initial habits and logging baseline metrics.',
        },
      ]);
    }
  };

  // LOCAL XP ENGINE: Dynamically calculates earned XP across all database logs
  const calculateTotalUserXp = async () => {
    const [{ data: habitLogs }, { data: workouts }, { data: dailyLogs }, { data: goals }] =
      await Promise.all([
        supabase.from('habit_logs').select('*').eq('user_id', userId),
        supabase.from('daily_workout_logs').select('*').eq('user_id', userId),
        supabase.from('daily_logs').select('*').eq('user_id', userId),
        supabase.from('user_goals').select('*').eq('user_id', userId),
      ]);

    // 1. Habit XP: +15 XP for completed, +1 XP per 3 logged focus minutes
    const habitsXp = (habitLogs || []).reduce((acc, h) => {
      let pts = h.is_completed ? 15 : 0;
      pts += Math.floor((h.logged_duration_mins || 0) / 3);
      return acc + pts;
    }, 0);

    // 2. Workout XP: +25 XP per completed workout session
    const bodyXp = (workouts || []).filter((w) => w.is_completed).length * 25;

    // 3. Daily Log XP: +20 XP per logged day (sleep, screen time, journal)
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

  const handleAddReward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRewardTitle.trim() || !newRewardCost || parseInt(newRewardCost, 10) <= 0) return;

    const payload = {
      user_id: userId,
      title: newRewardTitle.trim(),
      xp_cost: parseInt(newRewardCost, 10),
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

    if (totalXpEarned < reward.xp_cost) {
      alert(`You need ${reward.xp_cost - totalXpEarned} more XP to unlock this reward! Keep executing daily.`);
      return;
    }

    if (!window.confirm(`Claim "${reward.title}"? Treat yourself for earning ${reward.xp_cost} XP!`)) return;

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

  // ON-DEMAND GEMINI WEEKLY PERFORMANCE AUDIT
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
      const prompt = `Perform a weekly execution debrief based on cumulative stats:
- Total Protocol XP: ${totalXpEarned}
- Habit Execution XP: ${xpBreakdown.habitsXp}
- Fitness XP: ${xpBreakdown.bodyXp}
- Goal Achievement XP: ${xpBreakdown.goalsXp}

Tasks:
1. Determine weekly completion score percentage (integer 50-100).
2. Award medal_type ("Bronze", "Silver", "Gold", or "Diamond").
3. Write a 1-sentence high-performance debrief statement.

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
          ai_debrief: parsed.ai_debrief || 'Strong protocol adherence across habits and fitness tracking.',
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

  // Level & Rank Calculations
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
    <div className="space-y-6">
      
      {/* 1. EXECUTIVE LEVEL & XP PROGRESS BANNER */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-lg border border-emerald-200">
                Level {currentLevel}
              </span>
              <span className="text-sm font-black text-slate-900">{getRankTitle(currentLevel)}</span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Earn XP by completing habits, workouts, daily reflections, and strategic goals
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-center">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Total Lifetime XP</span>
              <span className="text-lg font-black text-slate-900">⭐ {totalXpEarned.toLocaleString()}</span>
            </div>
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-center">
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 block">Available Vault XP</span>
              <span className="text-lg font-black text-emerald-950">💎 {availableXp.toLocaleString()}</span>
            </div>
          </div>
        </div>

        {/* Level XP Progress Bar */}
        <div className="space-y-1">
          <div className="flex justify-between text-xs font-bold text-slate-600">
            <span>Level {currentLevel} Progress</span>
            <span>{xpInCurrentLevel} / 500 XP to Level {currentLevel + 1} ({levelProgressPct}%)</span>
          </div>
          <div className="w-full bg-slate-100 rounded-full h-3 overflow-hidden">
            <div
              className="bg-emerald-600 h-full transition-all duration-500 rounded-full"
              style={{ width: `${levelProgressPct}%` }}
            />
          </div>
        </div>

        {/* XP EARNED BREAKDOWN TILES */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs font-bold">
          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl">
            <span className="text-[10px] text-slate-400 block uppercase">⚡ Habits & Focus</span>
            <span className="text-slate-800">+{xpBreakdown.habitsXp} XP</span>
          </div>
          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl">
            <span className="text-[10px] text-slate-400 block uppercase">🏋️ Fitness & Workouts</span>
            <span className="text-slate-800">+{xpBreakdown.bodyXp} XP</span>
          </div>
          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl">
            <span className="text-[10px] text-slate-400 block uppercase">✍️ Daily Journal Logs</span>
            <span className="text-slate-800">+{xpBreakdown.dailyLogXp} XP</span>
          </div>
          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl">
            <span className="text-[10px] text-slate-400 block uppercase">🎯 Strategic Goals</span>
            <span className="text-slate-800">+{xpBreakdown.goalsXp} XP</span>
          </div>
        </div>
      </div>

      {/* 2. SELF-REWARD VAULT (REAL-LIFE INCENTIVES) */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-xl font-black text-slate-900">🎁 Self-Reward Vault</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Set real-life treats and redeem them using earned Zeno XP
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowRewardModal(true)}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-all cursor-pointer shadow-xs"
          >
            + Add Personal Reward
          </button>
        </div>

        {rewards.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {rewards.map((reward) => {
              const canAfford = availableXp >= reward.xp_cost;

              return (
                <div
                  key={reward.id}
                  className={`p-4 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                    reward.is_claimed
                      ? 'bg-slate-50 border-slate-200 opacity-60'
                      : canAfford
                      ? 'bg-emerald-50/40 border-emerald-300'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div>
                    <span className={`text-sm font-bold block ${reward.is_claimed ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                      {reward.title}
                    </span>
                    <span className="text-xs font-black text-emerald-700 mt-0.5 block">
                      ⭐ {reward.xp_cost.toLocaleString()} XP Cost
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {reward.is_claimed ? (
                      <span className="text-xs font-bold text-emerald-800 bg-emerald-100 px-3 py-1 rounded-xl">
                        Claimed ✓
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleClaimReward(reward)}
                        disabled={!canAfford}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                          canAfford
                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                            : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                        }`}
                      >
                        {canAfford ? 'Redeem Reward 🎁' : 'Need More XP'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => reward.id && handleDeleteReward(reward.id)}
                      className="text-xs font-bold text-rose-500 hover:bg-rose-50 p-1.5 rounded-lg cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="py-8 bg-slate-50 border border-slate-200 rounded-2xl text-center space-y-2">
            <span className="text-2xl">🎁</span>
            <p className="text-xs font-bold text-slate-700">No personal rewards added yet.</p>
            <p className="text-[11px] text-slate-400">
              Add treats like "Favorite Cheat Meal (500 XP)" or "New Workout Gear (2500 XP)".
            </p>
          </div>
        )}
      </div>

      {/* 3. WEEKLY PERFORMANCE MEDAL CABINET */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-xl font-black text-slate-900">🏅 Weekly Medal Cabinet</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Weekly execution badges awarded based on protocol adherence
            </p>
          </div>

          <button
            type="button"
            onClick={runWeeklyMedalAudit}
            disabled={isAuditingWeek}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50 self-start sm:self-auto"
          >
            {isAuditingWeek ? 'Gemini Auditing Week...' : '⚡ Audit Weekly Performance'}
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
                className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2 flex items-start gap-3"
              >
                <span className="text-3xl">{medalIcon}</span>
                <div className="space-y-1 flex-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-slate-900">{medal.week_label}</span>
                    <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-md border ${badgeColor}`}>
                      {medal.medal_type} ({medal.score_pct}%)
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 font-medium italic leading-relaxed">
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-black text-slate-900 border-b border-slate-100 pb-2">
              Add Personal Reward
            </h3>

            <form onSubmit={handleAddReward} className="space-y-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Reward Name / Title *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Favorite Cheat Meal / Buy Tech Accessory"
                  value={newRewardTitle}
                  onChange={(e) => setNewRewardTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600"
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
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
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