import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';

export const DashboardTab: React.FC<{ userId: string }> = ({ userId }) => {
  const [selectedDate, setSelectedDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );
  const [dailyLog, setDailyLog] = useState<{ sleep_hours: number; screen_time_hours: number } | null>(null);
  const [activeChallenge, setActiveChallenge] = useState<any>(null);
  const [habitsSummary, setHabitsSummary] = useState<any[]>([]);

  useEffect(() => {
    fetchDashboardData(selectedDate);
  }, [selectedDate, userId]);

  const fetchDashboardData = async (dateStr: string) => {
    // 1. Fetch Sleep & Screen Time Log for Date
    const { data: log } = await supabase
      .from('daily_logs')
      .select('*')
      .eq('user_id', userId)
      .eq('log_date', dateStr)
      .maybeSingle();

    setDailyLog(log ? { sleep_hours: log.sleep_hours, screen_time_hours: log.screen_time_hours } : null);

    // 2. Fetch Active Discipline Protocol
    const { data: challenge } = await supabase
      .from('challenges')
      .select('*')
      .eq('user_id', userId)
      .eq('is_active', true)
      .maybeSingle();

    setActiveChallenge(challenge);

    // 3. Fetch Recorded Habits & Logs for Date
    const { data: habits } = await supabase.from('habits').select('*').eq('user_id', userId);
    const { data: habitLogs } = await supabase
      .from('habit_logs')
      .select('*')
      .eq('user_id', userId)
      .eq('log_date', dateStr);

    if (habits) {
      const logMap = new Map((habitLogs || []).map((l) => [l.habit_id, l]));
      const summary = habits.map((h) => {
        const l = logMap.get(h.id);
        return {
          ...h,
          is_completed: l ? l.is_completed : false,
          logged_duration_mins: l ? l.logged_duration_mins : 0,
        };
      });
      setHabitsSummary(summary);
    }
  };

  const completedCount = habitsSummary.filter((h) => h.is_completed).length;

  return (
    <div className="space-y-6">
      
      {/* Date Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900">Dashboard Insights</h1>
          <p className="text-xs text-slate-500 mt-0.5">Historical non-negotiables & efficiency logs overview.</p>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-xs font-bold text-slate-600">Select Date:</label>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 cursor-pointer"
          />
        </div>
      </div>

      {/* Metric Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Sleep Log Card */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Sleep Log</span>
          <div className="flex items-baseline gap-1">
            <span className="text-3xl font-black text-slate-900">{dailyLog?.sleep_hours ?? 0}</span>
            <span className="text-xs font-bold text-slate-500">hrs</span>
          </div>
          <p className="text-[11px] text-slate-400">Recorded for {selectedDate}</p>
        </div>

        {/* Screen Time Card */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Screen Time</span>
          <div className="flex items-baseline gap-1">
            <span className="text-3xl font-black text-slate-900">{dailyLog?.screen_time_hours ?? 0}</span>
            <span className="text-xs font-bold text-slate-500">hrs</span>
          </div>
          <p className="text-[11px] text-slate-400">Recorded for {selectedDate}</p>
        </div>

        {/* Habit Completion Ratio */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Daily Habit Score</span>
          <div className="flex items-baseline gap-1">
            <span className="text-3xl font-black text-emerald-600">
              {completedCount} / {habitsSummary.length}
            </span>
            <span className="text-xs font-bold text-slate-500">done</span>
          </div>
          <p className="text-[11px] text-slate-400">Recorded for {selectedDate}</p>
        </div>
      </div>

      {/* Active Discipline Sprint Banner */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-2">
        <h2 className="text-sm font-black uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2">
          Active Protocol Status
        </h2>
        {activeChallenge ? (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex justify-between items-center">
            <div>
              <span className="text-xs font-black text-emerald-800 uppercase tracking-wider block">⚡ Protocol Active</span>
              <p className="text-sm font-bold text-slate-900 mt-0.5">{activeChallenge.duration_days}-Day Sprint</p>
              <p className="text-xs text-slate-500">Started: {new Date(activeChallenge.start_date).toLocaleDateString()}</p>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-400 py-2">No active protocol sprint running.</p>
        )}
      </div>

      {/* Daily Non-Negotiables Detailed History */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <h2 className="text-sm font-black uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2">
          Habits Logged for {selectedDate}
        </h2>

        {habitsSummary.length > 0 ? (
          <div className="space-y-2">
            {habitsSummary.map((h) => (
              <div
                key={h.id}
                className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between"
              >
                <div className="flex items-center gap-3">
                  <span className="text-lg">{h.emoji || '⚡'}</span>
                  <div>
                    <span className="text-xs font-bold text-slate-900 block">{h.title}</span>
                    {h.habit_type === 'time_focused' && (
                      <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded">
                        Logged: {h.logged_duration_mins} / {h.target_duration_mins} mins
                      </span>
                    )}
                  </div>
                </div>

                <span
                  className={`text-xs font-bold px-2.5 py-1 rounded-full border ${
                    h.is_completed
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-slate-100 text-slate-500 border-slate-200'
                  }`}
                >
                  {h.is_completed ? 'Completed ✓' : 'Pending'}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-400 py-3 text-center">No habits logged for this date.</p>
        )}
      </div>

    </div>
  );
};