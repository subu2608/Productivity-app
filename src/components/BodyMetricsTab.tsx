import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { logBodyMetrics } from '../services/appservice';
import type { BodyMetric } from '../types/database';
import { Scale, Ruler, TrendingDown, Plus, Calendar, CheckCircle2 } from 'lucide-react';

export const BodyMetricsTab: React.FC = () => {
  const [weightKg, setWeightKg] = useState<number | ''>('');
  const [heightCm, setHeightCm] = useState<number | ''>('');
  const [waistCm, setWaistCm] = useState<number | ''>('');
  const [armCm, setArmCm] = useState<number | ''>('');
  const [shoulderCm, setShoulderCm] = useState<number | ''>('');
  
  const [metricsHistory, setMetricsHistory] = useState<BodyMetric[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    loadMetricsHistory();
  }, []);

  const loadMetricsHistory = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { data, error } = await supabase
        .from('body_metrics')
        .select('*')
        .eq('user_id', user.id)
        .order('recorded_date', { ascending: false });

      if (!error && data) {
        setMetricsHistory(data as BodyMetric[]);
        
        // Auto-fill height from latest entry if present
        if (data.length > 0 && data[0].height_cm) {
          setHeightCm(data[0].height_cm);
        }
      }
    } catch (err) {
      console.error('Error loading body metrics history:', err);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!weightKg && !waistCm && !armCm && !shoulderCm) {
      alert('Please enter at least one metric (e.g. weight or waist measurement).');
      return;
    }

    setLoading(true);

    try {
      const todayStr = new Date().toISOString().split('T')[0];
      const newEntry = await logBodyMetrics({
        recorded_date: todayStr,
        weight_kg: weightKg !== '' ? Number(weightKg) : undefined,
        height_cm: heightCm !== '' ? Number(heightCm) : undefined,
        waist_cm: waistCm !== '' ? Number(waistCm) : undefined,
        arm_cm: armCm !== '' ? Number(armCm) : undefined,
        shoulder_cm: shoulderCm !== '' ? Number(shoulderCm) : undefined,
      });

      setMetricsHistory((prev) => [newEntry, ...prev]);

      // Reset numeric fields except height
      setWeightKg('');
      setWaistCm('');
      setArmCm('');
      setShoulderCm('');
    } catch (err) {
      console.error('Failed to log body metrics:', err);
      alert('Could not save metrics entry to database.');
    } finally {
      setLoading(false);
    }
  };

  // Calculate weight change compared to first recorded baseline
  const latestMetric = metricsHistory[0];
  const oldestMetric = metricsHistory[metricsHistory.length - 1];

  const weightDifference = 
    latestMetric?.weight_kg && oldestMetric?.weight_kg && metricsHistory.length > 1
      ? Number((latestMetric.weight_kg - oldestMetric.weight_kg).toFixed(1))
      : null;

  return (
    <div style={styles.container}>
      <h2 style={styles.heading}>Body Metrics & Progress Tracker</h2>

      {/* Progress Card */}
      {latestMetric && (
        <div style={styles.summaryGrid}>
          <div style={styles.summaryCard}>
            <div style={styles.iconBox}>
              <Scale size={20} color="#2563eb" />
            </div>
            <div>
              <span style={styles.summaryLabel}>Current Weight</span>
              <div style={styles.summaryValue}>
                {latestMetric.weight_kg ? `${latestMetric.weight_kg} kg` : '--'}
              </div>
            </div>
          </div>

          <div style={styles.summaryCard}>
            <div style={{ ...styles.iconBox, backgroundColor: '#f0fdf4' }}>
              <TrendingDown size={20} color="#16a34a" />
            </div>
            <div>
              <span style={styles.summaryLabel}>Total Weight Change</span>
              <div style={styles.summaryValue}>
                {weightDifference !== null ? (
                  <span style={{ color: weightDifference <= 0 ? '#16a34a' : '#dc2626' }}>
                    {weightDifference > 0 ? `+${weightDifference}` : weightDifference} kg
                  </span>
                ) : (
                  'Baseline Set'
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Entry Form */}
      <div style={styles.card}>
        <h3 style={styles.cardTitle}>Log Weekly Measurements</h3>

        <form onSubmit={handleSubmit} style={styles.form}>
          <div style={styles.rowGroup}>
            <div style={styles.inputGroup}>
              <label style={styles.label}>Weight (kg)</label>
              <input
                type="number"
                step="0.1"
                placeholder="e.g. 98.4"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value ? parseFloat(e.target.value) : '')}
                style={styles.input}
              />
            </div>

            <div style={styles.inputGroup}>
              <label style={styles.label}>Height (cm)</label>
              <input
                type="number"
                step="0.5"
                placeholder="e.g. 178"
                value={heightCm}
                onChange={(e) => setHeightCm(e.target.value ? parseFloat(e.target.value) : '')}
                style={styles.input}
              />
            </div>
          </div>

          <hr style={styles.divider} />
          <p style={styles.subtext}>Optional Circumference Measurements (cm)</p>

          <div style={styles.rowGroup3}>
            <div style={styles.inputGroup}>
              <label style={styles.label}>Waist (cm)</label>
              <input
                type="number"
                step="0.5"
                placeholder="Waist"
                value={waistCm}
                onChange={(e) => setWaistCm(e.target.value ? parseFloat(e.target.value) : '')}
                style={styles.input}
              />
            </div>

            <div style={styles.inputGroup}>
              <label style={styles.label}>Arm (cm)</label>
              <input
                type="number"
                step="0.5"
                placeholder="Arm"
                value={armCm}
                onChange={(e) => setArmCm(e.target.value ? parseFloat(e.target.value) : '')}
                style={styles.input}
              />
            </div>

            <div style={styles.inputGroup}>
              <label style={styles.label}>Shoulder (cm)</label>
              <input
                type="number"
                step="0.5"
                placeholder="Shoulders"
                value={shoulderCm}
                onChange={(e) => setShoulderCm(e.target.value ? parseFloat(e.target.value) : '')}
                style={styles.input}
              />
            </div>
          </div>

          <button type="submit" disabled={loading} style={styles.submitBtn}>
            <Plus size={18} />
            <span>{loading ? 'Saving...' : 'Save Weekly Entry'}</span>
          </button>
        </form>
      </div>

      {/* Historical Logs List */}
      <div style={styles.card}>
        <h3 style={styles.cardTitle}>Measurement History</h3>

        {metricsHistory.length === 0 ? (
          <p style={styles.emptyText}>No metrics recorded yet. Log your starting weight above!</p>
        ) : (
          <div style={styles.historyList}>
            {metricsHistory.map((item) => (
              <div key={item.id} style={styles.historyItem}>
                <div style={styles.historyDate}>
                  <Calendar size={16} color="#6b7280" />
                  <span>{item.recorded_date}</span>
                </div>

                <div style={styles.historyMetrics}>
                  {item.weight_kg && (
                    <span style={styles.metricBadge}>
                      <strong>{item.weight_kg}</strong> kg
                    </span>
                  )}
                  {item.waist_cm && <span>Waist: {item.waist_cm} cm</span>}
                  {item.arm_cm && <span>Arm: {item.arm_cm} cm</span>}
                  {item.shoulder_cm && <span>Shoulders: {item.shoulder_cm} cm</span>}
                </div>
              </div>
            ))}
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
  summaryGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
    gap: '1rem',
  },
  summaryCard: {
    display: 'flex',
    alignItems: 'center',
    gap: '1rem',
    backgroundColor: '#ffffff',
    padding: '1.25rem',
    borderRadius: '12px',
    border: '1px solid #e5e7eb',
    boxShadow: '0 2px 4px rgba(0,0,0,0.04)',
  },
  iconBox: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '42px',
    height: '42px',
    borderRadius: '10px',
    backgroundColor: '#eff6ff',
  },
  summaryLabel: {
    fontSize: '0.85rem',
    color: '#6b7280',
    fontWeight: '500',
  },
  summaryValue: {
    fontSize: '1.3rem',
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
  rowGroup: {
    display: 'flex',
    gap: '1rem',
  },
  rowGroup3: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(100px, 1fr))',
    gap: '0.75rem',
  },
  inputGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.35rem',
    flex: 1,
  },
  label: {
    fontSize: '0.875rem',
    fontWeight: '500',
    color: '#4b5563',
  },
  input: {
    padding: '0.65rem',
    borderRadius: '8px',
    border: '1px solid #d1d5db',
    fontSize: '1rem',
    width: '100%',
  },
  divider: {
    margin: '0.5rem 0 0 0',
    border: 'none',
    borderTop: '1px solid #f3f4f6',
  },
  subtext: {
    fontSize: '0.85rem',
    fontWeight: '600',
    color: '#6b7280',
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
  historyList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
  },
  historyItem: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '0.85rem 1rem',
    backgroundColor: '#f9fafb',
    borderRadius: '8px',
    border: '1px solid #f3f4f6',
  },
  historyDate: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    fontSize: '0.9rem',
    color: '#374151',
    fontWeight: '500',
  },
  historyMetrics: {
    display: 'flex',
    gap: '1rem',
    alignItems: 'center',
    fontSize: '0.85rem',
    color: '#6b7280',
  },
  metricBadge: {
    backgroundColor: '#eff6ff',
    color: '#1d4ed8',
    padding: '0.25rem 0.6rem',
    borderRadius: '6px',
    fontSize: '0.9rem',
  },
};