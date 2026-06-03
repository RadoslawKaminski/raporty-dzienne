import * as XLSX from 'xlsx';
import { supabase, supabaseNoSession } from './supabaseClient';

// --- INTERFEJSY ---

interface DailyScheduleRecord {
  employee: string;
  date: string;         // Format YYYY-MM-DD
  stores: string[];
  hours: string | null;
  statusType: 'work' | 'off' | 'sick' | 'empty';
}

interface EventItem {
  id: string;
  type: 'ujecie' | 'udaremnienie' | 'wykrycie';
  amodit_id: string;
  amount: number;
}

interface VisitItem {
  id: string;
  store_number: string;
  start_time: string;
  end_time: string;
  events: EventItem[];
}

interface DailyReport {
  id: string;
  user_id: string; // Imię i Nazwisko pracownika
  date: string;
  total_km: number;
  visits: VisitItem[];
}

// --- STAN APLIKACJI ---

interface AppState {
  currentRole: 'pracownik' | 'lider';
  selectedEmployee: string;
  selectedDate: string;
  schedules: DailyScheduleRecord[];
  reports: Record<string, DailyReport>; // Pobierane z Supabase dla wybranego dnia
  currentUser: { id: string; fullName: string; role: 'pracownik' | 'lider' } | null; // Zalogowany użytkownik
}

let state: AppState = {
  currentRole: 'pracownik',
  selectedEmployee: '',
  selectedDate: getTodayDateString(),
  schedules: [],
  reports: {},
  currentUser: null
};

let activeDraftReport: DailyReport | null = null;
let lastCreatedUserInfo: string | null = null; // Przechowuje dane konta, które przetrwają render()

// --- INICJALIZACJA ---

initRoleSelectors();
checkUserSession(); // Sprawdza sesję, a wewnątrz wywołuje pobieranie danych i render()

// --- FUNKCJE POMOCNICZE ---

function getTodayDateString(): string {
  const d = new Date();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}
// Dodanie brakujących funkcji zapisu i odczytu stanu lokalnego UI
function saveState() {
  localStorage.setItem('raporty_app_state', JSON.stringify(state));
}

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

function showAlert(message: string, type: 'success' | 'danger' = 'success') {
  const alertEl = document.getElementById('statusAlert');
  if (alertEl) {
    alertEl.textContent = message;
    alertEl.style.display = 'block';
    alertEl.style.backgroundColor = type === 'success' ? '#d4edda' : '#f8d7da';
    alertEl.style.color = type === 'success' ? '#155724' : '#721c24';
    alertEl.style.border = `1px solid ${type === 'success' ? '#c3e6cb' : '#f5c6cb'}`;
    
    setTimeout(() => {
      alertEl.style.display = 'none';
    }, 5000);
  }
}

// Sprawdzanie, czy ciąg znaków to dokładnie dwa wyrazy (np. "Kamil Dubiel")
function isRealEmployeeName(name: string): boolean {
  const trimmed = name.trim();
  // Dokładnie dwa wyrazy składające się tylko z liter polskich/łacińskich, rozdzielone spacją
  const regex = /^[a-zA-ZąęćłńóśźżĄĘĆŁŃÓŚŹŻ]+\s+[a-zA-ZąęćłńóśźżĄĘĆŁŃÓŚŹŻ]+$/;
  return regex.test(trimmed);
}

// Funkcja pomocnicza parsująca godziny pracy z formatu grafiku do HH:MM
function parseHours(hoursStr: string | null): { start: string; end: string } {
  const defaultTimes = { start: '08:00', end: '16:00' };
  if (!hoursStr) return defaultTimes;

  // Przykłady: "9:30-19:30", "9-19", "08:30 - 17:00"
  const parts = hoursStr.split('-').map(p => p.trim());
  if (parts.length === 2) {
    const formatTimePart = (part: string): string => {
      if (/^\d{1,2}$/.test(part)) {
        return part.padStart(2, '0') + ':00';
      }
      if (/^\d{1,2}:\d{2}$/.test(part)) {
        const [h, m] = part.split(':');
        return h.padStart(2, '0') + ':' + m;
      }
      return part;
    };

    return {
      start: formatTimePart(parts[0]),
      end: formatTimePart(parts[1])
    };
  }
  return defaultTimes;
}

// --- ASYNCHRONICZNA KOMUNIKACJA Z SUPABASE ---

async function fetchDataFromSupabase() {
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

// --- WIDOKI UI ---

function render() {
  const mainContent = document.getElementById('mainContent');
  if (!mainContent) return;

  mainContent.innerHTML = '';

  if (state.currentRole === 'lider') {
    renderLiderView(mainContent);
  } else {
    renderPracownikView(mainContent);
  }
}

function renderLiderView(container: HTMLElement) {
  const importCard = document.createElement('div');
  importCard.className = 'card';
  importCard.innerHTML = `
    <h3>Panel Lidera: Import nowego grafiku do bazy Supabase</h3>
    <div class="form-group">
      <label>Wybierz plik Excel (.xlsx) z dysku:</label>
      <input type="file" id="excelFileInput" accept=".xlsx, .xls" />
    </div>
  `;
  container.appendChild(importCard);

  const fileInput = importCard.querySelector('#excelFileInput') as HTMLInputElement;
  fileInput.addEventListener('change', handleExcelUpload);

  const monitoringCard = document.createElement('div');
  monitoringCard.className = 'card';
  
  const employees = Array.from(new Set(state.schedules.map(s => s.employee)));
  
  let employeesRowsHtml = '';
  if (employees.length === 0) {
    employeesRowsHtml = `<tr><td colspan="4" style="text-align:center; color: #888;">Brak danych o grafikach w bazie danych. Wgraj plik Excel powyżej.</td></tr>`;
  } else {
    employees.forEach(emp => {
      const daySchedule = state.schedules.find(s => s.employee === emp && s.date === state.selectedDate);
      let scheduleInfo = 'Brak zaplanowanej pracy';
      let isWorkingDay = false;

      if (daySchedule) {
        if (daySchedule.statusType === 'off') {
          scheduleInfo = 'Wolne (W)';
        } else if (daySchedule.statusType === 'sick') {
          scheduleInfo = 'Chorobowe (L4)';
        } else if (daySchedule.statusType === 'work') {
          scheduleInfo = `Sklep(y): ${daySchedule.stores.join(', ')} w godz. ${daySchedule.hours}`;
          isWorkingDay = true;
        }
      }

      const reportKey = `${emp}:${state.selectedDate}`;
      const hasReport = !!state.reports[reportKey];
      
      let statusText = '';
      if (hasReport) {
        statusText = `<span style="color: #28a745; font-weight: bold;">Wysłano</span>`;
      } else {
        if (isWorkingDay) {
          statusText = `<span style="color: #dc3545; font-weight: bold;">Brak raportu</span>`;
        } else {
          statusText = `<span style="color: #6c757d;">Nie dotyczy</span>`;
        }
      }

      const actionBtn = hasReport 
        ? `<button onclick="window.viewReportDetails('${emp}')">Podgląd raportu</button>` 
        : `<span style="color: #999;">-</span>`;

      employeesRowsHtml += `
        <tr>
          <td><strong>${emp}</strong></td>
          <td>${scheduleInfo}</td>
          <td>${statusText}</td>
          <td>${actionBtn}</td>
        </tr>
      `;
    });
  }

  monitoringCard.innerHTML = `
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px;">
      <h3>Podgląd zespołu i raportów dziennych</h3>
      <div style="display: flex; gap: 10px; align-items: center;">
        <label style="font-weight: bold;">Data:</label>
        <input type="date" id="liderDateSelect" value="${state.selectedDate}" style="width: auto; padding: 5px;" />
      </div>
    </div>
    
    <table>
      <thead>
        <tr>
          <th>Pracownik</th>
          <th>Planowany grafik</th>
          <th>Status raportu</th>
          <th>Akcja</th>
        </tr>
      </thead>
      <tbody>
        ${employeesRowsHtml}
      </tbody>
    </table>

    <div id="reportDetailsContainer" style="margin-top: 20px; border-top: 2px dashed #ccc; padding-top: 20px; display: none;"></div>
  `;

  container.appendChild(monitoringCard);

  const dateSelect = monitoringCard.querySelector('#liderDateSelect') as HTMLInputElement;
  dateSelect.addEventListener('change', async (e) => {
    state.selectedDate = (e.target as HTMLInputElement).value;
    await fetchDataFromSupabase();
    render();
  });

  (window as any).viewReportDetails = (employeeName: string) => {
    const reportKey = `${employeeName}:${state.selectedDate}`;
    const report = state.reports[reportKey];
    const detailsContainer = document.getElementById('reportDetailsContainer');
    
    if (!report || !detailsContainer) return;

    let visitsHtml = '';
    report.visits.forEach((v, index) => {
      let eventsHtml = '';
      if (v.events.length === 0) {
        eventsHtml = `<p style="font-style: italic; color: #777; margin-left: 15px;">Brak wpisanych zdarzeń w tej drogerii.</p>`;
      } else {
        v.events.forEach(ev => {
          eventsHtml += `
            <div style="background: #e9ecef; padding: 8px; margin: 5px 0 5px 15px; border-radius: 4px; border-left: 3px solid #007bff;">
              <strong>Typ:</strong> ${ev.type.toUpperCase()} | 
              <strong>Sprawa AMODIT:</strong> ${ev.amodit_id || 'Brak'} | 
              <strong>Kwota:</strong> ${ev.amount.toFixed(2)} zł
            </div>
          `;
        });
      }

      visitsHtml += `
        <div style="border: 1px solid #ced4da; padding: 10px; margin-bottom: 10px; border-radius: 4px; background: #fdfdfd;">
          <strong>Wizyta #${index + 1}:</strong> Drogeria nr <strong>${v.store_number}</strong> 
          w godzinach: <strong>${v.start_time} - ${v.end_time}</strong>
          <div style="margin-top: 10px;">
            <strong>Zdarzenia w sklepie:</strong>
            ${eventsHtml}
          </div>
        </div>
      `;
    });

    detailsContainer.style.display = 'block';
    detailsContainer.innerHTML = `
      <div style="background: #f8f9fa; border: 1px solid #007bff; padding: 15px; border-radius: 6px;">
        <div style="display:flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
          <h4 style="margin: 0; color: #007bff;">Szczegóły raportu: ${employeeName} (Dzień: ${state.selectedDate})</h4>
          <button class="btn-secondary" onclick="document.getElementById('reportDetailsContainer').style.display='none'">Zamknij</button>
        </div>
        <p><strong>Łącznie przejechanych kilometrów (km):</strong> ${report.total_km}</p>
        <h5>Wizyty w drogeriach:</h5>
        ${visitsHtml}
      </div>
    `;
  };

// 3. KARTA: ZARZĄDZANIE ZESPOŁEM (DODAWANIE PRACOWNIKÓW)
  const teamCard = document.createElement('div');
  teamCard.className = 'card';
  teamCard.style.marginTop = '20px';
  
  // Sprawdzamy, czy mamy zapisane dane o ostatnio utworzonym koncie
  const resultStyle = lastCreatedUserInfo ? 'block' : 'none';
  const resultText = lastCreatedUserInfo || '';

  teamCard.innerHTML = `
    <h3>Zarządzanie zespołem (Tworzenie kont pracowników)</h3>
    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 15px; margin-bottom: 20px;">
      <div class="form-group">
        <label>Imię i Nazwisko:</label>
        <input type="text" id="newEmpFullName" placeholder="np. Jan Kowalski" />
      </div>
      <div class="form-group">
        <label>Adres E-mail:</label>
        <input type="email" id="newEmpEmail" placeholder="np. jan.kowalski@firma.pl" />
      </div>
      <div class="form-group">
        <label>Rola:</label>
        <select id="newEmpRole">
          <option value="pracownik">Pracownik</option>
          <option value="lider">Lider / Admin</option>
        </select>
      </div>
    </div>
    <button id="btnCreateEmployee" style="background-color: #28a745;">Utwórz konto pracownika</button>
    
    <div id="newAccountResult" style="display: ${resultStyle}; margin-top: 15px; padding: 15px; background: #e9ecef; border-left: 4px solid #28a745; border-radius: 4px;">
      ${resultText}
    </div>
  `;
  container.appendChild(teamCard);

  // Obsługa przycisku tworzenia pracownika
  const btnCreateEmployee = teamCard.querySelector('#btnCreateEmployee') as HTMLButtonElement;
  btnCreateEmployee.addEventListener('click', async () => {
    const fullNameInput = teamCard.querySelector('#newEmpFullName') as HTMLInputElement;
    const emailInput = teamCard.querySelector('#newEmpEmail') as HTMLInputElement;
    const roleSelect = teamCard.querySelector('#newEmpRole') as HTMLSelectElement;
    const resultDiv = teamCard.querySelector('#newAccountResult') as HTMLDivElement;

    const fullName = fullNameInput.value.trim();
    const email = emailInput.value.trim();
    const role = roleSelect.value as 'pracownik' | 'lider';

    if (!fullName || !email) {
      alert('Wypełnij wszystkie pola (Imię i nazwisko oraz e-mail).');
      return;
    }

    if (!isRealEmployeeName(fullName)) {
      alert('Imię i Nazwisko pracownika musi składać się dokładnie z dwóch wyrazów zawierających tylko litery.');
      return;
    }

    // Generowanie losowego tymczasowego hasła (8 znaków)
    const tempPassword = Math.random().toString(36).substring(2, 10);
    btnCreateEmployee.disabled = true;
    btnCreateEmployee.textContent = 'Tworzenie konta...';

    try {
      // Rejestracja w Supabase Auth bez zapisu sesji (używamy supabaseNoSession!)
      const { data: authData, error: authError } = await supabaseNoSession.auth.signUp({
        email: email,
        password: tempPassword
      });

      if (authError) throw authError;

      if (authData.user) {
        // Zapis profilu w tabeli profiles
        const { error: profileError } = await supabase
          .from('profiles')
          .insert({
            id: authData.user.id,
            full_name: fullName,
            role: role
          });

        if (profileError) throw profileError;

        // Zapisujemy komunikat do zmiennej trwałej, aby przetrwał re-render
        lastCreatedUserInfo = `
          <strong>Sukces! Konto pracownika zostało utworzone.</strong><br>
          Przekaż pracownikowi poniższe dane do pierwszego logowania:<br>
          <ul style="margin-top: 5px; padding-left: 20px;">
            <li><strong>Login (E-mail):</strong> ${email}</li>
            <li><strong>Hasło tymczasowe:</strong> <span style="font-family: monospace; background: #fff; padding: 2px 6px; border: 1px solid #ccc; border-radius: 3px; font-weight: bold;">${tempPassword}</span></li>
          </ul>
          <button class="btn-secondary" style="padding: 4px 8px; font-size: 0.85em; margin-top: 5px;" onclick="window.clearNewAccountResult()">Zamknij powiadomienie</button>
        `;

        // Dodanie globalnej metody do zamknięcia/wyczyszczenia powiadomienia
        (window as any).clearNewAccountResult = () => {
          lastCreatedUserInfo = null;
          render();
        };

        // Czyszczenie pól formularza wejściowego
        fullNameInput.value = '';
        emailInput.value = '';
        
        // Aktualizacja danych i pełny re-render
        await fetchDataFromSupabase();
        render();
      }
    } catch (err) {
      alert(`Błąd podczas tworzenia pracownika: ${(err as Error).message}`);
    } finally {
      btnCreateEmployee.disabled = false;
      btnCreateEmployee.textContent = 'Utwórz konto pracownika';
    }
  });
}

function renderPracownikView(container: HTMLElement) {
  const profileCard = document.createElement('div');
  profileCard.className = 'card';
  profileCard.innerHTML = `
    <div style="display: flex; justify-content: space-between; flex-wrap: wrap; gap: 10px; align-items: center;">
      <div>
        <h3 style="margin: 0;">Karta Pracy: ${state.currentUser ? state.currentUser.fullName : ''}</h3>
      </div>
      <div style="display: flex; gap: 10px; align-items: center;">
        <label style="font-weight: bold;">Wybierz dzień:</label>
        <input type="date" id="pracownikDateSelect" value="${state.selectedDate}" style="width: auto; padding: 5px;" />
      </div>
    </div>
  `;
  container.appendChild(profileCard);

  const dateSelect = profileCard.querySelector('#pracownikDateSelect') as HTMLInputElement;
  dateSelect.addEventListener('change', async (e) => {
    state.selectedDate = (e.target as HTMLInputElement).value;
    activeDraftReport = null;
    await fetchDataFromSupabase();
    render();
  });

  const scheduleCard = document.createElement('div');
  scheduleCard.className = 'card';
  
  const todaySchedule = state.schedules.find(s => s.employee === state.selectedEmployee && s.date === state.selectedDate);
  
  let scheduleDetailsHtml = '';
  let showReportForm = true;

  if (!todaySchedule) {
    scheduleDetailsHtml = `<p style="color: #666; font-style: italic;">Brak zaimportowanego grafiku na ten dzień.</p>`;
  } else if (todaySchedule.statusType === 'off') {
    scheduleDetailsHtml = `<h4 style="color: #6c757d; margin: 0;">Dzisiaj masz zaplanowane: <strong>WOLNE (W)</strong></h4>`;
    showReportForm = false;
  } else if (todaySchedule.statusType === 'sick') {
    scheduleDetailsHtml = `<h4 style="color: #dc3545; margin: 0;">Dzisiaj przebywasz na: <strong>CHOROBOWYM (L4)</strong></h4>`;
    showReportForm = false;
  } else {
    scheduleDetailsHtml = `
      <h4 style="margin-top: 0; color: #28a745;">Dzisiejszy plan pracy z grafiku:</h4>
      <p><strong>Zaplanowane drogerie:</strong> ${todaySchedule.stores.map(s => `[Sklep nr ${s}]`).join(', ')}</p>
      <p><strong>Planowane godziny pracy:</strong> ${todaySchedule.hours}</p>
    `;
  }

  scheduleCard.innerHTML = scheduleDetailsHtml;
  container.appendChild(scheduleCard);

  if (showReportForm && todaySchedule) {
    renderReportForm(container);
  }
}

function renderReportForm(container: HTMLElement) {
  const formCard = document.createElement('div');
  formCard.className = 'card';
  
  const reportKey = `${state.selectedEmployee}:${state.selectedDate}`;
  const existingReport = state.reports[reportKey];

  if (existingReport) {
    formCard.innerHTML = `
      <h3 style="color: green;">✓ Raport na dzień ${state.selectedDate} został wysłany</h3>
      <p>Raport jest zapisany w bazie danych Supabase. Jeśli chcesz wprowadzić korektę, możesz go usunąć z bazy i utworzyć na nowo.</p>
      <button class="btn-danger" id="btnDeleteReport">Usuń raport z bazy</button>
    `;
    container.appendChild(formCard);

    formCard.querySelector('#btnDeleteReport')?.addEventListener('click', async () => {
      if (confirm("Czy na pewno chcesz usunąć ten raport z bazy danych Supabase?")) {
        try {
          const { error } = await supabase
            .from('daily_reports')
            .delete()
            .eq('id', existingReport.id);

          if (error) throw error;

          activeDraftReport = null;
          showAlert("Raport został pomyślnie usunięty z bazy danych.");
          await fetchDataFromSupabase();
          render();
        } catch (err) {
          showAlert(`Nie udało się usunąć raportu: ${(err as Error).message}`, 'danger');
        }
      }
    });
    return;
  }

  // Budowa formularza raportu z domyślnym autouzupełnieniem z grafiku
  if (!activeDraftReport || activeDraftReport.user_id !== state.selectedEmployee || activeDraftReport.date !== state.selectedDate) {
    const todaySchedule = state.schedules.find(s => s.employee === state.selectedEmployee && s.date === state.selectedDate);
    
    let initialVisits: VisitItem[] = [];
    
    // Jeśli pracownik ma zaplanowaną pracę w grafiku, automatycznie pre-populujemy wizyty
    if (todaySchedule && todaySchedule.statusType === 'work') {
      const parsedTimes = parseHours(todaySchedule.hours);
      initialVisits = todaySchedule.stores.map(storeNum => ({
        id: Math.random().toString(36).substring(2, 9),
        store_number: storeNum,
        start_time: parsedTimes.start,
        end_time: parsedTimes.end,
        events: []
      }));
    }

    activeDraftReport = {
      id: '',
      user_id: state.selectedEmployee,
      date: state.selectedDate,
      total_km: 0,
      visits: initialVisits
    };
  }

  let visitsFormHtml = '';
  activeDraftReport.visits.forEach((visit, vIdx) => {
    let eventsFormHtml = '';
    
    visit.events.forEach((event, eIdx) => {
      eventsFormHtml += `
        <div class="event-box">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <strong>Zdarzenie #${eIdx + 1}</strong>
            <button class="btn-danger" style="padding: 2px 6px; font-size: 0.8em;" onclick="window.removeEvent(${vIdx}, ${eIdx})">Usuń</button>
          </div>
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px;">
            <div class="form-group">
              <label>Typ:</label>
              <select onchange="window.updateEventField(${vIdx}, ${eIdx}, 'type', this.value)">
                <option value="ujecie" ${event.type === 'ujecie' ? 'selected' : ''}>Ujęcie</option>
                <option value="udaremnienie" ${event.type === 'udaremnienie' ? 'selected' : ''}>Udaremnienie</option>
                <option value="wykrycie" ${event.type === 'wykrycie' ? 'selected' : ''}>Wykrycie</option>
              </select>
            </div>
            <div class="form-group">
              <label>ID AMODIT:</label>
              <input type="text" value="${event.amodit_id}" placeholder="np. AM-2023-10-001" oninput="window.updateEventField(${vIdx}, ${eIdx}, 'amodit_id', this.value)" />
            </div>
            <div class="form-group">
              <label>Kwota (PLN):</label>
              <input type="number" step="0.01" value="${event.amount}" oninput="window.updateEventField(${vIdx}, ${eIdx}, 'amount', this.value)" />
            </div>
          </div>
        </div>
      `;
    });

    visitsFormHtml += `
      <div class="visit-box">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
          <h4 style="margin: 0; color: #007bff;">Sklep / Wizyta #${vIdx + 1}</h4>
          <button class="btn-danger" style="padding: 4px 8px;" onclick="window.removeVisit(${vIdx})">Usuń sklep</button>
        </div>
        
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin-bottom: 15px;">
          <div class="form-group">
            <label>Numer drogerii:</label>
            <input type="text" value="${visit.store_number}" placeholder="np. 1410" oninput="window.updateVisitField(${vIdx}, 'store_number', this.value)" />
          </div>
          <div class="form-group">
            <label>Godzina rozpoczęcia:</label>
            <input type="time" value="${visit.start_time}" oninput="window.updateVisitField(${vIdx}, 'start_time', this.value)" />
          </div>
          <div class="form-group">
            <label>Godzina zakończenia:</label>
            <input type="time" value="${visit.end_time}" oninput="window.updateVisitField(${vIdx}, 'end_time', this.value)" />
          </div>
        </div>

        <div style="background: #fdfdfd; padding: 10px; border-radius: 4px; margin-top: 10px;">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span style="font-weight: bold;">Zdarzenia w tym sklepie:</span>
            <button type="button" style="background-color: #17a2b8;" onclick="window.addEvent(${vIdx})">+ Dodaj zdarzenie</button>
          </div>
          ${eventsFormHtml}
        </div>
      </div>
    `;
  });

  formCard.innerHTML = `
    <h3>Uzupełnij raport dzienny za dzień: ${state.selectedDate}</h3>
    
    <div class="form-group">
      <label>Suma przejechanych kilometrów (km):</label>
      <input type="number" step="0.1" id="totalKmInput" value="${activeDraftReport.total_km}" style="max-width: 200px;" />
    </div>

    <div style="margin-top: 20px;">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px;">
        <h3>Odwiedzone drogerie (Wizyty)</h3>
        <button type="button" style="background-color: #28a745;" onclick="window.addVisit()">+ Dodaj kolejny sklep</button>
      </div>
      
      ${visitsFormHtml === '' ? '<p style="font-style: italic; color: #888; text-align: center; padding: 20px; border: 1px dashed #ccc; border-radius: 4px;">Nie dodano jeszcze żadnego sklepu. Kliknij przycisk powyżej, aby dodać wizytę.</p>' : visitsFormHtml}
    </div>

    <div style="margin-top: 30px; display: flex; justify-content: flex-end; gap: 10px;">
      <button id="btnSubmitReport" style="background-color: #28a745; font-size: 1.1em; font-weight: bold; padding: 10px 20px;">Wyślij raport do bazy Supabase</button>
    </div>
  `;

  container.appendChild(formCard);

  (window as any).addVisit = () => {
    activeDraftReport?.visits.push({
      id: '',
      store_number: '',
      start_time: '08:00',
      end_time: '16:00',
      events: []
    });
    saveKmInput();
    render();
  };

  (window as any).removeVisit = (index: number) => {
    activeDraftReport?.visits.splice(index, 1);
    saveKmInput();
    render();
  };

  (window as any).updateVisitField = (index: number, field: keyof VisitItem, value: string) => {
    if (activeDraftReport && activeDraftReport.visits[index]) {
      (activeDraftReport.visits[index] as any)[field] = value;
    }
  };

  (window as any).addEvent = (visitIndex: number) => {
    activeDraftReport?.visits[visitIndex].events.push({
      id: '',
      type: 'ujecie',
      amodit_id: '',
      amount: 0
    });
    saveKmInput();
    render();
  };

  (window as any).removeEvent = (visitIndex: number, eventIndex: number) => {
    activeDraftReport?.visits[visitIndex].events.splice(eventIndex, 1);
    saveKmInput();
    render();
  };

  (window as any).updateEventField = (visitIndex: number, eventIndex: number, field: keyof EventItem, value: string) => {
    if (activeDraftReport && activeDraftReport.visits[visitIndex]?.events[eventIndex]) {
      const event = activeDraftReport.visits[visitIndex].events[eventIndex];
      if (field === 'amount') {
        event.amount = parseFloat(value) || 0;
      } else {
        (event as any)[field] = value;
      }
    }
  };

  const saveKmInput = () => {
    const kmInput = document.getElementById('totalKmInput') as HTMLInputElement;
    if (kmInput && activeDraftReport) {
      activeDraftReport.total_km = parseFloat(kmInput.value) || 0;
    }
  };

  document.getElementById('btnSubmitReport')?.addEventListener('click', async () => {
    saveKmInput();
    if (!activeDraftReport) return;

    if (activeDraftReport.visits.length === 0) {
      alert("Dodaj przynajmniej jeden sklep, w którym pracowałeś.");
      return;
    }

    const hasEmptyStores = activeDraftReport.visits.some(v => !v.store_number.trim());
    if (hasEmptyStores) {
      alert("Uzupełnij numery drogerii.");
      return;
    }

    showAlert("Wysyłanie raportu do bazy Supabase...");

    try {
      const { data: reportData, error: reportError } = await supabase
        .from('daily_reports')
        .insert({
          employee_name: activeDraftReport.user_id,
          date: activeDraftReport.date,
          total_km: activeDraftReport.total_km
        })
        .select()
        .single();

      if (reportError) throw reportError;
      const reportId = reportData.id;

      for (const visit of activeDraftReport.visits) {
        const { data: visitData, error: visitError } = await supabase
          .from('visits')
          .insert({
            report_id: reportId,
            store_number: visit.store_number,
            start_time: visit.start_time,
            end_time: visit.end_time
          })
          .select()
          .single();

        if (visitError) throw visitError;
        const visitId = visitData.id;

        if (visit.events.length > 0) {
          const eventsToInsert = visit.events.map(e => ({
            visit_id: visitId,
            type: e.type,
            amodit_id: e.amodit_id || null,
            amount: e.amount
          }));

          const { error: eventsError } = await supabase
            .from('events')
            .insert(eventsToInsert);

          if (eventsError) throw eventsError;
        }
      }

      activeDraftReport = null;
      showAlert("Raport został pomyślnie wysłany i zapisany w bazie danych Supabase!");
      await fetchDataFromSupabase();
      render();

    } catch (err) {
      console.error("Błąd podczas zapisu raportu:", err);
      showAlert(`Błąd zapisu raportu: ${(err as Error).message}`, 'danger');
    }
  });
}

// --- IMPORT EXCELA (LIDER) ---

function handleExcelUpload(event: Event): void {
  const target = event.target as HTMLInputElement;
  if (!target.files || target.files.length === 0) return;

  const file = target.files[0];
  showAlert(`Przetwarzanie pliku: ${file.name}...`);

  const reader = new FileReader();
  reader.onload = async (e: ProgressEvent<FileReader>) => {
    try {
      const data = new Uint8Array(e.target?.result as ArrayBuffer);
      const workbook = XLSX.read(data, { type: 'array' });
      
      const sheetNames = workbook.SheetNames;
      if (!sheetNames || sheetNames.length === 0) {
        throw new Error('Plik Excel nie zawiera żadnych arkuszy.');
      }

      const latestSheetName = sheetNames[sheetNames.length - 1];
      const worksheet = workbook.Sheets[latestSheetName];
      const rawRows = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1 });
      
      const parsedSchedules = parseExcelSchedule(rawRows);
      
      if (parsedSchedules.length > 0) {
        showAlert("Zapisywanie grafiku w bazie danych Supabase...");

        const schedulesToInsert = parsedSchedules.map(item => ({
          employee_name: item.employee,
          date: item.date,
          stores: item.stores,
          hours: item.hours,
          status_type: item.statusType
        }));

        const uniqueDates = Array.from(new Set(parsedSchedules.map(s => s.date)));
        for (const uDate of uniqueDates) {
          await supabase.from('schedules').delete().eq('date', uDate);
        }

        const { error: insertError } = await supabase
          .from('schedules')
          .insert(schedulesToInsert);

        if (insertError) throw insertError;

        state.selectedEmployee = parsedSchedules[0].employee;
        showAlert(`Pomyślnie zaimportowano grafik do Supabase (${parsedSchedules.length} rekordów)!`);
        await fetchDataFromSupabase();
        render();
      } else {
        throw new Error('Nie znaleziono poprawnych rekordów w pliku Excel.');
      }
    } catch (error) {
      showAlert(`Błąd importu: ${(error as Error).message}`, 'danger');
    }
  };
  reader.readAsArrayBuffer(file);
}

function parseExcelSchedule(rows: any[][]): DailyScheduleRecord[] {
  const records: DailyScheduleRecord[] = [];
  let headerRowIndex = -1;
  let dayCols: { colIdx: number; day: number }[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const days: { colIdx: number; day: number }[] = [];
    for (let j = 0; j < row.length; j++) {
      const val = parseInt(row[j], 10);
      if (!isNaN(val) && val >= 1 && val <= 31) {
        days.push({ colIdx: j, day: val });
      }
    }
    if (days.length >= 15) {
      headerRowIndex = i;
      dayCols = days;
      break;
    }
  }

  if (headerRowIndex === -1) {
    throw new Error('Nie znaleziono nagłówka z dniami miesiąca (1-31).');
  }

  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');

  for (let i = headerRowIndex + 1; i < rows.length; i++) {
    const row = rows[i];
    const firstDayCol = dayCols[0].colIdx;
    let empName = '';

    for (let j = 0; j < firstDayCol; j++) {
      if (row[j] && String(row[j]).trim().length > 0) {
        empName = String(row[j]).trim();
        break;
      }
    }

    if (!empName || !isRealEmployeeName(empName)) {
      continue;
    }

    for (const dayCol of dayCols) {
      const rawVal = row[dayCol.colIdx];
      const val = rawVal !== undefined && rawVal !== null ? String(rawVal).trim() : '';
      
      const formattedDate = `${year}-${month}-${String(dayCol.day).padStart(2, '0')}`;
      const record: DailyScheduleRecord = {
        employee: empName,
        date: formattedDate,
        stores: [],
        hours: null,
        statusType: 'empty'
      };

      if (val) {
        const upper = val.toUpperCase();
        if (upper === 'W') {
          record.statusType = 'off';
        } else if (upper === 'L4' || upper === 'CHOROBOWE' || upper === 'CH') {
          record.statusType = 'sick';
        } else {
          const match = val.match(/^([\d/]+)\s+([\s\S]+)$/);
          if (match) {
            record.stores = match[1].split('/').map(s => s.trim());
            record.hours = match[2].replace(/\n/g, ' ').trim();
            record.statusType = 'work';
          } else {
            record.statusType = 'work';
            record.hours = val.replace(/\n/g, ' ');
          }
        }
      }
      records.push(record);
    }
  }

  return records;
}

// --- OBSŁUGA AUTORYZACJI (SUPABASE AUTH) ---

const authView = document.getElementById('authView') as HTMLDivElement;
const btnAuthSubmit = document.getElementById('btnAuthSubmit') as HTMLButtonElement;
const authEmail = document.getElementById('authEmail') as HTMLInputElement;
const authPassword = document.getElementById('authPassword') as HTMLInputElement;

const userHeaderInfo = document.getElementById('userHeaderInfo') as HTMLDivElement;
const loggedUserName = document.getElementById('loggedUserName') as HTMLSpanElement;
const loggedUserRole = document.getElementById('loggedUserRole') as HTMLSpanElement;
const btnLogout = document.getElementById('btnLogout') as HTMLAnchorElement;
const roleSelectorContainer = document.getElementById('roleSelectorContainer') as HTMLDivElement;


// Obsługa wysłania formularza (Wyłącznie Logowanie)
btnAuthSubmit.addEventListener('click', async () => {
  const email = authEmail.value.trim();
  const password = authPassword.value.trim();

  if (!email || !password) {
    alert('Podaj e-mail oraz hasło.');
    return;
  }

  try {
    // Logowanie bezpośrednio w Supabase Auth
    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({ email, password });
    if (authError) throw authError;

    if (authData.user) {
      await checkUserSession();
    }
  } catch (error) {
    alert(`Błąd logowania: ${(error as Error).message}`);
  }
});

// Obsługa wylogowania
btnLogout.addEventListener('click', async (e) => {
  e.preventDefault();
  await supabase.auth.signOut();
  state.currentUser = null;
  saveState();
  location.reload(); // Najprostszy sposób na pełny reset stanu UI
});

// Sprawdzanie aktywnej sesji przy starcie aplikacji
async function checkUserSession() {
  const { data: { session } } = await supabase.auth.getSession();
  
  if (session && session.user) {
    // Pobranie profilu użytkownika z tabeli public.profiles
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

      // Automatycznie ustawiamy rolę i wybranego pracownika na zalogowanego
      state.currentRole = profile.role as 'pracownik' | 'lider';
      state.selectedEmployee = profile.full_name;
      saveState();

      // Dostosowanie widoczności elementów UI
      authView.style.display = 'none';
      const mainContent = document.getElementById('mainContent') as HTMLElement;
      mainContent.style.display = 'block';

      // Nagłówek
      userHeaderInfo.style.display = 'block';
      loggedUserName.textContent = profile.full_name;
      loggedUserRole.textContent = profile.role === 'lider' ? 'Lider / Admin' : 'Pracownik';

      // Lider ma dostęp do przełącznika ról, Pracownik nie (wymuszenie bezpieczeństwa na UI)
      if (profile.role === 'lider') {
        roleSelectorContainer.style.display = 'flex';
      } else {
        roleSelectorContainer.style.display = 'none';
      }

      await fetchDataFromSupabase();
      render();
    }
  } else {
    // Brak sesji – wyświetlamy tylko panel logowania
    authView.style.display = 'block';
    const mainContent = document.getElementById('mainContent') as HTMLElement;
    mainContent.style.display = 'none';
    userHeaderInfo.style.display = 'none';
    roleSelectorContainer.style.display = 'none';
  }
}