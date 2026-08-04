import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';

interface Challenge {
  id?: string;
  duration_days: number;
  start_date: string;
  is_active: boolean;
  status?: string;
  created_at?: string;
}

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

  // Form State
  const [customDays, setCustomDays] = useState<number>(30);
  const [startDateStr, setStartDateStr] = useState<string>(
    new Date().toISOString().split('T')[0]
  );

  // Countdown State
  const [timerPhase, setTimerPhase] = useState<'upcoming' | 'active' | 'completed'>('active');
  const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0 });

  useEffect(() => {
    fetchChallenges();
  }, [userId]);

  useEffect(() => {
    if (!activeChallenge || !activeChallenge.start_date) return;

    const updateTimer = () => {
      const startMs = new Date(activeChallenge.start_date).getTime();
      const endMs = startMs + activeChallenge.duration_days * 24 * 60 * 60 * 1000;
      const nowMs = Date.now();

      if (nowMs < startMs) {
        setTimerPhase('upcoming');
        const diff = startMs - nowMs;
        setTimeLeft(calculateDiffParts(diff));
      } else if (nowMs >= startMs && nowMs < endMs) {
        setTimerPhase('active');
        const diff = endMs - nowMs;
        setTimeLeft(calculateDiffParts(diff));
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
    const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((diffMs % (1000 * 60)) / 1000);
    return { days, hours, minutes, seconds };
  };

  const fetchChallenges = async () => {
    const { data } = await supabase
      .from('challenges')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (data) {
      const active = data.find((c) => c.is_active === true) || null;
      const completed = data.filter((c) => c.is_active === false && c.status === 'completed');
      const archived = data.filter((c) => c.is_active === false && c.status !== 'completed');
      setActiveChallenge(active);
      setCompletedChallenges(completed);
      setArchivedChallenges(archived);
    }
  };

  const startNewChallenge = async () => {
    if (!customDays || customDays <= 0 || !startDateStr) return;

    // Archive any running active challenge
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

    if (error) {
      alert(`Error starting countdown: ${error.message}`);
    } else {
      fetchChallenges();
    }
  };

  const stopAndArchiveChallenge = async () => {
    if (!activeChallenge?.id) return;
    await supabase
      .from('challenges')
      .update({ is_active: false, status: 'archived' })
      .eq('id', activeChallenge.id);

    fetchChallenges();
  };

  const deleteChallenge = async (id: string) => {
    if (!confirm('Are you sure you want to delete this challenge permanently?')) return;
    await supabase.from('challenges').delete().eq('id', id);
    fetchChallenges();
  };

  return (
    <div className="space-y-6">
      
      {/* 1. IN PROGRESS / ACTIVE CHALLENGE */}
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

            {/* Countdown Grid */}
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
          /* Launch Form */
          <div className="space-y-4">
            <p className="text-xs text-slate-500">No active sprint running. Launch a new precision countdown sprint below:</p>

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

      {/* 2. COMPLETED CHALLENGES */}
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

      {/* 3. ARCHIVED CHALLENGES */}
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