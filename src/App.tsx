import React, { useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import { Auth } from './components/Auth';
import { ProductivityTab } from './components/ProductivityTab';
import { WorkoutTab } from './components/WorkoutTab';
import { DietTab } from './components/DietTab';
import { BodyMetricsTab } from './components/BodyMetricsTab';
import { type User } from '@supabase/supabase-js';
import { Timer, Dumbbell, Utensils, Scale, LogOut } from 'lucide-react';

type TabType = 'productivity' | 'workout' | 'diet' | 'metrics';

export const App: React.FC = () => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TabType>('productivity');

  useEffect(() => {
    // 1. Get initial session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      setLoading(false);
    });

    // 2. Listen to auth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  if (loading) {
    return (
      <div style={styles.loadingContainer}>
        <p>Loading application...</p>
      </div>
    );
  }

  // Render Login / Sign Up screen if user is unauthenticated
  if (!user) {
    return <Auth />;
  }

  // Active Tab Switcher
  const renderTabContent = () => {
    switch (activeTab) {
      case 'productivity':
        return <ProductivityTab />;
      case 'workout':
        return <WorkoutTab />;
      case 'diet':
        return <DietTab />;
      case 'metrics':
        return <BodyMetricsTab />;
      default:
        return <ProductivityTab />;
    }
  };

  return (
    <div style={styles.appShell}>
      {/* Header */}
      <header style={styles.header}>
        <div style={styles.headerTitle}>
          <h1>Tracker App</h1>
          <span style={styles.userEmail}>{user.email}</span>
        </div>
        <button 
          onClick={() => supabase.auth.signOut()} 
          style={styles.logoutBtn}
          title="Sign Out"
        >
          <LogOut size={18} />
          <span style={styles.logoutText}>Sign Out</span>
        </button>
      </header>

      {/* Dynamic Tab Body */}
      <main style={styles.mainContent}>
        {renderTabContent()}
      </main>

      {/* Navigation Bar */}
      <nav style={styles.navBar}>
        <button
          onClick={() => setActiveTab('productivity')}
          style={{
            ...styles.navItem,
            color: activeTab === 'productivity' ? '#2563eb' : '#6b7280',
          }}
        >
          <Timer size={22} />
          <span>Focus</span>
        </button>

        <button
          onClick={() => setActiveTab('workout')}
          style={{
            ...styles.navItem,
            color: activeTab === 'workout' ? '#2563eb' : '#6b7280',
          }}
        >
          <Dumbbell size={22} />
          <span>Workout</span>
        </button>

        <button
          onClick={() => setActiveTab('diet')}
          style={{
            ...styles.navItem,
            color: activeTab === 'diet' ? '#2563eb' : '#6b7280',
          }}
        >
          <Utensils size={22} />
          <span>Diet</span>
        </button>

        <button
          onClick={() => setActiveTab('metrics')}
          style={{
            ...styles.navItem,
            color: activeTab === 'metrics' ? '#2563eb' : '#6b7280',
          }}
        >
          <Scale size={22} />
          <span>Metrics</span>
        </button>
      </nav>
    </div>
  );
};

const styles: Record<string, React.CSSProperties> = {
  loadingContainer: {
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: '100vh',
    fontSize: '1.1rem',
    color: '#6b7280',
  },
  appShell: {
    display: 'flex',
    flexDirection: 'column',
    minHeight: '100vh',
    backgroundColor: '#f9fafb',
    maxWidth: '600px',
    margin: '0 auto',
    boxShadow: '0 0 20px rgba(0,0,0,0.05)',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '1rem 1.25rem',
    backgroundColor: '#ffffff',
    borderBottom: '1px solid #e5e7eb',
    position: 'sticky',
    top: 0,
    zIndex: 10,
  },
  headerTitle: {
    display: 'flex',
    flexDirection: 'column',
  },
  userEmail: {
    fontSize: '0.75rem',
    color: '#6b7280',
  },
  logoutBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.4rem',
    backgroundColor: 'transparent',
    border: '1px solid #d1d5db',
    borderRadius: '8px',
    padding: '0.4rem 0.75rem',
    color: '#374151',
    cursor: 'pointer',
    fontSize: '0.85rem',
  },
  logoutText: {
    fontWeight: '500',
  },
  mainContent: {
    flex: 1,
    padding: '1.25rem',
    paddingBottom: '5rem', // Space so bottom bar doesn't obscure content
  },
  navBar: {
    position: 'fixed',
    bottom: 0,
    left: '50%',
    transform: 'translateX(-50%)',
    width: '100%',
    maxWidth: '600px',
    backgroundColor: '#ffffff',
    borderTop: '1px solid #e5e7eb',
    display: 'flex',
    justifyContent: 'space-around',
    padding: '0.6rem 0',
    zIndex: 100,
  },
  navItem: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '0.2rem',
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    fontSize: '0.75rem',
    fontWeight: '600',
  },
};

export default App;