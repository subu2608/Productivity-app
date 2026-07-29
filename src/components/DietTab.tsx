import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { logDietEntry } from '../services/appservice';
import type { DietEntry } from '../types/database';
import { Utensils, Sparkles, Plus, Flame, CheckCircle2, PieChart } from 'lucide-react';

type UnitType = 'g' | 'scoop' | 'count';

export const DietTab: React.FC = () => {
  const [foodName, setFoodName] = useState('');
  const [quantity, setQuantity] = useState<number | ''>(100);
  const [unit, setUnit] = useState<UnitType>('g');
  const [todayEntries, setTodayEntries] = useState<DietEntry[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    loadTodayDiet();
  }, []);

  const loadTodayDiet = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const todayStr = new Date().toISOString().split('T')[0];
      const { data, error } = await supabase
        .from('diet_entries')
        .select('*')
        .eq('user_id', user.id)
        .eq('entry_date', todayStr)
        .order('created_at', { ascending: false });

      if (!error && data) {
        setTodayEntries(data as DietEntry[]);
      }
    } catch (err) {
      console.error('Error loading diet entries:', err);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!foodName.trim() || !quantity || quantity <= 0) return;

    setLoading(true);

    try {
      const todayStr = new Date().toISOString().split('T')[0];
      const newEntry = await logDietEntry(foodName.trim(), Number(quantity), unit, todayStr);

      setTodayEntries((prev) => [newEntry, ...prev]);

      // Reset Form
      setFoodName('');
      setQuantity(100);
      setUnit('g');
    } catch (err) {
      console.error('Failed to log food:', err);
      alert('Could not process food item. Please check your Gemini API key and connection.');
    } finally {
      setLoading(false);
    }
  };

  // Calculate daily totals across all logged meals
  const totalCalories = todayEntries.reduce((sum, e) => sum + (e.calories || 0), 0);
  const totalProtein = todayEntries.reduce((sum, e) => sum + (e.protein_g || 0), 0);
  const totalCarbs = todayEntries.reduce((sum, e) => sum + (e.carbs_g || 0), 0);
  const totalFat = todayEntries.reduce((sum, e) => sum + (e.fat_g || 0), 0);
  const totalFiber = todayEntries.reduce((sum, e) => sum + (e.fiber_g || 0), 0);

  return (
    <div style={styles.container}>
      <h2 style={styles.heading}>Diet & AI Macro Tracker</h2>

      {/* Daily Macro Summary Bar */}
      <div style={styles.macroCard}>
        <div style={styles.macroHeader}>
          <div style={styles.macroTitle}>
            <PieChart size={20} color="#2563eb" />
            <span>Today's Total Nutrition</span>
          </div>
          <div style={styles.calorieBadge}>
            <Flame size={18} color="#d97706" />
            <strong>{totalCalories} kcal</strong>
          </div>
        </div>

        <div style={styles.macroGrid}>
          <div style={styles.macroItem}>
            <span style={styles.macroLabel}>Protein</span>
            <span style={{ ...styles.macroValue, color: '#2563eb' }}>{totalProtein.toFixed(1)}g</span>
          </div>
          <div style={styles.macroItem}>
            <span style={styles.macroLabel}>Carbs</span>
            <span style={{ ...styles.macroValue, color: '#16a34a' }}>{totalCarbs.toFixed(1)}g</span>
          </div>
          <div style={styles.macroItem}>
            <span style={styles.macroLabel}>Fat</span>
            <span style={{ ...styles.macroValue, color: '#dc2626' }}>{totalFat.toFixed(1)}g</span>
          </div>
          <div style={styles.macroItem}>
            <span style={styles.macroLabel}>Fiber</span>
            <span style={{ ...styles.macroValue, color: '#9333ea' }}>{totalFiber.toFixed(1)}g</span>
          </div>
        </div>
      </div>

      {/* Food Entry Form */}
      <div style={styles.card}>
        <div style={styles.cardHeader}>
          <h3 style={styles.cardTitle}>Log Meal or Food</h3>
          <span style={styles.aiBadge}>
            <Sparkles size={14} color="#7c3aed" />
            Gemini Auto-Lookup
          </span>
        </div>

        <form onSubmit={handleSubmit} style={styles.form}>
          <div style={styles.inputGroup}>
            <label style={styles.label}>Food Name</label>
            <input
              type="text"
              placeholder="e.g., Chicken Breast, Oats, Egg"
              value={foodName}
              onChange={(e) => setFoodName(e.target.value)}
              style={styles.input}
              required
            />
          </div>

          <div style={styles.rowGroup}>
            <div style={{ ...styles.inputGroup, flex: 1 }}>
              <label style={styles.label}>Quantity</label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                placeholder="100"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value ? parseFloat(e.target.value) : '')}
                style={styles.input}
                required
              />
            </div>

            <div style={{ ...styles.inputGroup, flex: 1 }}>
              <label style={styles.label}>Unit</label>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value as UnitType)}
                style={styles.select}
              >
                <option value="g">Grams (g)</option>
                <option value="scoop">Scoop</option>
                <option value="count">Count / Pieces</option>
              </select>
            </div>
          </div>

          <button type="submit" disabled={loading} style={styles.submitBtn}>
            {loading ? (
              <>
                <Sparkles size={18} />
                <span>Checking Catalog & AI...</span>
              </>
            ) : (
              <>
                <Plus size={18} />
                <span>Log Food Entry</span>
              </>
            )}
          </button>
        </form>
      </div>

      {/* Today's Logged Meals List */}
      <div style={styles.card}>
        <h3 style={styles.cardTitle}>Today's Meals</h3>

        {todayEntries.length === 0 ? (
          <p style={styles.emptyText}>No food entries logged for today yet.</p>
        ) : (
          <div style={styles.foodList}>
            {todayEntries.map((entry) => (
              <div key={entry.id} style={styles.foodItem}>
                <div style={styles.foodItemLeft}>
                  <Utensils size={18} color="#4b5563" />
                  <div>
                    <strong style={styles.foodName}>{entry.food_name}</strong>
                    <div style={styles.foodMeta}>
                      {entry.quantity} {entry.unit}
                    </div>
                  </div>
                </div>

                <div style={styles.foodItemRight}>
                  <div style={styles.foodCal}>{entry.calories} kcal</div>
                  <div style={styles.macroPills}>
                    <span>P: {entry.protein_g}g</span>
                    <span>C: {entry.carbs_g}g</span>
                    <span>F: {entry.fat_g}g</span>
                  </div>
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
  macroCard: {
    backgroundColor: '#ffffff',
    borderRadius: '12px',
    padding: '1.25rem',
    boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
    border: '1px solid #e5e7eb',
  },
  macroHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '1rem',
    paddingBottom: '0.75rem',
    borderBottom: '1px solid #f3f4f6',
  },
  macroTitle: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    fontWeight: '600',
    color: '#1f2937',
  },
  calorieBadge: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.35rem',
    backgroundColor: '#fef3c7',
    padding: '0.35rem 0.75rem',
    borderRadius: '9999px',
    color: '#92400e',
    fontSize: '0.9rem',
  },
  macroGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, 1fr)',
    gap: '0.75rem',
    textAlign: 'center',
  },
  macroItem: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.25rem',
  },
  macroLabel: {
    fontSize: '0.75rem',
    color: '#6b7280',
    fontWeight: '500',
    textTransform: 'uppercase',
  },
  macroValue: {
    fontSize: '1.1rem',
    fontWeight: 'bold',
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: '12px',
    padding: '1.5rem',
    boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
    border: '1px solid #e5e7eb',
  },
  cardHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '1rem',
  },
  cardTitle: {
    fontSize: '1.1rem',
    fontWeight: '600',
    color: '#374151',
  },
  aiBadge: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.35rem',
    backgroundColor: '#f3e8ff',
    color: '#6b21a8',
    padding: '0.25rem 0.6rem',
    borderRadius: '6px',
    fontSize: '0.75rem',
    fontWeight: '600',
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
  rowGroup: {
    display: 'flex',
    gap: '1rem',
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
  foodList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
  },
  foodItem: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '0.85rem 1rem',
    backgroundColor: '#f9fafb',
    borderRadius: '8px',
    border: '1px solid #f3f4f6',
  },
  foodItemLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
  },
  foodName: {
    fontSize: '0.95rem',
    color: '#1f2937',
    textTransform: 'capitalize',
  },
  foodMeta: {
    fontSize: '0.8rem',
    color: '#6b7280',
  },
  foodItemRight: {
    textAlign: 'right',
  },
  foodCal: {
    fontSize: '0.95rem',
    fontWeight: 'bold',
    color: '#111827',
  },
  macroPills: {
    display: 'flex',
    gap: '0.5rem',
    fontSize: '0.75rem',
    color: '#6b7280',
    marginTop: '0.2rem',
  },
};