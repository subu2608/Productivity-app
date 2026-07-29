import React, { useState, useEffect } from 'react';
import { } from '../lib/supabase';
import { logWorkout, fetchDailyWorkouts } from '../services/appservice';
import type { WorkoutEntry } from '../types/database';
import { Flame, Plus, CheckCircle2, Trophy } from 'lucide-react';

type ExerciseType = 'pushups' | 'squats' | 'jumping_jacks' | 'mountain_climbers' | 'plank' | 'custom';

interface ExerciseOption {
  type: ExerciseType;
  label: string;
  defaultUnit: 'reps' | 'minutes';
  approxCaloriesPerUnit: number; // Estimated burn rate per rep or minute
}

const EXERCISE_OPTIONS: ExerciseOption[] = [
  { type: 'pushups', label: 'Push-ups', defaultUnit: 'reps', approxCaloriesPerUnit: 0.5 },
  { type: 'squats', label: 'Squats', defaultUnit: 'reps', approxCaloriesPerUnit: 0.4 },
  { type: 'jumping_jacks', label: 'Jumping Jacks', defaultUnit: 'reps', approxCaloriesPerUnit: 0.2 },
  { type: 'mountain_climbers', label: 'Mountain Climbers', defaultUnit: 'reps', approxCaloriesPerUnit: 0.3 },
  { type: 'plank', label: 'Plank Hold', defaultUnit: 'minutes', approxCaloriesPerUnit: 4.0 },
  { type: 'custom', label: 'Custom Exercise', defaultUnit: 'reps', approxCaloriesPerUnit: 0.5 },
];

export const WorkoutTab: React.FC = () => {
  const [selectedType, setSelectedType] = useState<ExerciseType>('pushups');
  const [customName, setCustomName] = useState('');
  const [reps, setReps] = useState<number | ''>(20);
  const [minutes, setMinutes] = useState<number | ''>('');
  const [todayWorkouts, setTodayWorkouts] = useState<WorkoutEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const selectedOption = EXERCISE_OPTIONS.find((e) => e.type === selectedType) || EXERCISE_OPTIONS[0];

  useEffect(() => {
    loadTodayWorkouts();
  }, []);

  const loadTodayWorkouts = async () => {
    try {
      const todayStr = new Date().toISOString().split('T')[0];
      const data = await fetchDailyWorkouts(todayStr);
      setTodayWorkouts(data || []);
    } catch (err) {
      console.error('Error loading workout entries:', err);
    }
  };

  // Estimate calories based on exercise type and reps/duration
  const calculateCalories = (): number => {
    if (selectedOption.defaultUnit === 'reps' && typeof reps === 'number') {
      return Number((reps * selectedOption.approxCaloriesPerUnit).toFixed(1));
    }
    if (selectedOption.defaultUnit === 'minutes' && typeof minutes === 'number') {
      return Number((minutes * selectedOption.approxCaloriesPerUnit).toFixed(1));
    }
    return 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      const todayStr = new Date().toISOString().split('T')[0];
      const estimatedCalories = calculateCalories();

      const newEntry = await logWorkout({
        entry_date: todayStr,
        exercise_type: selectedType,
        custom_name: selectedType === 'custom' ? customName : undefined,
        reps: selectedOption.defaultUnit === 'reps' && typeof reps === 'number' ? reps : undefined,
        minutes: selectedOption.defaultUnit === 'minutes' && typeof minutes === 'number' ? minutes : undefined,
        calories: estimatedCalories,
      });

      setTodayWorkouts((prev) => [newEntry, ...prev]);
      
      // Reset form defaults
      if (selectedType === 'custom') setCustomName('');
      setReps(20);
      setMinutes('');
    } catch (err) {
      console.error('Failed to save workout:', err);
      alert('Could not save workout entry.');
    } finally {
      setLoading(false);
    }
  };

  // Compute daily summary metrics
  const totalReps = todayWorkouts.reduce((sum, w) => sum + (w.reps || 0), 0);
  //const totalMinutes = todayWorkouts.reduce((sum, w) => sum + Number(w.minutes || 0), 0);
  const totalCalories = todayWorkouts.reduce((sum, w) => sum + Number(w.calories || 0), 0);

  return (
    <div style={styles.container}>
      <h2 style={styles.heading}>Workout & Fitness Tracker</h2>

      {/* Daily Summary Stat Cards */}
      <div style={styles.statsGrid}>
        <div style={styles.statCard}>
          <div style={styles.statIconWrapper}>
            <Trophy size={20} color="#2563eb" />
          </div>
          <div>
            <span style={styles.statLabel}>Total Reps</span>
            <div style={styles.statValue}>{totalReps}</div>
          </div>
        </div>

        <div style={styles.statCard}>
          <div style={{ ...styles.statIconWrapper, backgroundColor: '#fef3c7' }}>
            <Flame size={20} color="#d97706" />
          </div>
          <div>
            <span style={styles.statLabel}>Est. Burn</span>
            <div style={styles.statValue}>{totalCalories.toFixed(0)} kcal</div>
          </div>
        </div>
      </div>

      {/* Log Workout Form */}
      <div style={styles.card}>
        <h3 style={styles.cardTitle}>Log an Exercise</h3>

        <form onSubmit={handleSubmit} style={styles.form}>
          <div style={styles.inputGroup}>
            <label style={styles.label}>Exercise Type</label>
            <select
              value={selectedType}
              onChange={(e) => {
                const type = e.target.value as ExerciseType;
                setSelectedType(type);
                const opt = EXERCISE_OPTIONS.find((o) => o.type === type);
                if (opt?.defaultUnit === 'minutes') {
                  setMinutes(5);
                  setReps('');
                } else {
                  setReps(20);
                  setMinutes('');
                }
              }}
              style={styles.select}
            >
              {EXERCISE_OPTIONS.map((opt) => (
                <option key={opt.type} value={opt.type}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {selectedType === 'custom' && (
            <div style={styles.inputGroup}>
              <label style={styles.label}>Custom Exercise Name</label>
              <input
                type="text"
                placeholder="e.g., Pull-ups, Dumbbell Curls"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                style={styles.input}
                required
              />
            </div>
          )}

          {selectedOption.defaultUnit === 'reps' ? (
            <div style={styles.inputGroup}>
              <label style={styles.label}>Reps Completed</label>
              <input
                type="number"
                min="1"
                placeholder="Number of reps"
                value={reps}
                onChange={(e) => setReps(e.target.value ? parseInt(e.target.value) : '')}
                style={styles.input}
                required
              />
            </div>
          ) : (
            <div style={styles.inputGroup}>
              <label style={styles.label}>Duration (Minutes)</label>
              <input
                type="number"
                step="0.5"
                min="0.5"
                placeholder="Minutes held"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value ? parseFloat(e.target.value) : '')}
                style={styles.input}
                required
              />
            </div>
          )}

          <div style={styles.previewBox}>
            <span>Estimated Calorie Burn:</span>
            <strong>~{calculateCalories()} kcal</strong>
          </div>

          <button type="submit" disabled={loading} style={styles.submitBtn}>
            <Plus size={18} />
            <span>{loading ? 'Saving...' : 'Log Exercise'}</span>
          </button>
        </form>
      </div>

      {/* Today's Workout Entries */}
      <div style={styles.card}>
        <h3 style={styles.cardTitle}>Today's Completed Exercises</h3>

        {todayWorkouts.length === 0 ? (
          <p style={styles.emptyText}>No workout entries recorded for today yet.</p>
        ) : (
          <div style={styles.workoutList}>
            {todayWorkouts.map((entry) => {
              const matchedOption = EXERCISE_OPTIONS.find((o) => o.type === entry.exercise_type);
              const name = entry.exercise_type === 'custom' ? entry.custom_name : matchedOption?.label;

              return (
                <div key={entry.id} style={styles.workoutItem}>
                  <div style={styles.workoutItemLeft}>
                    <CheckCircle2 size={20} color="#16a34a" />
                    <div>
                      <strong style={styles.workoutName}>{name || 'Exercise'}</strong>
                      <div style={styles.workoutMeta}>
                        {entry.reps ? `${entry.reps} reps` : `${entry.minutes} mins`}
                      </div>
                    </div>
                  </div>
                  <div style={styles.workoutItemRight}>
                    <Flame size={16} color="#d97706" />
                    <span>+{entry.calories} kcal</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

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
  statsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
    gap: '1rem',
  },
  statCard: {
    display: 'flex',
    alignItems: 'center',
    gap: '1rem',
    backgroundColor: '#ffffff',
    padding: '1rem 1.25rem',
    borderRadius: '12px',
    border: '1px solid #e5e7eb',
    boxShadow: '0 2px 4px rgba(0,0,0,0.04)',
  },
  statIconWrapper: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '40px',
    height: '40px',
    borderRadius: '10px',
    backgroundColor: '#eff6ff',
  },
  statLabel: {
    fontSize: '0.85rem',
    color: '#6b7280',
    fontWeight: '500',
  },
  statValue: {
    fontSize: '1.25rem',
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
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
  },
  inputGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.35rem',
  },
  label: {
    fontSize: '0.875rem',
    fontWeight: '500',
    color: '#4b5563',
  },
  select: {
    padding: '0.65rem',
    borderRadius: '8px',
    border: '1px solid #d1d5db',
    fontSize: '1rem',
  },
  input: {
    padding: '0.65rem',
    borderRadius: '8px',
    border: '1px solid #d1d5db',
    fontSize: '1rem',
  },
  previewBox: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#f9fafb',
    padding: '0.75rem 1rem',
    borderRadius: '8px',
    fontSize: '0.9rem',
    color: '#4b5563',
    border: '1px dashed #d1d5db',
  },
  submitBtn: {
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    gap: '0.5rem',
    backgroundColor: '#2563eb',
    color: '#ffffff',
    border: 'none',
    borderRadius: '8px',
    padding: '0.75rem',
    fontSize: '1rem',
    fontWeight: '600',
    cursor: 'pointer',
    marginTop: '0.5rem',
  },
  emptyText: {
    fontSize: '0.875rem',
    color: '#6b7280',
  },
  workoutList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
  },
  workoutItem: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '0.85rem 1rem',
    backgroundColor: '#f9fafb',
    borderRadius: '8px',
    border: '1px solid #f3f4f6',
  },
  workoutItemLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
  },
  workoutName: {
    fontSize: '0.95rem',
    color: '#1f2937',
  },
  workoutMeta: {
    fontSize: '0.8rem',
    color: '#6b7280',
  },
  workoutItemRight: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.35rem',
    fontSize: '0.875rem',
    fontWeight: '600',
    color: '#d97706',
  },
};