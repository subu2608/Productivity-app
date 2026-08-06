import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { GoogleGenAI } from '@google/genai';

export interface GoalItem {
  id?: string;
  user_id?: string;
  title: string;
  category: 'Career' | 'Health' | 'Finance' | 'Personal' | 'Tech & AI' | 'Skill';
  goal_type: 'short_term' | 'long_term'; // Short term (<1 year), Long term (1+ years)
  start_date: string;
  target_date: string;
  priority: 'P1 - High' | 'P2 - Medium' | 'P3 - Low';
  status: 'Not Started' | 'In Progress' | 'On Hold' | 'Achieved';
  notes?: string;
  created_at?: string;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'ai';
  text: string;
  timestamp: string;
}

const CATEGORIES = ['Career', 'Health', 'Finance', 'Personal', 'Tech & AI', 'Skill'] as const;
const PRIORITIES = ['P1 - High', 'P2 - Medium', 'P3 - Low'] as const;
const STATUSES = ['Not Started', 'In Progress', 'On Hold', 'Achieved'] as const;

// Exponential Backoff Retry for Gemini API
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
  
  // Goal Modal Form State
  const [showGoalModal, setShowGoalModal] = useState<boolean>(false);
  const [editingGoal, setEditingGoal] = useState<GoalItem | null>(null);
  
  const [title, setTitle] = useState<string>('');
  const [category, setCategory] = useState<GoalItem['category']>('Career');
  const [goalType, setGoalType] = useState<GoalItem['goal_type']>('short_term');
  const [startDate, setStartDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [targetDate, setTargetDate] = useState<string>('');
  const [priority, setPriority] = useState<GoalItem['priority']>('P1 - High');
  const [status, setStatus] = useState<GoalItem['status']>('In Progress');
  const [notes, setNotes] = useState<string>('');

  // Talkative AI Chat Modal State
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
  }, [userId]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  const fetchGoals = async () => {
    const { data, error } = await supabase
      .from('user_goals')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (!error && data) {
      setGoals(data);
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
    setCategory('Career');
    setGoalType('short_term');
    setStartDate(new Date().toISOString().split('T')[0]);
    setTargetDate('');
    setPriority('P1 - High');
    setStatus('In Progress');
    setNotes('');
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
    setShowGoalModal(true);
  };

  const handleDeleteGoal = async (id: string) => {
    if (!window.confirm('Are you sure you want to delete this goal?')) return;
    await supabase.from('user_goals').delete().eq('id', id);
    fetchGoals();
  };

  const handleStatusChange = async (goal: GoalItem, newStatus: GoalItem['status']) => {
    if (!goal.id) return;
    await supabase.from('user_goals').update({ status: newStatus }).eq('id', goal.id);
    fetchGoals();
  };

  // TALKATIVE AI GOAL PARTNER LOGIC
  const openTalkativeAiChat = async (goal: GoalItem) => {
    setActiveChatGoal(goal);
    
    // Load local chat history for this goal if available
    const savedChat = localStorage.getItem(`zeno_goal_chat_${goal.id}`);
    if (savedChat) {
      try {
        setChatMessages(JSON.parse(savedChat));
        return;
      } catch (e) {}
    }

    // Default Initial AI Welcome message tailored to this specific goal
    const initialMsg: ChatMessage = {
      id: 'init-1',
      sender: 'ai',
      text: `Greetings! I am your AI Goal Coach for "${goal.title}". Your target timeline is ${goal.start_date} to ${goal.target_date} with a priority of ${goal.priority}. How can I assist you today? We can break this into monthly milestones, solve roadblocks, or refine your strategy!`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setChatMessages([initialMsg]);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputMessage.trim() || !activeChatGoal || isAiResponding) return;

    const userMsgText = inputMessage.trim();
    const userMsg: ChatMessage = {
      id: Date.now().toString(),
      sender: 'user',
      text: userMsgText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const updatedMessages = [...chatMessages, userMsg];
    setChatMessages(updatedMessages);
    setInputMessage('');
    setIsAiResponding(true);

    try {
      const apiKey = getApiKey();
      if (!apiKey) {
        throw new Error('API key missing');
      }

      const ai = new GoogleGenAI({ apiKey });

      // Ground Gemini 3.5 Flash with complete goal context
      const conversationHistory = updatedMessages
        .map((m) => `${m.sender === 'user' ? 'User' : 'Goal Coach'}: ${m.text}`)
        .join('\n');

      const systemPrompt = `You are Zeno's Executive AI Goal Coach. You are engaging in a talkative, supportive, highly actionable conversation with the user regarding their explicit goal.

Goal Context:
- Goal Name: "${activeChatGoal.title}"
- Category: ${activeChatGoal.category}
- Type: ${activeChatGoal.goal_type === 'short_term' ? 'Short Term (<1 Year)' : 'Long Term (Multi-Year)'}
- Start Date: ${activeChatGoal.start_date}
- Target Date: ${activeChatGoal.target_date}
- Priority: ${activeChatGoal.priority}
- Current Status: ${activeChatGoal.status}
- Notes/Details: ${activeChatGoal.notes || 'None provided'}

Guidelines:
1. Provide concise, tactical, and encouraging coaching advice.
2. If the user asks for breakdown, give structured bullet points with timelines.
3. Keep conversational flow natural, peer-like, and candid. Avoid fluff.

Conversation History:
${conversationHistory}

Goal Coach:`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-flash',
          contents: systemPrompt,
        })
      );

      const aiReplyText = response.text?.trim() || 'I am here to support your goal execution. What specific roadblock can we resolve right now?';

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
        text: 'I encountered a temporary connection issue. Let us continue breaking down your next action step for this goal!',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setChatMessages((prev) => [...prev, errorMsg]);
    } finally {
      setIsAiResponding(false);
    }
  };

  const filteredGoals = goals.filter((g) => {
    const matchesType = filterType === 'all' || g.goal_type === filterType;
    const matchesCategory = filterCategory === 'all' || g.category === filterCategory;
    return matchesType && matchesCategory;
  });

  const shortTermCount = goals.filter((g) => g.goal_type === 'short_term').length;
  const longTermCount = goals.filter((g) => g.goal_type === 'long_term').length;

  return (
    <div className="space-y-6">
      
      {/* HEADER & GOAL SUMMARY STATS */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-slate-900">Strategic Goal Management</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Track short-term sprints and long-term vision with interactive AI talkative partner guidance
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-xs font-bold">
            <span className="text-emerald-700">⚡ Short-Term: {shortTermCount}</span>
            <span className="text-slate-300">|</span>
            <span className="text-sky-700">🎯 Long-Term: {longTermCount}</span>
          </div>

          <button
            type="button"
            onClick={() => {
              resetForm();
              setShowGoalModal(true);
            }}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer transition-all"
          >
            + Create New Goal
          </button>
        </div>
      </div>

      {/* FILTERS TOOLBAR */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setFilterType('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              filterType === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All Goals ({goals.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterType('short_term')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              filterType === 'short_term' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            ⚡ Short-Term
          </button>
          <button
            type="button"
            onClick={() => setFilterType('long_term')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              filterType === 'long_term' ? 'bg-sky-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            🎯 Long-Term
          </button>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-xs font-bold text-slate-500">Category Filter:</label>
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-emerald-600 cursor-pointer"
          >
            <option value="all">All Categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>

      {/* GOAL CARDS LIST */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredGoals.length > 0 ? (
          filteredGoals.map((goal) => {
            const isShort = goal.goal_type === 'short_term';
            const priorityBadge = 
              goal.priority === 'P1 - High' ? 'bg-rose-100 text-rose-800 border-rose-200' :
              goal.priority === 'P2 - Medium' ? 'bg-amber-100 text-amber-800 border-amber-200' :
              'bg-slate-100 text-slate-700 border-slate-200';

            return (
              <div
                key={goal.id}
                className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between space-y-4 hover:border-slate-300 transition-all"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                          isShort ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-sky-50 text-sky-800 border-sky-200'
                        }`}>
                          {isShort ? '⚡ Short Term' : '🎯 Long Term'}
                        </span>
                        <span className="text-[10px] font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md border border-slate-200">
                          {goal.category}
                        </span>
                      </div>
                      <h3 className="text-base font-black text-slate-900">{goal.title}</h3>
                    </div>

                    <span className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-lg border ${priorityBadge}`}>
                      {goal.priority}
                    </span>
                  </div>

                  {/* DATES & STATUS ROW */}
                  <div className="grid grid-cols-2 gap-2 p-3 bg-slate-50 border border-slate-200/80 rounded-xl text-xs font-bold">
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 block uppercase">Period From</span>
                      <span className="text-slate-800">{goal.start_date}</span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 block uppercase">Target Date</span>
                      <span className="text-slate-800">{goal.target_date}</span>
                    </div>
                  </div>

                  {goal.notes && (
                    <div className="text-xs text-slate-600 bg-slate-50/50 p-2.5 rounded-xl border border-slate-200/60 font-medium">
                      📌 <strong>Notes:</strong> {goal.notes}
                    </div>
                  )}
                </div>

                {/* CARD FOOTER ACTIONS */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <select
                    value={goal.status}
                    onChange={(e) => handleStatusChange(goal, e.target.value as any)}
                    className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-800 outline-none focus:border-emerald-600 cursor-pointer"
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openTalkativeAiChat(goal)}
                      className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 font-bold text-xs rounded-xl transition-all cursor-pointer flex items-center gap-1"
                    >
                      💬 Talkative AI Partner
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditModal(goal)}
                      className="px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                    >
                      Edit
                    </button>

                    <button
                      type="button"
                      onClick={() => goal.id && handleDeleteGoal(goal.id)}
                      className="px-2.5 py-1.5 text-xs font-bold text-rose-500 hover:bg-rose-50 rounded-xl cursor-pointer"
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
            <p className="text-sm font-bold text-slate-700">No goals found for selected filters.</p>
            <p className="text-xs text-slate-400">Click "+ Create New Goal" above to outline your vision.</p>
          </div>
        )}
      </div>

      {/* CREATE / EDIT GOAL MODAL */}
      {showGoalModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-black text-slate-900 border-b border-slate-100 pb-2">
              {editingGoal ? 'Edit Strategic Goal' : 'Create Strategic Goal'}
            </h3>

            <form onSubmit={handleSaveGoal} className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Goal Title / Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Master Agentic AI & Secure Senior Tech Role"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Goal Type *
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
                    Category *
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

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Period From (Start Date) *
                  </label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Period To (Target Date) *
                  </label>
                  <input
                    type="date"
                    required
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Priority *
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
                    Current Status *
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

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Notes & Action Plan
                </label>
                <textarea
                  rows={3}
                  placeholder="Mention key milestones, dependencies, or personal motivation..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 outline-none focus:border-emerald-600"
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

      {/* TALKATIVE AI GOAL COACH CHAT DRAWER / MODAL */}
      {activeChatGoal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col h-[80vh] overflow-hidden">
            
            {/* CHAT HEADER */}
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-3">
                <span className="text-2xl">🤖</span>
                <div>
                  <h3 className="text-sm font-black flex items-center gap-2">
                    <span>AI Goal Partner:</span>
                    <span className="text-emerald-400 font-bold">{activeChatGoal.title}</span>
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Timeline: {activeChatGoal.start_date} → {activeChatGoal.target_date} | Priority: {activeChatGoal.priority}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setActiveChatGoal(null)}
                className="text-slate-400 hover:text-white font-bold text-sm px-2 py-1 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* CHAT MESSAGES DISPLAY AREA */}
            <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-slate-50">
              {chatMessages.map((msg) => {
                const isUser = msg.sender === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] p-3.5 rounded-2xl text-xs space-y-1 ${
                        isUser
                          ? 'bg-emerald-600 text-white rounded-br-none'
                          : 'bg-white border border-slate-200 text-slate-900 rounded-bl-none shadow-xs'
                      }`}
                    >
                      <span className="text-[10px] font-black uppercase tracking-wider block opacity-70">
                        {isUser ? 'You' : 'Zeno Goal Coach'} • {msg.timestamp}
                      </span>
                      <p className="whitespace-pre-wrap leading-relaxed font-medium">{msg.text}</p>
                    </div>
                  </div>
                );
              })}

              {isAiResponding && (
                <div className="flex justify-start">
                  <div className="p-3 bg-white border border-slate-200 rounded-2xl text-xs text-slate-500 font-bold flex items-center gap-2">
                    <span className="animate-spin">⚡</span> Gemini 3.5 Flash is analyzing goal strategy...
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* CHAT INPUT FORM */}
            <form onSubmit={handleSendMessage} className="p-3 bg-white border-t border-slate-200 flex items-center gap-2">
              <input
                type="text"
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                placeholder={`Ask anything about executing "${activeChatGoal.title}"...`}
                className="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 outline-none focus:border-emerald-600 bg-slate-50"
              />
              <button
                type="submit"
                disabled={isAiResponding || !inputMessage.trim()}
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold text-xs rounded-xl cursor-pointer transition-all shadow-xs"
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