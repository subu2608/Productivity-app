import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { GoogleGenAI } from '@google/genai';

export interface TransactionItem {
  id?: string;
  user_id?: string;
  transaction_date: string;
  title: string;
  amount: number;
  type: 'income' | 'expense' | 'investment';
  category: string;
  notes?: string;
  created_at?: string;
}

const CATEGORIES = [
  'Salary / Income',
  'Food & Groceries',
  'Rent & Bills',
  'Tech & Tools',
  'Fitness & Health',
  'Investments / Stocks',
  'Shopping & Personal',
  'Other',
] as const;

// Exponential Backoff Helper for Gemini API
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

export function FinanceTrackerTab({ userId }: { userId: string }) {
  const [selectedMonth, setSelectedMonth] = useState<string>(
    new Date().toISOString().slice(0, 7) // 'YYYY-MM'
  );
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);
  const [showAddModal, setShowAddModal] = useState<boolean>(false);

  // Form State
  const [title, setTitle] = useState<string>('');
  const [amount, setAmount] = useState<string>('');
  const [type, setType] = useState<TransactionItem['type']>('expense');
  const [category, setCategory] = useState<string>('Food & Groceries');
  const [transactionDate, setTransactionDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );
  const [notes, setNotes] = useState<string>('');

  // AI Audit State (Local Storage Cached)
  const [aiAudit, setAiAudit] = useState<string | null>(null);
  const [isAuditing, setIsAuditing] = useState<boolean>(false);

  const getApiKey = () => {
    return (
      (import.meta as any).env?.VITE_GEMINI_API_KEY ||
      (import.meta as any).env?.GEMINI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      ''
    );
  };

  useEffect(() => {
    fetchTransactions();
    loadCachedAudit(selectedMonth);
  }, [selectedMonth, userId]);

  const loadCachedAudit = (monthStr: string) => {
    const cached = localStorage.getItem(`zeno_finance_audit_${userId}_${monthStr}`);
    if (cached) setAiAudit(cached);
    else setAiAudit(null);
  };

  const fetchTransactions = async () => {
    const startDate = `${selectedMonth}-01`;
    const endDate = `${selectedMonth}-31`;

    const { data, error } = await supabase
      .from('user_transactions')
      .select('*')
      .eq('user_id', userId)
      .gte('transaction_date', startDate)
      .lte('transaction_date', endDate)
      .order('transaction_date', { ascending: false });

    if (!error && data) {
      setTransactions(data);
    }
  };

  const handleSaveTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !amount || parseFloat(amount) <= 0) return;

    const payload = {
      user_id: userId,
      title: title.trim(),
      amount: parseFloat(amount),
      type,
      category,
      transaction_date: transactionDate,
      notes: notes.trim(),
    };

    const { error } = await supabase.from('user_transactions').insert(payload);

    if (!error) {
      resetForm();
      fetchTransactions();
    }
  };

  const resetForm = () => {
    setTitle('');
    setAmount('');
    setType('expense');
    setCategory('Food & Groceries');
    setTransactionDate(new Date().toISOString().split('T')[0]);
    setNotes('');
    setShowAddModal(false);
  };

  const handleDeleteTransaction = async (id: string) => {
    await supabase.from('user_transactions').delete().eq('id', id);
    fetchTransactions();
  };

  // LOCAL STANDARD MATH ENGINE (Zero API Usage)
  const totalIncome = transactions
    .filter((t) => t.type === 'income')
    .reduce((acc, t) => acc + Number(t.amount), 0);

  const totalExpenses = transactions
    .filter((t) => t.type === 'expense')
    .reduce((acc, t) => acc + Number(t.amount), 0);

  const totalInvestments = transactions
    .filter((t) => t.type === 'investment')
    .reduce((acc, t) => acc + Number(t.amount), 0);

  const netSavings = totalIncome - totalExpenses - totalInvestments;
  const savingsRatePct =
    totalIncome > 0 ? Math.round(((netSavings + totalInvestments) / totalIncome) * 100) : 0;

  // ON-DEMAND GEMINI AI AUDIT TRIGGER
  const runAiFinancialAudit = async () => {
    setIsAuditing(true);

    try {
      const apiKey = getApiKey();
      if (!apiKey) {
        alert('API key missing');
        setIsAuditing(false);
        return;
      }

      // Group expense breakdown by category
      const categoryTotals: Record<string, number> = {};
      transactions
        .filter((t) => t.type === 'expense')
        .forEach((t) => {
          categoryTotals[t.category] = (categoryTotals[t.category] || 0) + Number(t.amount);
        });

      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Analyze monthly personal finances for ${selectedMonth}:
- Total Income Logged: ₹${totalIncome}
- Total Expenses Logged: ₹${totalExpenses}
- Total Investments Logged: ₹${totalInvestments}
- Category Breakdown: ${JSON.stringify(categoryTotals)}

Tasks:
1. Identify 2 key areas of spending friction or overspending leaks.
2. Provide 1 actionable golden rule to optimize savings rate next month.

Format output as 3 clear bullet points using Markdown.`;

      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-flash',
          contents: prompt,
        })
      );

      const auditText = response.text?.trim() || 'Keep maintaining a steady savings rate above 30%.';
      setAiAudit(auditText);
      localStorage.setItem(`zeno_finance_audit_${userId}_${selectedMonth}`, auditText);
    } catch (err) {
      console.error('Finance Audit Error:', err);
      setAiAudit('• Focus on keeping discretionary expenses below 30% of total income.\n• Consistently allocate investments at the beginning of the month.');
    } finally {
      setIsAuditing(false);
    }
  };

  return (
    <div className="space-y-6">
      
      {/* HEADER & MONTH SELECTOR */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-slate-900">Financial Ledger & Cashflow</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Track income, expenses, and investments with local instant calculations
          </p>
        </div>

        <div className="flex items-center gap-3">
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-emerald-600 cursor-pointer"
          />

          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer transition-all"
          >
            + Log Transaction
          </button>
        </div>
      </div>

      {/* LOCAL METRICS DASHBOARD */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-1">
          <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 block">Total Income</span>
          <span className="text-xl font-black text-emerald-950">₹{totalIncome.toLocaleString()}</span>
        </div>

        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl space-y-1">
          <span className="text-[10px] font-black uppercase tracking-wider text-rose-800 block">Total Expenses</span>
          <span className="text-xl font-black text-rose-950">₹{totalExpenses.toLocaleString()}</span>
        </div>

        <div className="p-4 bg-sky-50 border border-sky-200 rounded-2xl space-y-1">
          <span className="text-[10px] font-black uppercase tracking-wider text-sky-800 block">Investments</span>
          <span className="text-xl font-black text-sky-950">₹{totalInvestments.toLocaleString()}</span>
        </div>

        <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl space-y-1">
          <span className="text-[10px] font-black uppercase tracking-wider text-amber-800 block">Savings Rate</span>
          <span className="text-xl font-black text-amber-950">{savingsRatePct}%</span>
        </div>
      </div>

      {/* ON-DEMAND AI AUDIT BANNER */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="text-2xl">💰</span>
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                AI Cashflow Diagnostic ({selectedMonth})
              </span>
              {aiAudit ? (
                <div className="text-xs font-semibold text-slate-800 mt-1 space-y-1 whitespace-pre-line">
                  {aiAudit}
                </div>
              ) : (
                <p className="text-xs font-bold text-slate-600 mt-0.5">
                  Click "Audit Monthly Budget" for on-demand Gemini analysis.
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={runAiFinancialAudit}
            disabled={isAuditing || transactions.length === 0}
            className="text-xs font-bold px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white cursor-pointer disabled:opacity-50 self-start sm:self-auto"
          >
            {isAuditing ? 'Gemini Auditing...' : '⚡ Audit Monthly Budget'}
          </button>
        </div>
      </div>

      {/* TRANSACTION LEDGER TABLE */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2">
          Transactions for {selectedMonth}
        </h3>

        {transactions.length > 0 ? (
          <div className="space-y-2.5">
            {transactions.map((t) => {
              const isIncome = t.type === 'income';
              const isInvestment = t.type === 'investment';

              return (
                <div
                  key={t.id}
                  className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xl">
                      {isIncome ? '🟢' : isInvestment ? '📈' : '🔴'}
                    </span>
                    <div>
                      <span className="text-sm font-bold text-slate-900 block">{t.title}</span>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-[10px] font-bold text-slate-500 bg-slate-200/60 px-2 py-0.5 rounded">
                          {t.category}
                        </span>
                        <span className="text-[10px] font-medium text-slate-400">
                          {t.transaction_date}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <span
                      className={`text-sm font-black ${
                        isIncome
                          ? 'text-emerald-700'
                          : isInvestment
                          ? 'text-sky-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {isIncome ? '+' : '-'}₹{Number(t.amount).toLocaleString()}
                    </span>

                    <button
                      type="button"
                      onClick={() => t.id && handleDeleteTransaction(t.id)}
                      className="text-xs font-bold text-rose-500 hover:text-rose-700 px-2 py-1 rounded-lg hover:bg-rose-50 cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-400 py-6 text-center">
            No transactions recorded for this month. Click "+ Log Transaction" above.
          </p>
        )}
      </div>

      {/* ADD TRANSACTION MODAL */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-black text-slate-900 border-b border-slate-100 pb-2">
              Log Financial Transaction
            </h3>

            <form onSubmit={handleSaveTransaction} className="space-y-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Title / Description *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Monthly Salary / Zerodha SIP / Grocery Run"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Amount (₹) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="0.00"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Type *
                  </label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                  >
                    <option value="income">🟢 Income</option>
                    <option value="expense">🔴 Expense</option>
                    <option value="investment">📈 Investment</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Category *
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 bg-white cursor-pointer"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={transactionDate}
                    onChange={(e) => setTransactionDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  placeholder="Optional context..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 outline-none focus:border-emerald-600"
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
                  Save Transaction
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}

export default FinanceTrackerTab;