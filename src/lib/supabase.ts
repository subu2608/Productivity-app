import { createClient } from '@supabase/supabase-js';

// Access variables securely from Vite's import.meta.env
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing Supabase Environment Variables in .env file!');
}

// Initialize and export single Supabase client instance
export const supabase = createClient(supabaseUrl, supabaseAnonKey);