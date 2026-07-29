import { GoogleGenerativeAI } from '@google/generative-ai';

const apiKey = import.meta.env.VITE_GEMINI_API_KEY;

if (!apiKey) {
  throw new Error('Missing VITE_GEMINI_API_KEY in .env file!');
}

// Initialize and export the Gemini AI SDK instance ONCE
export const ai = new GoogleGenerativeAI(apiKey);