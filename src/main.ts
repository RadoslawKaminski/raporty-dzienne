import './style.css'; // Import stylu CSS przez Vite
import { supabase } from './supabaseClient';
import { state, saveState, appCallbacks } from './state';
import { showAlert } from './utils';
import { renderLiderView, renderPracownikView } from './views';
import type { DailyReport } from './types';
import './excelParser';

// --- PODPIĘCIE REJESTRU WYWOŁAŃ (LIKWIDACJA CYKLICZNOŚCI) ---
appCallbacks.render = render;
appCallbacks.fetchData = fetchDataFromSupabase;

// --- INICJALIZACJA ---
initRoleSelectors();
checkUserSession();

function initRoleSelectors() {
  const btnPracownik = document.getElementById('btnRolePracownik') as HTMLButtonElement;
  const btnLider = document.getElementById('btnRoleLider') as HTMLButtonElement;

  const savedRole = localStorage.getItem('current_role') as 'pracownik' | 'lider' | null;
  if (savedRole) {
    state.currentRole = savedRole;
    if (savedRole === 'lider') {
      btnLider.className = 'role-btn active';
      btnPracownik.className = 'role-btn inactive';
    } else {
      btnPracownik.className = 'role-btn active';
      btnLider.className = 'role-btn inactive';
    }
  }

  btnPracownik.addEventListener('click', async () => {
    state.currentRole = 'pracownik';
    btnPracownik.className = 'role-btn active';
    btnLider.className = 'role-btn inactive';
    localStorage.setItem('current_role', 'pracownik');
    await fetchDataFromSupabase();
    render();
  });

  btnLider.addEventListener('click', async () => {
    state.currentRole = 'lider';
    btnLider.className = 'role-btn active';
    btnPracownik.className = 'role-btn inactive';
    localStorage.setItem('current_role', 'lider');
    await fetchDataFromSupabase();
    render();
  });
}

export async function fetchDataFromSupabase() {
  try {
    const { data: scheduleData, error: scheduleError } = await supabase
      .from('schedules')
      .select('*')
      .eq('date', state.selectedDate);

    if (scheduleError) throw scheduleError;

    state.schedules = (scheduleData || []).map(row => ({
      employee: row.employee_name,
      date: row.date,
      stores: row.stores,
      hours: row.hours,
      statusType: row.status_type as any
    }));

    const uniqueEmployees = Array.from(new Set(state.schedules.map(s => s.employee)));
    if (uniqueEmployees.length > 0 && !state.selectedEmployee) {
      state.selectedEmployee = uniqueEmployees[0];
    }

    const { data: reportData, error: reportError } = await supabase
      .from('daily_reports')
      .select(`
        id,
        employee_name,
        date,
        total_km,
        visits (
          id,
          store_number,
          start_time,
          end_time,
          events (
            id,
            type,
            amodit_id,
            amount
          )
        )
      `)
      .eq('date', state.selectedDate);

    if (reportError) throw reportError;

    const newReports: Record<string, DailyReport> = {};
    if (reportData) {
      reportData.forEach((rep: any) => {
        const key = `${rep.employee_name}:${rep.date}`;
        newReports[key] = {
          id: rep.id,
          user_id: rep.employee_name,
          date: rep.date,
          total_km: parseFloat(rep.total_km) || 0,
          visits: (rep.visits || []).map((v: any) => ({
            id: v.id,
            store_number: v.store_number,
            start_time: v.start_time,
            end_time: v.end_time,
            events: (v.events || []).map((e: any) => ({
              id: e.id,
              type: e.type,
              amodit_id: e.amodit_id,
              amount: parseFloat(e.amount) || 0
            }))
          }))
        };
      });
    }
    state.reports = newReports;

  } catch (error) {
    console.error("Błąd podczas pobierania danych z Supabase:", error);
    showAlert(`Błąd połączenia z bazą danych: ${(error as Error).message}`, 'danger');
  }
}

export function render() {
  const mainContent = document.getElementById('mainContent');
  if (!mainContent) return;

  mainContent.innerHTML = '';

  if (state.currentRole === 'lider') {
    renderLiderView(mainContent);
  } else {
    renderPracownikView(mainContent);
  }
}

const authView = document.getElementById('authView') as HTMLDivElement;
const btnAuthSubmit = document.getElementById('btnAuthSubmit') as HTMLButtonElement;
const authEmail = document.getElementById('authEmail') as HTMLInputElement;
const authPassword = document.getElementById('authPassword') as HTMLInputElement;

const userHeaderInfo = document.getElementById('userHeaderInfo') as HTMLDivElement;
const loggedUserName = document.getElementById('loggedUserName') as HTMLSpanElement;
const loggedUserRole = document.getElementById('loggedUserRole') as HTMLSpanElement;
const btnLogout = document.getElementById('btnLogout') as HTMLAnchorElement;
const roleSelectorContainer = document.getElementById('roleSelectorContainer') as HTMLDivElement;

btnAuthSubmit.addEventListener('click', async () => {
  const email = authEmail.value.trim();
  const password = authPassword.value.trim();

  if (!email || !password) {
    alert('Podaj e-mail oraz hasło.');
    return;
  }

  try {
    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({ email, password });
    if (authError) throw authError;

    if (authData.user) {
      await checkUserSession();
    }
  } catch (error) {
    alert(`Błąd logowania: ${(error as Error).message}`);
  }
});

btnLogout.addEventListener('click', async (e) => {
  e.preventDefault();
  await supabase.auth.signOut();
  state.currentUser = null;
  saveState();
  location.reload();
});

async function checkUserSession() {
  const { data: { session } } = await supabase.auth.getSession();
  
  if (session && session.user) {
    const { data: profile, error } = await supabase
      .from('profiles')
      .select('full_name, role')
      .eq('id', session.user.id)
      .single();

    if (error) {
      console.error("Nie udało się pobrać profilu użytkownika:", error);
      return;
    }

    if (profile) {
      state.currentUser = {
        id: session.user.id,
        fullName: profile.full_name,
        role: profile.role as 'pracownik' | 'lider'
      };

      state.currentRole = profile.role as 'pracownik' | 'lider';
      state.selectedEmployee = profile.full_name;
      saveState();

      authView.style.display = 'none';
      const mainContent = document.getElementById('mainContent') as HTMLElement;
      mainContent.style.display = 'block';

      userHeaderInfo.style.display = 'block';
      loggedUserName.textContent = profile.full_name;
      loggedUserRole.textContent = profile.role === 'lider' ? 'Lider / Admin' : 'Pracownik';

      if (profile.role === 'lider') {
        roleSelectorContainer.style.display = 'flex';
      } else {
        roleSelectorContainer.style.display = 'none';
      }

      await fetchDataFromSupabase();
      render();
    }
  } else {
    authView.style.display = 'block';
    const mainContent = document.getElementById('mainContent') as HTMLElement;
    mainContent.style.display = 'none';
    userHeaderInfo.style.display = 'none';
    roleSelectorContainer.style.display = 'none';
  }
}