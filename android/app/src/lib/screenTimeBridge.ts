import { registerPlugin, Capacitor } from '@capacitor/core';

export interface ScreenTimePlugin {
  hasPermission(): Promise<{ granted: boolean }>;
  requestPermission(): Promise<void>;
  getTodayUsage(): Promise<{ totalMinutes: number; totalMs: number }>;
}

const NativeScreenTime = registerPlugin<ScreenTimePlugin>('ScreenTime');

export async function fetchLiveScreenTime(): Promise<{ granted: boolean; totalMinutes: number }> {
  if (!Capacitor.isNativePlatform()) {
    // Development fallback for localhost browser testing
    return { granted: true, totalMinutes: 135 };
  }

  try {
    const { granted } = await NativeScreenTime.hasPermission();
    if (!granted) {
      return { granted: false, totalMinutes: 0 };
    }
    const { totalMinutes } = await NativeScreenTime.getTodayUsage();
    return { granted: true, totalMinutes };
  } catch (err) {
    console.error('ScreenTime bridge error:', err);
    return { granted: false, totalMinutes: 0 };
  }
}

export async function promptUsageAccessSettings(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await NativeScreenTime.requestPermission();
  } else {
    alert('Usage access settings are only available on a physical Android device.');
  }
}