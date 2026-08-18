import { useState, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { GoogleGenAI } from '@google/genai';

interface Challenge {
  id?: string;
  duration_days: number;
  start_date: string;
  is_active: boolean;
  status?: string;
  created_at?: string;
}

interface PillarScores {
  recoveryScore: number;    // Based on sleep & screen time
  disciplineScore: number;  // Based on habit completion
  physicalScore: number;    // Based on workout burn & activity
  visionScore: number;      // Based on active goals progress
  overallReadiness: number;
}

interface AiSynthesisResult {
  conditionStatus: 'Peak Condition' | 'Moderate Momentum' | 'High Fatigue Risk';
  actionProtocol: string[];
  crossPillarInsight: string;
}

interface DailyTokenUsage {
  usedTokens: number;
  dailyBudget: number;
  lastCallTokens: number;
}

const DAILY_TOKEN_BUDGET = 50000; // Customizable daily quota

const formatLocalDate = (isoString?: string): string => {
  if (!isoString) return '';
  const d = new Date(isoString);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
};

const getEndDateFormatted = (isoString?: string, durationDays: number = 30): string => {
  if (!isoString) return '';
  const startMs = new Date(isoString).getTime();
  const endMs = startMs + durationDays * 24 * 60 * 60 * 1000;
  return formatLocalDate(new Date(endMs).toISOString());
};

export function DashboardTab({ userId }: { userId: string }) {
  const [activeChallenge, setActiveChallenge] = useState<Challenge | null>(null);
  const [completedChallenges, setCompletedChallenges] = useState<Challenge[]>([]);
  const [archivedChallenges, setArchivedChallenges] = useState<Challenge[]>([]);

  // Form & Countdown State
  const [customDays, setCustomDays] = useState<number>(30);
  const [startDateStr, setStartDateStr] = useState<string>(
    new Date().toISOString().split('T')[0]
  );
  const [timerPhase, setTimerPhase] = useState<'upcoming' | 'active' | 'completed'>('active');
  const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0 });

  // Pillar Scores & AI State
  const [pillarScores, setPillarScores] = useState<PillarScores>({
    recoveryScore: 0,
    disciplineScore: 0,
    physicalScore: 0,
    visionScore: 0,
    overallReadiness: 0,
  });
  const [isGeneratingSynthesis, setIsGeneratingSynthesis] = useState<boolean>(false);
  const [aiSynthesis, setAiSynthesis] = useState<AiSynthesisResult | null>(null);
  const [tokenUsage, setTokenUsage] = useState<DailyTokenUsage>({
    usedTokens: 0,
    dailyBudget: DAILY_TOKEN_BUDGET,
    lastCallTokens: 0,
  });

  const autoRunTriggered = useRef<boolean>(false);

  const getApiKey = () => {
    return (
      (import.meta as any).env?.VITE_GEMINI_API_KEY ||
      (import.meta as any).env?.GEMINI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      ''
    );
  };

  useEffect(() => {
    fetchChallenges();
    loadDailyTokenUsage();
    initDashboardData();
  }, [userId]);

  // Challenge Countdown Ticker
  useEffect(() => {
    if (!activeChallenge || !activeChallenge.start_date) return;

    const updateTimer = () => {
      const startMs = new Date(activeChallenge.start_date).getTime();
      const endMs = startMs + activeChallenge.duration_days * 24 * 60 * 60 * 1000;
      const nowMs = Date.now();

      if (nowMs < startMs) {
        setTimerPhase('upcoming');
        setTimeLeft(calculateDiffParts(startMs - nowMs));
      } else if (nowMs >= startMs && nowMs < endMs) {
        setTimerPhase('active');
        setTimeLeft(calculateDiffParts(endMs - nowMs));
      } else {
        setTimerPhase('completed');
        setTimeLeft({ days: 0, hours: 0, minutes: 0, seconds: 0 });
      }
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [activeChallenge]);

  const calculateDiffParts = (diffMs: number) => {
    if (diffMs <= 0) return { days: 0, hours: 0, minutes: 0, seconds: 0 };
    return {
      days: Math.floor(diffMs / (1000 * 60 * 60 * 24)),
      hours: Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60)),
      minutes: Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60)),
      seconds: Math.floor((diffMs % (1000 * 60)) / 1000),
    };
  };

  const loadDailyTokenUsage = () => {
    const today = new Date().toISOString().split('T')[0];
    const stored = localStorage.getItem(`zeno_tokens_${userId}_${today}`);
    if (stored) {
      try {
        setTokenUsage(JSON.parse(stored));
      } catch (e) {}
    }
  };

  const updateTokenStorage = (tokensAdded: number) => {
    const today = new Date().toISOString().split('T')[0];
    setTokenUsage((prev) => {
      const updated: DailyTokenUsage = {
        usedTokens: prev.usedTokens + tokensAdded,
        dailyBudget: DAILY_TOKEN_BUDGET,
        lastCallTokens: tokensAdded,
      };
      localStorage.setItem(`zeno_tokens_${userId}_${today}`, JSON.stringify(updated));
      return updated;
    });
  };

  const initDashboardData = async () => {
    const scores = await calculateLocalPillarScores();
    const today = new Date().toISOString().split('T')[0];
    const cached = localStorage.getItem(`zeno_synthesis_${userId}_${today}`);

    if (cached) {
      try {
        setAiSynthesis(JSON.parse(cached));
        return;
      } catch (e) {}
    }

    if (!autoRunTriggered.current) {
      autoRunTriggered.current = true;
      runAiPerformanceSynthesis(scores);
    }
  };

  const calculateLocalPillarScores = async (): Promise<PillarScores> => {
    const today = new Date().toISOString().split('T')[0];

    const [{ data: logs }, { data: habits }, { data: habitLogs }, { data: workouts }, { data: goals }] =
      await Promise.all([
        supabase.from('daily_logs').select('*').eq('user_id', userId).eq('log_date', today).maybeSingle(),
        supabase.from('habits').select('*').eq('user_id', userId),
        supabase.from('habit_logs').select('*').eq('user_id', userId).eq('log_date', today),
        supabase.from('daily_workout_logs').select('*').eq('user_id', userId).eq('log_date', today),
        supabase.from('user_goals').select('*').eq('user_id', userId),
      ]);

    const sleep = logs?.sleep_hours || 0;
    const screen = logs?.screen_time_hours || 0;
    const sleepScore = Math.min(100, Math.round((sleep / 8) * 100));
    const screenPenalty = screen > 3 ? (screen - 3) * 10 : 0;
    const recoveryScore = Math.max(0, Math.round(sleepScore - screenPenalty));

    const totalHabits = habits?.length || 0;
    const completedHabits = habitLogs?.filter((l) => l.is_completed)?.length || 0;
    const disciplineScore = totalHabits > 0 ? Math.round((completedHabits / totalHabits) * 100) : 0;

    const workoutsDone = workouts?.filter((w) => w.is_completed)?.length || 0;
    const physicalScore = workoutsDone > 0 ? Math.min(100, workoutsDone * 50) : 0;

    const totalGoals = goals?.length || 0;
    const activeGoals = goals?.filter((g) => g.status === 'In Progress' || g.status === 'Achieved')?.length || 0;
    const visionScore = totalGoals > 0 ? Math.round((activeGoals / totalGoals) * 100) : 0;

    const overallReadiness = Math.round(
      recoveryScore * 0.3 + disciplineScore * 0.3 + physicalScore * 0.2 + visionScore * 0.2
    );

    const calculated: PillarScores = {
      recoveryScore,
      disciplineScore,
      physicalScore,
      visionScore,
      overallReadiness,
    };

    setPillarScores(calculated);
    return calculated;
  };

  const runAiPerformanceSynthesis = async (scoresToUse?: PillarScores) => {
    setIsGeneratingSynthesis(true);
    const scores = scoresToUse || pillarScores;

    try {
      const apiKey = getApiKey();
      if (!apiKey) {
        setIsGeneratingSynthesis(false);
        return;
      }

      const today = new Date().toISOString().split('T')[0];
      const ai = new GoogleGenAI({ apiKey });

      const prompt = `Synthesize performance diagnostic data for date ${today}:
      - Overall Readiness: ${scores.overallReadiness}%
      - Recovery Pillar (Sleep/Screen): ${scores.recoveryScore}%
      - Discipline Pillar (Habits): ${scores.disciplineScore}%
      - Physical Pillar (Workouts): ${scores.physicalScore}%
      - Vision Pillar (Goals): ${scores.visionScore}%

      Task:
      1. Assign conditionStatus: "Peak Condition" | "Moderate Momentum" | "High Fatigue Risk".
      2. Provide exactly 3 high-impact tactical commands for today in an "actionProtocol" array.
      3. Write 1 concise sentence as "crossPillarInsight".

      Return ONLY JSON:
      {
        "conditionStatus": "Peak Condition" | "Moderate Momentum" | "High Fatigue Risk",
        "actionProtocol": ["Command 1", "Command 2", "Command 3"],
        "crossPillarInsight": "string"
      }`;

      const response: any = await ai.models.generateContent({
        model: 'gemini-3.5-flash',
        contents: prompt,
      });

      const totalTokens = response?.usageMetadata?.totalTokenCount || 280;
      updateTokenStorage(totalTokens);

      let text = response.text || '';
      text = text.replace(/```json/g, '').replace(/```/g, '').trim();
      const match = text.match(/\{[\s\S]*\}/);

      if (match) {
        const result: AiSynthesisResult = JSON.parse(match[0]);
        setAiSynthesis(result);
        localStorage.setItem(`zeno_synthesis_${userId}_${today}`, JSON.stringify(result));
      }
    } catch (err) {
      console.error('Synthesis error:', err);
    } finally {
      setIsGeneratingSynthesis(false);
    }
  };

  const fetchChallenges = async () => {
    const { data } = await supabase
      .from('challenges')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (data) {
      setActiveChallenge(data.find((c) => c.is_active === true) || null);
      setCompletedChallenges(data.filter((c) => c.is_active === false && c.status === 'completed'));
      setArchivedChallenges(data.filter((c) => c.is_active === false && c.status !== 'completed'));
    }
  };

  const startNewChallenge = async () => {
    if (!customDays || customDays <= 0 || !startDateStr) return;

    if (activeChallenge?.id) {
      await supabase
        .from('challenges')
        .update({ is_active: false, status: 'archived' })
        .eq('id', activeChallenge.id);
    }

    const [year, month, day] = startDateStr.split('-').map(Number);
    const localStartDate = new Date(year, month - 1, day, 0, 0, 0, 0);

    const newChallenge = {
      user_id: userId,
      duration_days: Number(customDays),
      start_date: localStartDate.toISOString(),
      is_active: true,
      status: 'active',
    };

    const { error } = await supabase.from('challenges').insert(newChallenge);
    if (!error) fetchChallenges();
  };

  const stopAndArchiveChallenge = async () => {
    if (!activeChallenge?.id) return;
    await supabase.from('challenges').update({ is_active: false, status: 'archived' }).eq('id', activeChallenge.id);
    fetchChallenges();
  };

  const deleteChallenge = async (id: string) => {
    if (!confirm('Permanently delete this challenge?')) return;
    await supabase.from('challenges').delete().eq('id', id);
    fetchChallenges();
  };

  return (
    <div className="space-y-6">
      
      {/* 1. PERFORMANCE DIAGNOSTIC HUB */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-xl font-black text-slate-900">Daily Performance Diagnostic</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Automated 4-pillar readiness synthesis via Gemini 3.5 Flash
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="text-[11px] font-medium bg-slate-100 text-slate-700 px-3 py-1.5 rounded-xl border border-slate-200">
              ⚡ Tokens Today: <strong className="text-slate-900">{tokenUsage.usedTokens}</strong> / {tokenUsage.dailyBudget.toLocaleString()}
            </div>
            <button
              type="button"
              onClick={() => runAiPerformanceSynthesis()}
              disabled={isGeneratingSynthesis}
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-all cursor-pointer disabled:opacity-50"
              title="Force Refresh AI Protocol"
            >
              🔄
            </button>
          </div>
        </div>

        {/* 4-PILLAR PROGRESS MATRIX */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
            <div className="flex justify-between items-center text-xs font-bold">
              <span className="text-slate-600">🛌 Recovery Pillar</span>
              <span className="text-slate-900">{pillarScores.recoveryScore}%</span>
            </div>
            <div className="w-full bg-slate-200 rounded-full h-2">
              <div className="bg-sky-500 h-2 rounded-full transition-all" style={{ width: `${pillarScores.recoveryScore}%` }} />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
            <div className="flex justify-between items-center text-xs font-bold">
              <span className="text-slate-600">⚡ Habit Discipline</span>
              <span className="text-slate-900">{pillarScores.disciplineScore}%</span>
            </div>
            <div className="w-full bg-slate-200 rounded-full h-2">
              <div className="bg-emerald-600 h-2 rounded-full transition-all" style={{ width: `${pillarScores.disciplineScore}%` }} />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
            <div className="flex justify-between items-center text-xs font-bold">
              <span className="text-slate-600">🏋️ Physical Training</span>
              <span className="text-slate-900">{pillarScores.physicalScore}%</span>
            </div>
            <div className="w-full bg-slate-200 rounded-full h-2">
              <div className="bg-amber-500 h-2 rounded-full transition-all" style={{ width: `${pillarScores.physicalScore}%` }} />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
            <div className="flex justify-between items-center text-xs font-bold">
              <span className="text-slate-600">🎯 Strategic Goals</span>
              <span className="text-slate-900">{pillarScores.visionScore}%</span>
            </div>
            <div className="w-full bg-slate-200 rounded-full h-2">
              <div className="bg-indigo-600 h-2 rounded-full transition-all" style={{ width: `${pillarScores.visionScore}%` }} />
            </div>
          </div>
        </div>

        {/* AI REPORT VIEW */}
        {isGeneratingSynthesis ? (
          <div className="p-6 bg-slate-50 border border-slate-200 rounded-2xl flex items-center justify-center gap-2 text-xs font-bold text-slate-600 animate-pulse">
            <span>⚡ Fabricating structural performance protocol...</span>
          </div>
        ) : aiSynthesis ? (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
              <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                📌 Today's Tactical Command Protocol
              </span>
              <span className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-lg border ${
                aiSynthesis.conditionStatus === 'Peak Condition' ? 'bg-emerald-100 text-emerald-900 border-emerald-300' :
                aiSynthesis.conditionStatus === 'High Fatigue Risk' ? 'bg-rose-100 text-rose-900 border-rose-300' :
                'bg-amber-100 text-amber-900 border-amber-300'
              }`}>
                Status: {aiSynthesis.conditionStatus}
              </span>
            </div>

            <div className="space-y-1.5">
              {aiSynthesis.actionProtocol.map((cmd, i) => (
                <div key={i} className="flex items-start gap-2 text-xs font-bold text-slate-800">
                  <span className="text-emerald-600">✓</span>
                  <span>{cmd}</span>
                </div>
              ))}
            </div>

            {aiSynthesis.crossPillarInsight && (
              <p className="text-xs font-medium italic text-slate-600 pt-2 border-t border-slate-200/60">
                💡 <strong>Cross-Pillar Insight:</strong> {aiSynthesis.crossPillarInsight}
              </p>
            )}
          </div>
        ) : null}
      </div>

      {/* 2. ACTIVE CHALLENGE SPRINT */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <h2 className="text-xl font-black text-slate-900 border-b border-slate-100 pb-3">
          ⚡ In-Progress Discipline Sprint
        </h2>

        {activeChallenge ? (
          <div className="space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
              <div>
                <span className={`text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full border ${
                  timerPhase === 'upcoming' 
                    ? 'bg-amber-50 text-amber-800 border-amber-200' 
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                }`}>
                  {timerPhase === 'upcoming' ? '⌛ Protocol Pending Start' : `⚡ ${activeChallenge.duration_days}-Day Protocol Active`}
                </span>
                <div className="flex items-center gap-4 mt-2 text-xs text-slate-500 font-medium">
                  <span>Start: <strong className="text-slate-800">{formatLocalDate(activeChallenge.start_date)}</strong></span>
                  <span>•</span>
                  <span>End: <strong className="text-slate-800">{getEndDateFormatted(activeChallenge.start_date, activeChallenge.duration_days)}</strong></span>
                </div>
              </div>
              <button
                type="button"
                onClick={stopAndArchiveChallenge}
                className="text-xs font-bold text-rose-600 hover:bg-rose-50 px-3 py-1.5 rounded-lg border border-rose-200 cursor-pointer transition-all self-start md:self-auto"
              >
                Stop & Archive Sprint
              </button>
            </div>

            <div className="grid grid-cols-4 gap-3 text-center">
              {[
                { label: 'Days', val: timeLeft.days },
                { label: 'Hours', val: timeLeft.hours },
                { label: 'Minutes', val: timeLeft.minutes },
                { label: 'Seconds', val: timeLeft.seconds },
              ].map((item) => (
                <div key={item.label} className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                  <span className="block text-2xl md:text-3xl font-black text-slate-900 font-mono">
                    {String(item.val).padStart(2, '0')}
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {item.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-slate-500">No active sprint running. Launch a new countdown sprint below:</p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Start Date
                </label>
                <input
                  type="date"
                  value={startDateStr}
                  onChange={(e) => setStartDateStr(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Duration (Days)
                </label>
                <input
                  type="number"
                  min="1"
                  value={customDays}
                  onChange={(e) => setCustomDays(Number(e.target.value))}
                  placeholder="e.g. 30"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={startNewChallenge}
                  className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-all shadow-xs cursor-pointer"
                >
                  Start Countdown
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 3. COMPLETED CHALLENGES */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <h2 className="text-lg font-black text-slate-900 border-b border-slate-100 pb-3">
          🏆 Completed Challenges
        </h2>

        {completedChallenges.length > 0 ? (
          <div className="space-y-2">
            {completedChallenges.map((c) => (
              <div
                key={c.id}
                className="p-3 bg-emerald-50/50 border border-emerald-200 rounded-xl flex items-center justify-between text-xs"
              >
                <div>
                  <span className="font-bold text-emerald-900">{c.duration_days}-Day Sprint Completed ✓</span>
                  <span className="text-slate-400 mx-2">•</span>
                  <span className="text-slate-600">{formatLocalDate(c.start_date)} to {getEndDateFormatted(c.start_date, c.duration_days)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => c.id && deleteChallenge(c.id)}
                  className="text-rose-600 font-bold hover:underline text-[11px] cursor-pointer"
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-400 text-center py-2">No completed challenges recorded yet.</p>
        )}
      </div>

      {/* 4. ARCHIVED CHALLENGES */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <h2 className="text-lg font-black text-slate-900 border-b border-slate-100 pb-3">
          📁 Archived / Stopped Challenges
        </h2>

        {archivedChallenges.length > 0 ? (
          <div className="space-y-2">
            {archivedChallenges.map((c) => (
              <div
                key={c.id}
                className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between text-xs"
              >
                <div>
                  <span className="font-bold text-slate-800">{c.duration_days}-Day Sprint (Stopped)</span>
                  <span className="text-slate-400 mx-2">•</span>
                  <span className="text-slate-600">{formatLocalDate(c.start_date)} to {getEndDateFormatted(c.start_date, c.duration_days)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => c.id && deleteChallenge(c.id)}
                  className="text-rose-600 font-bold hover:underline text-[11px] cursor-pointer"
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-400 text-center py-2">No archived challenges.</p>
        )}
      </div>

    </div>
  );
}

export default DashboardTab;