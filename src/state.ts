import type { AppState, DailyReport } from './types';
import { getTodayDateString } from './utils';

export let state: AppState = {
  currentRole: 'pracownik',
  selectedEmployee: '',
  selectedDate: getTodayDateString(),
  schedules: [],
  reports: {},
  currentUser: null
};

export let activeDraftReport: DailyReport | null = null;
export let lastCreatedUserInfo: string | null = null;

export function setActiveDraftReport(val: DailyReport | null) {
  activeDraftReport = val;
}

export function setLastCreatedUserInfo(val: string | null) {
  lastCreatedUserInfo = val;
}

export function saveState() {
  localStorage.setItem('raporty_app_state', JSON.stringify(state));
}

// Mostek wywołań zwrotnych likwidujący zapętlenia importów (Circular Dependencies)
export const appCallbacks = {
  render: () => {},
  fetchData: async () => {}
};