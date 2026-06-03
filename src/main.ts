import * as XLSX from 'xlsx';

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
  user_id: string; // Tożsamość pracownika (Nazwisko i Imię)
  date: string;    // Format YYYY-MM-DD
  total_km: number;
  visits: VisitItem[];
}

// --- STAN APLIKACJI (LOCALSTORAGE) ---

interface AppState {
  currentRole: 'pracownik' | 'lider';
  selectedEmployee: string;
  selectedDate: string;
  schedules: DailyScheduleRecord[];
  reports: Record<string, DailyReport>;
}

let state: AppState = {
  currentRole: 'pracownik',
  selectedEmployee: '',
  selectedDate: getTodayDateString(),
  schedules: [],
  reports: {}
};

let activeDraftReport: DailyReport | null = null;

// --- INICJALIZACJA ---

loadState();
initRoleSelectors();
render();

// --- FUNKCJE POMOCNICZE ---

function getTodayDateString(): string {
  const d = new Date();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

function saveState() {
  localStorage.setItem('raporty_app_state', JSON.stringify(state));
}

function loadState() {
  const saved = localStorage.getItem('raporty_app_state');
  if (saved) {
    try {
      state = JSON.parse(saved);
      if (!state.selectedDate) {
        state.selectedDate = getTodayDateString();
      }
    } catch (e) {
      console.error("Błąd podczas odczytu stanu", e);
    }
  }
}

function initRoleSelectors() {
  const btnPracownik = document.getElementById('btnRolePracownik') as HTMLButtonElement;
  const btnLider = document.getElementById('btnRoleLider') as HTMLButtonElement;

  btnPracownik.addEventListener('click', () => {
    state.currentRole = 'pracownik';
    btnPracownik.className = 'role-btn active';
    btnLider.className = 'role-btn inactive';
    saveState();
    render();
  });

  btnLider.addEventListener('click', () => {
    state.currentRole = 'lider';
    btnLider.className = 'role-btn active';
    btnPracownik.className = 'role-btn inactive';
    saveState();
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

// Heurystyka odróżniająca pracownika od wierszy z legendą sklepów na dole tabeli
function isRealEmployeeName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return false;

  // Filtrowanie wpisów zaczynających się od numerów (np. "830 - Łęczyca")
  if (/^\d+/.test(trimmed)) return false;

  // Filtrowanie wpisów zawierających słowo ulica ("ul.")
  if (trimmed.toLowerCase().includes('ul.')) return false;

  // Filtrowanie myślników (chyba że to nazwisko dwuczłonowe, wtedy nie ma cyfr w nazwie)
  if (trimmed.includes('-') && /\d/.test(trimmed)) return false;

  return true;
}

// --- GENEROWANIE WIDOKÓW (RENDER) ---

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

// --- WIDOK: LIDER ---

function renderLiderView(container: HTMLElement) {
  const importCard = document.createElement('div');
  importCard.className = 'card';
  importCard.innerHTML = `
    <h3>Panel Lidera: Import nowego grafiku pracy</h3>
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
  
  // Lista unikalnych pracowników (przefiltrowana przy imporcie)
  const employees = Array.from(new Set(state.schedules.map(s => s.employee)));
  
  let employeesRowsHtml = '';
  if (employees.length === 0) {
    employeesRowsHtml = `<tr><td colspan="4" style="text-align:center; color: #888;">Brak danych o grafikach. Wgraj plik Excel powyżej.</td></tr>`;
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
      
      // Krok 3: Określenie statusu na podstawie planu dnia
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
          <th>Planowany grafik na ten dzień</th>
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
  dateSelect.addEventListener('change', (e) => {
    state.selectedDate = (e.target as HTMLInputElement).value;
    saveState();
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
}

// --- WIDOK: PRACOWNIK ---

function renderPracownikView(container: HTMLElement) {
  const employees = Array.from(new Set(state.schedules.map(s => s.employee)));
  
  if (employees.length > 0 && !state.selectedEmployee) {
    state.selectedEmployee = employees[0];
  }

  let employeeSelectorHtml = '';
  if (employees.length > 0) {
    employeeSelectorHtml = `
      <div class="form-group" style="margin-bottom: 15px; display: flex; align-items: center; gap: 10px;">
        <label style="white-space: nowrap; margin-bottom: 0;"><strong>Kim jesteś (Test):</strong></label>
        <select id="employeeSelect" style="width: auto;">
          ${employees.map(emp => `<option value="${emp}" ${state.selectedEmployee === emp ? 'selected' : ''}>${emp}</option>`).join('')}
        </select>
      </div>
    `;
  }

  const profileCard = document.createElement('div');
  profileCard.className = 'card';
  profileCard.innerHTML = `
    <div style="display: flex; justify-content: space-between; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 15px;">
      <h3>Karta Pracy Pracownika</h3>
      <div style="display: flex; gap: 10px; align-items: center;">
        <label style="font-weight: bold;">Wybierz dzień:</label>
        <input type="date" id="pracownikDateSelect" value="${state.selectedDate}" style="width: auto; padding: 5px;" />
      </div>
    </div>
    ${employeeSelectorHtml}
  `;
  container.appendChild(profileCard);

  const dateSelect = profileCard.querySelector('#pracownikDateSelect') as HTMLInputElement;
  dateSelect.addEventListener('change', (e) => {
    state.selectedDate = (e.target as HTMLInputElement).value;
    activeDraftReport = null;
    saveState();
    render();
  });

  const empSelect = profileCard.querySelector('#employeeSelect') as HTMLSelectElement;
  if (empSelect) {
    empSelect.addEventListener('change', (e) => {
      state.selectedEmployee = (e.target as HTMLSelectElement).value;
      activeDraftReport = null;
      saveState();
      render();
    });
  }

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

// --- GENEROWANIE I OBSŁUGA DYNAMICZNEGO FORMULARZA RAPORTU ---

function renderReportForm(container: HTMLElement) {
  const formCard = document.createElement('div');
  formCard.className = 'card';
  
  const reportKey = `${state.selectedEmployee}:${state.selectedDate}`;
  const existingReport = state.reports[reportKey];

  if (existingReport) {
    formCard.innerHTML = `
      <h3 style="color: green;">✓ Raport na dzień ${state.selectedDate} został wysłany</h3>
      <p>Możesz go podglądnąć w panelu lidera. Jeśli chcesz wprowadzić korektę, możesz go usunąć i uzupełnić ponownie.</p>
      <button class="btn-danger" id="btnDeleteReport">Usuń i uzupełnij ponownie</button>
    `;
    container.appendChild(formCard);

    formCard.querySelector('#btnDeleteReport')?.addEventListener('click', () => {
      if (confirm("Czy na pewno chcesz usunąć wysłany raport i utworzyć go na nowo?")) {
        delete state.reports[reportKey];
        activeDraftReport = null;
        saveState();
        showAlert("Raport został usunięty. Możesz teraz wprowadzić nowe dane.");
        render();
      }
    });
    return;
  }

  if (!activeDraftReport || activeDraftReport.user_id !== state.selectedEmployee || activeDraftReport.date !== state.selectedDate) {
    activeDraftReport = {
      id: crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 11),
      user_id: state.selectedEmployee,
      date: state.selectedDate,
      total_km: 0,
      visits: []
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
            <button class="btn-danger" style="padding: 2px 6px; font-size: 0.8em;" onclick="window.removeEvent(${vIdx}, ${eIdx})">Usuń zdarzenie</button>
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
            <span style="font-weight: bold;">Zdarzenia (Ujęcia / Wykrycia) w tym sklepie:</span>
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
      
      ${visitsFormHtml === '' ? '<p style="font-style: italic; color: #888; text-align: center; padding: 20px; border: 1px dashed #ccc; border-radius: 4px;">Nie dodano jeszcze żadnego sklepu za ten dzień. Kliknij przycisk powyżej, aby dodać wizytę.</p>' : visitsFormHtml}
    </div>

    <div style="margin-top: 30px; display: flex; justify-content: flex-end; gap: 10px;">
      <button class="btn-secondary" id="btnSaveDraft">Zapisz wersję roboczą</button>
      <button id="btnSubmitReport" style="background-color: #28a745; font-size: 1.1em; font-weight: bold; padding: 10px 20px;">Wyślij raport do lidera</button>
    </div>
  `;

  container.appendChild(formCard);

  (window as any).addVisit = () => {
    activeDraftReport?.visits.push({
      id: Math.random().toString(36).substring(2, 9),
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
      id: Math.random().toString(36).substring(2, 9),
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

  document.getElementById('btnSaveDraft')?.addEventListener('click', () => {
    saveKmInput();
    showAlert("Zapisano wersję roboczą raportu.");
  });

  document.getElementById('btnSubmitReport')?.addEventListener('click', () => {
    saveKmInput();
    if (!activeDraftReport) return;

    if (activeDraftReport.visits.length === 0) {
      alert("Dodaj przynajmniej jeden sklep (wizytę), w którym pracowałeś.");
      return;
    }

    const hasEmptyStores = activeDraftReport.visits.some(v => !v.store_number.trim());
    if (hasEmptyStores) {
      alert("Uzupełnij numery drogerii we wszystkich dodanych wizytach.");
      return;
    }

    state.reports[reportKey] = { ...activeDraftReport };
    activeDraftReport = null;
    saveState();
    showAlert("Raport został pomyślnie wysłany do lidera!");
    render();
  });
}

// --- OBSŁUGA IMPORTU GRAFIKU EXCEL (LIDER) ---

function handleExcelUpload(event: Event): void {
  const target = event.target as HTMLInputElement;
  if (!target.files || target.files.length === 0) return;

  const file = target.files[0];
  showAlert(`Odczytywanie pliku: ${file.name}...`);

  const reader = new FileReader();
  reader.onload = (e: ProgressEvent<FileReader>) => {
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
        state.schedules = parsedSchedules;
        state.selectedEmployee = parsedSchedules[0].employee;
        saveState();
        showAlert(`Pomyślnie zaimportowano grafik z arkusza "${latestSheetName}". Liczba rekordów: ${parsedSchedules.length}`);
        render();
      } else {
        throw new Error('Nie udało się wyodrębnić żadnych danych z grafiku.');
      }
    } catch (error) {
      showAlert(`Błąd importu pliku: ${(error as Error).message}`, 'danger');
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

    // Krok 2: Sprawdzenie, czy wykryty ciąg znaków to rzeczywisty pracownik, a nie legenda/informacje o sklepach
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