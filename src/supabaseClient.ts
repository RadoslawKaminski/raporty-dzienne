import { createClient } from '@supabase/supabase-js';

// Pobranie danych konfiguracyjnych z pliku .env
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.error("Brak konfiguracji Supabase w pliku .env! Upewnij się, że plik istnieje i zawiera poprawne klucze.");
}

// Inicjalizacja klienta Supabase
export const supabase = createClient(supabaseUrl, supabaseAnonKey);