import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { GoogleGenAI } from '@google/genai';

export interface Milestone {
  id: string;
  title: string;
  is_completed: boolean;
}

export interface GoalItem {
  id?: string;
  user_id?: string;
  title: string;
  category: 'Career & Tech' | 'Health & Endurance' | 'Wealth & Finance' | 'Travel & Adventure' | 'Life & Personal' | 'Skill';
  goal_type: 'short_term' | 'long_term';
  start_date: string;
  target_date: string;
  priority: 'High Priority' | 'Standard' | 'Low Priority';
  status: 'Not Started' | 'In Progress' | 'On Hold' | 'Achieved';
  milestones?: Milestone[];
  notes?: string;
  created_at?: string;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'ai';
  text: string;
  timestamp: string;
}

const CATEGORIES = [
  'Career & Tech',
  'Health & Endurance',
  'Wealth & Finance',
  'Travel & Adventure',
  'Life & Personal',
  'Skill'
] as const;

const PRIORITIES = ['High Priority', 'Standard', 'Low Priority'] as const;
const STATUSES = ['Not Started', 'In Progress', 'On Hold', 'Achieved'] as const;

const STRATEGIC_QUOTES = [
  { text: "A goal without a timeline and execution protocol is merely a wish.", author: "Antoine de Saint-Exupéry" },
  { text: "First say to yourself what you would be; and then do what you have to do.", author: "Epictetus" },
  { text: "Small daily milestones, relentlessly executed, compound into life-defining victories.", author: "Zeno Principle" },
  { text: "Focus on the process and the checkpoints; the outcome will take care of itself.", author: "Marcus Aurelius" }
];

const QUICK_PROMPTS = [
  '⚡ Break this into a 4-week roadmap',
  '🚧 Identify my top 3 potential roadblocks',
  '🎯 Give me 3 daily non-negotiable habits for this',
  '💡 How should I measure weekly progress?',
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

export function GoalsChallengeTab({ userId }: { userId: string }) {
  const [goals, setGoals] = useState<GoalItem[]>([]);
  const [filterType, setFilterType] = useState<'all' | 'short_term' | 'long_term'>('all');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [aiPersona, setAiPersona] = useState<string>('Stoic / No-Excuses');
  
  // Motivational Quote State
  const [activeQuoteIndex, setActiveQuoteIndex] = useState<number>(0);

  // Goal Modal Form State
  const [showGoalModal, setShowGoalModal] = useState<boolean>(false);
  const [editingGoal, setEditingGoal] = useState<GoalItem | null>(null);
  
  const [title, setTitle] = useState<string>('');
  const [category, setCategory] = useState<GoalItem['category']>('Career & Tech');
  const [goalType, setGoalType] = useState<GoalItem['goal_type']>('short_term');
  const [startDate, setStartDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [targetDate, setTargetDate] = useState<string>('');
  const [priority, setPriority] = useState<GoalItem['priority']>('High Priority');
  const [status, setStatus] = useState<GoalItem['status']>('In Progress');
  const [notes, setNotes] = useState<string>('');
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [newMilestoneInput, setNewMilestoneInput] = useState<string>('');
  const [isGeneratingMilestones, setIsGeneratingMilestones] = useState<boolean>(false);

  // AI Chat State
  const [activeChatGoal, setActiveChatGoal] = useState<GoalItem | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [inputMessage, setInputMessage] = useState<string>('');
  const [isAiResponding, setIsAiResponding] = useState<boolean>(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const getApiKey = () => {
    return (
      (import.meta as any).env?.VITE_GEMINI_API_KEY ||
      (import.meta as any).env?.GEMINI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      ''
    );
  };

  useEffect(() => {
    fetchGoals();
    fetchUserPersona();
    // Rotate quote daily
    const dayIndex = new Date().getDate() % STRATEGIC_QUOTES.length;
    setActiveQuoteIndex(dayIndex);
  }, [userId]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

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

  const fetchGoals = async () => {
    const { data, error } = await supabase
      .from('user_goals')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (!error && data) {
      const parsedGoals: GoalItem[] = data.map((g: any) => {
        let parsedMilestones: Milestone[] = [];
        if (Array.isArray(g.milestones)) {
          parsedMilestones = g.milestones;
        } else if (typeof g.milestones === 'string') {
          try {
            parsedMilestones = JSON.parse(g.milestones);
          } catch (e) {}
        }
        return {
          ...g,
          milestones: parsedMilestones,
        };
      });
      setGoals(parsedGoals);
    }
  };

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !startDate || !targetDate) return;

    const payload: Partial<GoalItem> = {
      user_id: userId,
      title: title.trim(),
      category,
      goal_type: goalType,
      start_date: startDate,
      target_date: targetDate,
      priority,
      status,
      milestones,
      notes: notes.trim(),
    };

    if (editingGoal?.id) {
      await supabase.from('user_goals').update(payload).eq('id', editingGoal.id);
    } else {
      await supabase.from('user_goals').insert(payload);
    }

    resetForm();
    fetchGoals();
  };

  const resetForm = () => {
    setTitle('');
    setCategory('Career & Tech');
    setGoalType('short_term');
    setStartDate(new Date().toISOString().split('T')[0]);
    setTargetDate('');
    setPriority('High Priority');
    setStatus('In Progress');
    setNotes('');
    setMilestones([]);
    setNewMilestoneInput('');
    setEditingGoal(null);
    setShowGoalModal(false);
  };

  const openEditModal = (goal: GoalItem) => {
    setEditingGoal(goal);
    setTitle(goal.title);
    setCategory(goal.category);
    setGoalType(goal.goal_type);
    setStartDate(goal.start_date);
    setTargetDate(goal.target_date);
    setPriority(goal.priority);
    setStatus(goal.status);
    setNotes(goal.notes || '');
    setMilestones(goal.milestones || []);
    setShowGoalModal(true);
  };

  const handleDeleteGoal = async (id: string) => {
    if (!window.confirm('Are you sure you want to delete this strategic goal?')) return;
    await supabase.from('user_goals').delete().eq('id', id);
    fetchGoals();
  };

  const handleStatusChange = async (goal: GoalItem, newStatus: GoalItem['status']) => {
    if (!goal.id) return;
    await supabase.from('user_goals').update({ status: newStatus }).eq('id', goal.id);
    fetchGoals();
  };

  // Checkpoint Toggle Directly on Card
  const toggleMilestoneCheckpoint = async (goal: GoalItem, milestoneId: string) => {
    if (!goal.id || !goal.milestones) return;

    const updated = goal.milestones.map((m) =>
      m.id === milestoneId ? { ...m, is_completed: !m.is_completed } : m
    );

    const allCompleted = updated.length > 0 && updated.every((m) => m.is_completed);
    const newStatus = allCompleted ? 'Achieved' : goal.status === 'Achieved' ? 'In Progress' : goal.status;

    await supabase
      .from('user_goals')
      .update({ milestones: updated, status: newStatus })
      .eq('id', goal.id);

    setGoals((prev) =>
      prev.map((g) => (g.id === goal.id ? { ...g, milestones: updated, status: newStatus } : g))
    );
  };

  // 1-Tap Promote Goal to Live Discipline Sprint
  const handlePromoteToSprint = async (goal: GoalItem) => {
    const startMs = Date.now();
    const targetMs = new Date(goal.target_date).getTime();
    const calculatedDays = Math.max(7, Math.min(90, Math.round((targetMs - startMs) / (1000 * 60 * 60 * 24)))) || 30;

    const confirmPromote = window.confirm(
      `Promote "${goal.title}" to an active ${calculatedDays}-Day Discipline Sprint on your Dashboard?`
    );
    if (!confirmPromote) return;

    await supabase.from('challenges').update({ is_active: false, status: 'archived' }).eq('user_id', userId).eq('is_active', true);

    const payload = {
      user_id: userId,
      challenge_type: 'custom',
      title: `${goal.title} Sprint`,
      start_date: new Date().toISOString(),
      target_date: new Date(Date.now() + calculatedDays * 24 * 60 * 60 * 1000).toISOString(),
      duration_days: calculatedDays,
      commitment_notes: `Launched directly from Strategic Goal: ${goal.title}`,
      is_active: true,
      status: 'active',
    };

    const { error } = await supabase.from('challenges').insert(payload);
    if (!error) {
      alert(`🚀 "${goal.title}" is now active as your primary sprint on the Dashboard!`);
    }
  };

  // AI Milestone Generator inside Modal
  const generateAiMilestones = async () => {
    if (!title.trim()) {
      alert('Please enter a Goal Title first.');
      return;
    }

    setIsGeneratingMilestones(true);
    try {
      const apiKey = getApiKey();
      if (!apiKey) throw new Error('API key missing');

      const ai = new GoogleGenAI({ apiKey });
      const prompt = `You are Zeno's Strategic Life Architect.
Break down this strategic goal into 3 to 4 sequential, highly actionable milestone checkpoints:

GOAL: "${title.trim()}"
CATEGORY: "${category}"
TIMELINE: From ${startDate} to ${targetDate || '1 Year Out'}

Return ONLY a JSON array of strings representing the milestone checkpoints in order:
["Checkpoint 1 description", "Checkpoint 2 description", "Checkpoint 3 description"]`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-flash',
          contents: prompt,
        })
      );

      let cleanText = response.text || '';
      cleanText = cleanText.replace(/```json/g, '').replace(/```/g, '').trim();
      const match = cleanText.match(/\[[\s\S]*\]/);

      if (match) {
        const parsedList: string[] = JSON.parse(match[0]);
        const formatted: Milestone[] = parsedList.map((item, idx) => ({
          id: `m-${Date.now()}-${idx}`,
          title: item,
          is_completed: false,
        }));
        setMilestones(formatted);
      }
    } catch (err) {
      console.error('Milestone generation error:', err);
      alert('Unable to generate milestones right now. You can add checkpoints manually.');
    } finally {
      setIsGeneratingMilestones(false);
    }
  };

  const addManualMilestone = () => {
    if (!newMilestoneInput.trim()) return;
    const newM: Milestone = {
      id: `m-${Date.now()}`,
      title: newMilestoneInput.trim(),
      is_completed: false,
    };
    setMilestones([...milestones, newM]);
    setNewMilestoneInput('');
  };

  const removeMilestone = (id: string) => {
    setMilestones(milestones.filter((m) => m.id !== id));
  };

  // AI Chat Logic
  const openTalkativeAiChat = async (goal: GoalItem) => {
    setActiveChatGoal(goal);
    
    const savedChat = localStorage.getItem(`zeno_goal_chat_${goal.id}`);
    if (savedChat) {
      try {
        setChatMessages(JSON.parse(savedChat));
        return;
      } catch (e) {}
    }

    const initialMsg: ChatMessage = {
      id: 'init-1',
      sender: 'ai',
      text: `Hello! I am your AI Strategy Partner for "${goal.title}". Your target timeline is ${goal.start_date} to ${goal.target_date}. How can we accelerate your execution today? Choose a quick action below or ask me any question directly!`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setChatMessages([initialMsg]);
  };

  const sendMessageToAi = async (textToSend: string) => {
    if (!textToSend.trim() || !activeChatGoal || isAiResponding) return;

    const userMsg: ChatMessage = {
      id: Date.now().toString(),
      sender: 'user',
      text: textToSend.trim(),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const updatedMessages = [...chatMessages, userMsg];
    setChatMessages(updatedMessages);
    setInputMessage('');
    setIsAiResponding(true);

    try {
      const apiKey = getApiKey();
      if (!apiKey) throw new Error('API key missing');

      const ai = new GoogleGenAI({ apiKey });

      const conversationHistory = updatedMessages
        .map((m) => `${m.sender === 'user' ? 'User' : 'Goal Coach'}: ${m.text}`)
        .join('\n');

      const systemPrompt = `You are Zeno's Executive AI Goal Coach with persona "${aiPersona}". You are guiding the user on executing their strategic goal.

GOAL PARAMETERS:
- Title: "${activeChatGoal.title}"
- Category: ${activeChatGoal.category}
- Duration Type: ${activeChatGoal.goal_type === 'short_term' ? 'Short Term (<1 Year)' : 'Long Term (1+ Years)'}
- Start Date: ${activeChatGoal.start_date}
- Target Date: ${activeChatGoal.target_date}
- Priority: ${activeChatGoal.priority}
- Current Status: ${activeChatGoal.status}
- Milestones Checklist: ${JSON.stringify(activeChatGoal.milestones || [])}
- Notes: ${activeChatGoal.notes || 'None provided'}

COACHING RULES:
1. Match the "${aiPersona}" persona style.
2. Be punchy, highly structured, and directly actionable.
3. For breakdowns, provide concrete milestone bullets with timelines. Avoid verbose fluff.
4. Target ~150 words per response for effortless mobile scanning.

CONVERSATION HISTORY:
${conversationHistory}

Goal Coach:`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-flash',
          contents: systemPrompt,
        })
      );

      const aiReplyText = response.text?.trim() || 'Let us focus on your next high-leverage action step for this goal.';

      const aiMsg: ChatMessage = {
        id: (Date.now() + 1).toString(),
        sender: 'ai',
        text: aiReplyText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      const finalMessages = [...updatedMessages, aiMsg];
      setChatMessages(finalMessages);

      if (activeChatGoal.id) {
        localStorage.setItem(`zeno_goal_chat_${activeChatGoal.id}`, JSON.stringify(finalMessages));
      }
    } catch (err) {
      console.error('Goal Chat Error:', err);
      const errorMsg: ChatMessage = {
        id: (Date.now() + 1).toString(),
        sender: 'ai',
        text: 'I ran into a temporary connection issue. Let us continue breaking down your next milestone!',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setChatMessages((prev) => [...prev, errorMsg]);
    } finally {
      setIsAiResponding(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessageToAi(inputMessage);
  };

  const filteredGoals = goals.filter((g) => {
    const matchesType = filterType === 'all' || g.goal_type === filterType;
    const matchesCategory = filterCategory === 'all' || g.category === filterCategory;
    return matchesType && matchesCategory;
  });

  const shortTermCount = goals.filter((g) => g.goal_type === 'short_term').length;
  const longTermCount = goals.filter((g) => g.goal_type === 'long_term').length;
  const currentQuote = STRATEGIC_QUOTES[activeQuoteIndex];

  return (
    <div className="space-y-4 sm:space-y-5">
      
      {/* 1. HEADER & STRATEGIC FOCUS QUOTE */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900">Strategic Goal Management</h2>
            <p className="text-xs text-slate-500">
              Define multi-horizon life vision, track checkpoint roadmaps, and sync with your AI strategist
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-xs font-bold">
              <span className="text-emerald-700">⚡ Short: {shortTermCount}</span>
              <span className="text-slate-300">|</span>
              <span className="text-sky-700">🎯 Long: {longTermCount}</span>
            </div>

            <button
              type="button"
              onClick={() => {
                resetForm();
                setShowGoalModal(true);
              }}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer transition-all shrink-0"
            >
              + Create Goal
            </button>
          </div>
        </div>

        {/* INSPIRATIONAL STRATEGIC FOCUS BANNER */}
        <div className="p-3 bg-linear-to-r from-emerald-50 via-slate-50 to-teal-50 border border-emerald-200/80 rounded-xl flex items-start gap-2.5">
          <span className="text-lg">💡</span>
          <div className="text-xs leading-relaxed min-w-0">
            <p className="font-semibold text-slate-800 italic">
              "{currentQuote.text}"
            </p>
            <span className="text-[10px] font-bold text-emerald-800 mt-0.5 block uppercase tracking-wider">
              — {currentQuote.author}
            </span>
          </div>
        </div>
      </div>

      {/* 2. FILTER CONTROLS TOOLBAR (RESPONSIVE NO-TRUNCATION CHIPS) */}
      <div className="bg-white p-3 sm:p-4 rounded-2xl border border-slate-200 shadow-xs space-y-2.5">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          <button
            type="button"
            onClick={() => setFilterType('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 ${
              filterType === 'all'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            All Goals ({goals.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterType('short_term')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 ${
              filterType === 'short_term'
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            ⚡ Short-Term ({shortTermCount})
          </button>
          <button
            type="button"
            onClick={() => setFilterType('long_term')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 ${
              filterType === 'long_term'
                ? 'bg-sky-600 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            🎯 Long-Term ({longTermCount})
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
          <span className="text-xs font-bold text-slate-600">Filter by Category:</span>
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-emerald-600 cursor-pointer"
          >
            <option value="all">All Categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>

      {/* 3. GOALS CARD GRID (CLEAN NON-OVERLAPPING MOBILE CARDS) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
        {filteredGoals.length > 0 ? (
          filteredGoals.map((goal) => {
            const isShort = goal.goal_type === 'short_term';
            const priorityBadge = 
              goal.priority === 'High Priority' ? 'bg-rose-100 text-rose-900 border-rose-200' :
              goal.priority === 'Standard' ? 'bg-amber-100 text-amber-900 border-amber-200' :
              'bg-slate-100 text-slate-700 border-slate-200';

            // Calculate Remaining Days
            const nowMs = Date.now();
            const targetMs = new Date(goal.target_date).getTime();
            const daysRemaining = Math.ceil((targetMs - nowMs) / (1000 * 60 * 60 * 24));

            // Calculate Checkpoint Progress
            const totalCheckpoints = goal.milestones?.length || 0;
            const completedCheckpoints = goal.milestones?.filter((m) => m.is_completed).length || 0;
            const checkpointProgressPct = totalCheckpoints > 0 ? Math.round((completedCheckpoints / totalCheckpoints) * 100) : 0;

            return (
              <div
                key={goal.id}
                className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between space-y-3.5 hover:border-slate-300 transition-all"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap mb-1">
                        <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                          isShort ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-sky-50 text-sky-800 border-sky-200'
                        }`}>
                          {isShort ? '⚡ Short Horizon' : '🎯 Long Horizon'}
                        </span>
                        <span className="text-[10px] font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md border border-slate-200">
                          {goal.category}
                        </span>
                      </div>
                      <h3 className="text-sm sm:text-base font-black text-slate-900 leading-snug wrap-break-word">
                        {goal.title}
                      </h3>
                    </div>

                    <span className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-lg border shrink-0 ${priorityBadge}`}>
                      {goal.priority}
                    </span>
                  </div>

                  {/* TIMELINE & WINDOW BADGE */}
                  <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-slate-600">Target: {goal.target_date}</span>
                      <span className={`text-[11px] font-bold ${daysRemaining < 0 ? 'text-rose-600' : 'text-slate-800'}`}>
                        {daysRemaining < 0 ? 'Target Passed' : `${daysRemaining} Days Remaining`}
                      </span>
                    </div>

                    {totalCheckpoints > 0 && (
                      <div className="space-y-1 pt-1 border-t border-slate-200/60">
                        <div className="flex justify-between items-center text-[10px] font-bold text-slate-500">
                          <span>Milestone Checkpoints</span>
                          <span>{completedCheckpoints}/{totalCheckpoints} Completed ({checkpointProgressPct}%)</span>
                        </div>
                        <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                          <div className="bg-emerald-600 h-full rounded-full transition-all" style={{ width: `${checkpointProgressPct}%` }} />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* INTERACTIVE CHECKPOINT CHECKLIST */}
                  {totalCheckpoints > 0 && (
                    <div className="space-y-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                        Roadmap Checkpoints
                      </span>
                      <div className="space-y-1 bg-slate-50/70 p-2.5 rounded-xl border border-slate-200/70">
                        {goal.milestones?.map((m) => (
                          <div
                            key={m.id}
                            onClick={() => toggleMilestoneCheckpoint(goal, m.id)}
                            className="flex items-start gap-2 text-xs font-medium text-slate-800 cursor-pointer p-1 rounded-lg hover:bg-white transition-all select-none"
                          >
                            <input
                              type="checkbox"
                              checked={m.is_completed}
                              onChange={() => {}}
                              className="mt-0.5 rounded text-emerald-600 focus:ring-0 cursor-pointer"
                            />
                            <span className={`wrap-break-word ${m.is_completed ? 'line-through text-slate-400 font-normal' : 'font-semibold'}`}>
                              {m.title}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {goal.notes && (
                    <div className="text-xs text-slate-600 bg-slate-50/60 p-2.5 rounded-xl border border-slate-200/60 font-medium wrap-break-word leading-relaxed">
                      📌 <strong>Notes:</strong> {goal.notes}
                    </div>
                  )}
                </div>

                {/* 2-ROW ALIGNED CARD ACTION BAR */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center gap-2">
                    <select
                      value={goal.status}
                      onChange={(e) => handleStatusChange(goal, e.target.value as any)}
                      className="flex-1 px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-emerald-600 cursor-pointer truncate"
                    >
                      {STATUSES.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => handlePromoteToSprint(goal)}
                      title="Launch as live countdown sprint on Dashboard"
                      className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300 rounded-xl text-xs font-bold cursor-pointer transition-all flex items-center gap-1 shrink-0"
                    >
                      <span>🚀</span>
                      <span>Sprint</span>
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => openTalkativeAiChat(goal)}
                      className="flex-1 py-1.5 px-3 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 font-bold text-xs rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1"
                    >
                      <span>💬</span>
                      <span>AI Coach</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditModal(goal)}
                      className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                    >
                      Edit
                    </button>

                    <button
                      type="button"
                      onClick={() => goal.id && handleDeleteGoal(goal.id)}
                      className="px-3 py-1.5 text-xs font-bold text-rose-500 hover:bg-rose-50 rounded-xl cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        ) : (
          <div className="col-span-full py-12 bg-white rounded-2xl border border-slate-200 text-center space-y-2">
            <span className="text-3xl">🎯</span>
            <p className="text-sm font-bold text-slate-700">No goals found for the selected filter.</p>
            <p className="text-xs text-slate-400">Tap "+ Create Goal" above to start your vision roadmap.</p>
          </div>
        )}
      </div>

      {/* 4. CREATE / EDIT GOAL MODAL (WITH AI MILESTONE BUILDER) */}
      {showGoalModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h3 className="text-base sm:text-lg font-black text-slate-900">
                {editingGoal ? 'Edit Strategic Goal' : 'Create Strategic Goal'}
              </h3>
              <button
                type="button"
                onClick={resetForm}
                className="text-slate-400 hover:text-slate-700 font-bold p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveGoal} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Goal Title / Vision *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Master Agentic AI & Secure Senior Tech Role"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Horizon Type *
                  </label>
                  <select
                    value={goalType}
                    onChange={(e) => setGoalType(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                  >
                    <option value="short_term">⚡ Short-Term (&lt; 1 Year)</option>
                    <option value="long_term">🎯 Long-Term (1+ Years)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Life Pillar Category *
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Start Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Target Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Priority Level *
                  </label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Execution Status *
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* CHECKPOINTS / MILESTONE BUILDER */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Roadmap Checkpoints
                  </label>
                  <button
                    type="button"
                    onClick={generateAiMilestones}
                    disabled={isGeneratingMilestones}
                    className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 text-[11px] font-bold rounded-lg cursor-pointer transition-all flex items-center gap-1"
                  >
                    <span>⚡</span>
                    <span>{isGeneratingMilestones ? 'Generating...' : 'AI Auto-Milestones'}</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newMilestoneInput}
                    onChange={(e) => setNewMilestoneInput(e.target.value)}
                    placeholder="Add a milestone checkpoint..."
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 outline-none focus:border-emerald-600 bg-white"
                  />
                  <button
                    type="button"
                    onClick={addManualMilestone}
                    className="px-3 py-2 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-xl cursor-pointer"
                  >
                    + Add
                  </button>
                </div>

                {milestones.length > 0 && (
                  <div className="space-y-1.5 max-h-36 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200">
                    {milestones.map((m) => (
                      <div key={m.id} className="flex items-center justify-between gap-2 p-1.5 bg-white rounded-lg border border-slate-200 text-xs">
                        <span className="font-semibold text-slate-800 wrap-break-word">{m.title}</span>
                        <button
                          type="button"
                          onClick={() => removeMilestone(m.id)}
                          className="text-rose-500 hover:text-rose-700 font-bold px-1 cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Notes & Vision Purpose
                </label>
                <textarea
                  rows={2}
                  placeholder="Key dependencies, motivation, or strategic notes..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 outline-none focus:border-emerald-600 bg-white resize-y"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer"
                >
                  {editingGoal ? 'Update Goal' : 'Save Goal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 5. MOBILE-RESPONSIVE TALKATIVE AI GOAL COACH CHAT MODAL */}
      {activeChatGoal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="w-full max-w-2xl bg-white rounded-3xl border border-slate-200 shadow-2xl flex flex-col h-[90vh] sm:h-[82vh] overflow-hidden">
            
            {/* CHAT HEADER */}
            <div className="p-3.5 sm:p-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-xl sm:text-2xl shrink-0">🤖</span>
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-black text-emerald-400 truncate">
                    {activeChatGoal.title}
                  </h3>
                  <p className="text-[10px] sm:text-[11px] text-slate-400 truncate">
                    Timeline: {activeChatGoal.start_date} → {activeChatGoal.target_date} • {activeChatGoal.priority}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setActiveChatGoal(null)}
                className="text-slate-400 hover:text-white font-bold text-sm px-2.5 py-1 rounded-lg hover:bg-slate-800 cursor-pointer shrink-0 ml-2"
              >
                ✕
              </button>
            </div>

            {/* CHAT MESSAGES DISPLAY */}
            <div className="flex-1 p-3.5 sm:p-4 overflow-y-auto space-y-3 bg-slate-50">
              {chatMessages.map((msg) => {
                const isUser = msg.sender === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[88%] sm:max-w-[80%] p-3.5 rounded-2xl text-xs space-y-1 ${
                        isUser
                          ? 'bg-emerald-600 text-white rounded-br-none shadow-xs'
                          : 'bg-white border border-slate-200 text-slate-900 rounded-bl-none shadow-xs'
                      }`}
                    >
                      <span className="text-[10px] font-black uppercase tracking-wider block opacity-70">
                        {isUser ? 'You' : `Goal Coach (${aiPersona})`} • {msg.timestamp}
                      </span>
                      <p className="whitespace-pre-wrap leading-relaxed font-medium">{msg.text}</p>
                    </div>
                  </div>
                );
              })}

              {isAiResponding && (
                <div className="flex justify-start">
                  <div className="p-3 bg-white border border-slate-200 rounded-2xl text-xs text-slate-500 font-bold flex items-center gap-2 shadow-xs">
                    <span className="animate-spin">⚡</span> Gemini is analyzing strategic milestones...
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* 1-TAP QUICK PROMPT CHIPS */}
            <div className="px-3 py-2 bg-slate-100 border-t border-slate-200 flex items-center gap-1.5 overflow-x-auto shrink-0 no-scrollbar">
              {QUICK_PROMPTS.map((promptText, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => sendMessageToAi(promptText)}
                  disabled={isAiResponding}
                  className="px-2.5 py-1 bg-white hover:bg-emerald-50 text-slate-800 hover:text-emerald-900 border border-slate-300 hover:border-emerald-300 rounded-lg text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-all shadow-2xs shrink-0"
                >
                  {promptText}
                </button>
              ))}
            </div>

            {/* STICKY CHAT INPUT */}
            <form onSubmit={handleFormSubmit} className="p-3 bg-white border-t border-slate-200 flex items-center gap-2 shrink-0">
              <input
                type="text"
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                placeholder="Ask advice or tap a quick chip above..."
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600 bg-slate-50"
              />
              <button
                type="submit"
                disabled={isAiResponding || !inputMessage.trim()}
                className="px-4 py-2.5 bg-slate-900 hover:bg-black disabled:opacity-50 text-white font-bold text-xs rounded-xl cursor-pointer transition-all shadow-xs shrink-0"
              >
                Send 🚀
              </button>
            </form>

          </div>
        </div>
      )}

    </div>
  );
}

export default GoalsChallengeTab;