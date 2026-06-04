export interface DailyScheduleRecord {
  employee: string;
  date: string;         // Format YYYY-MM-DD
  stores: string[];
  hours: string | null;
  statusType: 'work' | 'off' | 'sick' | 'empty';
}

export interface EventItem {
  id: string;
  type: 'ujecie' | 'udaremnienie' | 'wykrycie';
  amodit_id: string;
  amount: number;
}

export interface VisitItem {
  id: string;
  store_number: string;
  start_time: string;
  end_time: string;
  events: EventItem[];
}

export interface DailyReport {
  id: string;
  user_id: string; // Imię i Nazwisko pracownika
  date: string;
  total_km: number;
  visits: VisitItem[];
}

export interface AppState {
  currentRole: 'pracownik' | 'lider';
  selectedEmployee: string;
  selectedDate: string;
  schedules: DailyScheduleRecord[];
  reports: Record<string, DailyReport>;
  currentUser: { id: string; fullName: string; role: 'pracownik' | 'lider' } | null;
}