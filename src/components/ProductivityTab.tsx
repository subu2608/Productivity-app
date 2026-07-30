import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { logTaskTime, fetchUserTasks } from '../services/appservice';
import type { Task, TaskEntry } from '../types/database';
import { Play, Pause, Square, Plus, Clock, CheckCircle2 } from 'lucide-react';

export const ProductivityTab: React.FC = () => {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');
  const [newTaskName, setNewTaskName] = useState('');
  const [targetMinutes, setTargetMinutes] = useState(30);
  const [todayEntries, setTodayEntries] = useState<TaskEntry[]>([]);
  
  // Stopwatch State
  const [seconds, setSeconds] = useState(0);
  const [isActive, setIsActive] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Manual Log State
  const [manualMinutes, setManualMinutes] = useState('');
  const [loading, setLoading] = useState(false);

  // Fetch Tasks and Today's Entries on load
  useEffect(() => {
    loadTasks();
    loadTodayEntries();
  }, []);

  // Stopwatch ticking logic
  useEffect(() => {
    if (isActive) {
      timerRef.current = setInterval(() => {
        setSeconds((prev) => prev + 1);
      }, 1000);
    } else if (!isActive && timerRef.current) {
      clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isActive]);

  const loadTasks = async () => {
    try {
      const data = await fetchUserTasks();
      setTasks(data || []);
      if (data && data.length > 0) {
        setSelectedTaskId(data[0].id);
      }
    } catch (err) {
      console.error('Error loading tasks:', err);
    }
  };

  const loadTodayEntries = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const todayStr = new Date().toISOString().split('T')[0];
      const { data, error } = await supabase
        .from('task_entries')
        .select('*')
        .eq('user_id', user.id)
        .eq('entry_date', todayStr);

      if (!error && data) {
        setTodayEntries(data as TaskEntry[]);
      }
    } catch (err) {
      console.error('Error loading entries:', err);
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskName.trim()) return;

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { data, error } = await supabase
        .from('tasks')
        .insert([{
          user_id: user.id,
          name: newTaskName.trim(),
          target_minutes: targetMinutes
        }])
        .select();

      if (error) throw error;

      if (data && data.length > 0) {
        setTasks((prev) => [...prev, data[0]]);
        setSelectedTaskId(data[0].id);
        setNewTaskName('');
      }
    } catch (err) {
      console.error('Error creating task:', err);
    }
  };

  const handleStopAndSave = async () => {
    setIsActive(false);
    if (seconds < 10) {
      alert('Session too short to record (must be at least 10 seconds).');
      setSeconds(0);
      return;
    }

    const elapsedMinutes = Number((seconds / 60).toFixed(2));
    await saveEntry(elapsedMinutes, 'stopwatch');
    setSeconds(0);
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const mins = parseFloat(manualMinutes);
    if (isNaN(mins) || mins <= 0) return;

    await saveEntry(mins, 'manual');
    setManualMinutes('');
  };

  const saveEntry = async (minutes: number, source: 'stopwatch' | 'manual') => {
    if (!selectedTaskId) {
      alert('Please select or create a task first!');
      return;
    }

    setLoading(true);
    try {
      const todayStr = new Date().toISOString().split('T')[0];
      const newEntry = await logTaskTime({
        task_id: selectedTaskId,
        entry_date: todayStr,
        focused_minutes: minutes,
        source
      });

      setTodayEntries((prev) => [...prev, newEntry]);
    } catch (err) {
      console.error('Failed to log time:', err);
      alert('Could not save session to database.');
    } finally {
      setLoading(false);
    }
  };

  // Helper formatting for Stopwatch display (HH:MM:SS)
  const formatTime = (totalSecs: number) => {
    const hrs = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;
    return `${hrs > 0 ? `${hrs}:` : ''}${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Calculate task specific stats
  const getTaskLoggedMinutes = (taskId: string) => {
    return todayEntries
      .filter((entry) => entry.task_id === taskId)
      .reduce((sum, entry) => sum + Number(entry.focused_minutes), 0);
  };

  const selectedTask = tasks.find((t) => t.id === selectedTaskId);
  const currentLoggedMins = selectedTaskId ? getTaskLoggedMinutes(selectedTaskId) : 0;

  return (
    <div style={styles.container}>
      <h2 style={styles.heading}>Productivity & Task Stopwatch</h2>

      {/* 1. Task Selection & Creation Section */}
      <div style={styles.card}>
        <h3 style={styles.cardTitle}>1. Select or Create Task</h3>
        
        {tasks.length > 0 ? (
          <div style={styles.inputGroup}>
            <label style={styles.label}>Active Task</label>
            <select
              value={selectedTaskId}
              onChange={(e) => setSelectedTaskId(e.target.value)}
              style={styles.select}
              disabled={isActive}
            >
              {tasks.map((task) => (
                <option key={task.id} value={task.id}>
                  {task.name} (Goal: {task.target_minutes} mins)
                </option>
              ))}
            </select>
          </div>
        ) : (
          <p style={styles.subtext}>No active tasks found. Create one below to begin tracking.</p>
        )}

        <form onSubmit={handleCreateTask} style={styles.createForm}>
          <input
            type="text"
            placeholder="New Task Name (e.g., Coding, Math Study)"
            value={newTaskName}
            onChange={(e) => setNewTaskName(e.target.value)}
            style={styles.input}
            required
          />
          <input
            type="number"
            placeholder="Target Mins"
            value={targetMinutes}
            onChange={(e) => setTargetMinutes(parseInt(e.target.value) || 0)}
            style={{ ...styles.input, width: '100px' }}
            min="5"
          />
          <button type="submit" style={styles.addBtn}>
            <Plus size={16} /> Add Task
          </button>
        </form>
      </div>

      {/* 2. Interactive Stopwatch Section */}
      {selectedTask && (
        <div style={styles.card}>
          <div style={styles.timerHeader}>
            <h3 style={styles.cardTitle}>{selectedTask.name}</h3>
            <span style={styles.badge}>
              {currentLoggedMins.toFixed(1)} / {selectedTask.target_minutes} mins today
            </span>
          </div>

          <div style={styles.timerDisplay}>
            {formatTime(seconds)}
          </div>

          <div style={styles.controls}>
            {!isActive ? (
              <button onClick={() => setIsActive(true)} style={styles.startBtn}>
                <Play size={20} /> Start Focus
              </button>
            ) : (
              <button onClick={() => setIsActive(false)} style={styles.pauseBtn}>
                <Pause size={20} /> Pause
              </button>
            )}

            <button
              onClick={handleStopAndSave}
              disabled={seconds === 0 || loading}
              style={{
                ...styles.stopBtn,
                opacity: seconds === 0 || loading ? 0.5 : 1,
              }}
            >
              <Square size={20} /> Finish & Save
            </button>
          </div>

          {/* Quick Manual Log Backup */}
          <div style={styles.manualSection}>
            <hr style={styles.divider} />
            <p style={styles.subtext}>Or log time manually:</p>
            <form onSubmit={handleManualSubmit} style={styles.manualForm}>
              <input
                type="number"
                step="0.5"
                placeholder="Minutes spent"
                value={manualMinutes}
                onChange={(e) => setManualMinutes(e.target.value)}
                style={styles.input}
              />
              <button type="submit" disabled={loading} style={styles.manualBtn}>
                <Clock size={16} /> Log Manual Time
              </button>
            </form>
          </div>
        </div>
      )}

      {/* 3. Today's Log Summary */}
      <div style={styles.card}>
        <h3 style={styles.cardTitle}>Today's Focus Log</h3>
        {todayEntries.length === 0 ? (
          <p style={styles.subtext}>No focus sessions logged for today yet.</p>
        ) : (
          <ul style={styles.logList}>
            {todayEntries.map((entry) => {
              const matchedTask = tasks.find((t) => t.id === entry.task_id);
              return (
                <li key={entry.id} style={styles.logItem}>
                  <div style={styles.logItemLeft}>
                    <CheckCircle2 size={18} color="#16a34a" />
                    <strong>{matchedTask?.name || 'Task'}</strong>
                  </div>
                  <span style={styles.logItemRight}>
                    +{entry.focused_minutes} mins ({entry.source})
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};

// Inline styling for instant display without CSS file setup
const styles: Record<string, React.CSSProperties> = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.5rem',
  },
  heading: {
    fontSize: '1.5rem',
    fontWeight: 'bold',
    color: '#111827',
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: '12px',
    padding: '1.5rem',
    boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
    border: '1px solid #e5e7eb',
  },
  cardTitle: {
    fontSize: '1.1rem',
    fontWeight: '600',
    color: '#374151',
    marginBottom: '1rem',
  },
  inputGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.35rem',
    marginBottom: '1rem',
  },
  label: {
    fontSize: '0.875rem',
    fontWeight: '500',
    color: '#4b5563',
  },
  select: {
    padding: '0.6rem',
    borderRadius: '8px',
    border: '1px solid #d1d5db',
    fontSize: '1rem',
  },
  input: {
    padding: '0.6rem',
    borderRadius: '8px',
    border: '1px solid #d1d5db',
    fontSize: '1rem',
    flex: 1,
  },
  createForm: {
    display: 'flex',
    gap: '0.5rem',
    marginTop: '0.5rem',
  },
  addBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.25rem',
    backgroundColor: '#2563eb',
    color: '#ffffff',
    border: 'none',
    borderRadius: '8px',
    padding: '0.6rem 1rem',
    fontWeight: '600',
    cursor: 'pointer',
  },
  timerHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  badge: {
    backgroundColor: '#eff6ff',
    color: '#1d4ed8',
    padding: '0.25rem 0.75rem',
    borderRadius: '9999px',
    fontSize: '0.875rem',
    fontWeight: '600',
  },
  timerDisplay: {
    fontSize: '3.5rem',
    fontWeight: 'bold',
    fontFamily: 'monospace',
    textAlign: 'center',
    margin: '1.5rem 0',
    color: '#1f2937',
  },
  controls: {
    display: 'flex',
    justifyContent: 'center',
    gap: '1rem',
  },
  startBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    backgroundColor: '#16a34a',
    color: '#ffffff',
    border: 'none',
    borderRadius: '8px',
    padding: '0.75rem 1.5rem',
    fontSize: '1rem',
    fontWeight: '600',
    cursor: 'pointer',
  },
  pauseBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    backgroundColor: '#d97706',
    color: '#ffffff',
    border: 'none',
    borderRadius: '8px',
    padding: '0.75rem 1.5rem',
    fontSize: '1rem',
    fontWeight: '600',
    cursor: 'pointer',
  },
  stopBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    backgroundColor: '#dc2626',
    color: '#ffffff',
    border: 'none',
    borderRadius: '8px',
    padding: '0.75rem 1.5rem',
    fontSize: '1rem',
    fontWeight: '600',
    cursor: 'pointer',
  },
  divider: {
    margin: '1.5rem 0 1rem 0',
    border: 'none',
    borderTop: '1px solid #f3f4f6',
  },
  subtext: {
    fontSize: '0.875rem',
    color: '#6b7280',
    marginBottom: '0.5rem',
  },
  manualForm: {
    display: 'flex',
    gap: '0.5rem',
  },
  manualBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.25rem',
    backgroundColor: '#4b5563',
    color: '#ffffff',
    border: 'none',
    borderRadius: '8px',
    padding: '0.6rem 1rem',
    fontWeight: '600',
    cursor: 'pointer',
  },
  logList: {
    listStyle: 'none',
    padding: 0,
    margin: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
  },
  logItem: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '0.75rem',
    backgroundColor: '#f9fafb',
    borderRadius: '8px',
    border: '1px solid #f3f4f6',
  },
  logItemLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
  },
  logItemRight: {
    fontSize: '0.875rem',
    fontWeight: '600',
    color: '#374151',
  },
};