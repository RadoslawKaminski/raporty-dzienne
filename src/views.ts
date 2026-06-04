import { supabase, supabaseNoSession } from './supabaseClient';
import { state, activeDraftReport, lastCreatedUserInfo, setActiveDraftReport, setLastCreatedUserInfo } from './state';
import { isRealEmployeeName, parseHours, showAlert } from './utils';
import { fetchDataFromSupabase, render } from './main';
import type { VisitItem, EventItem } from './types';

export function renderLiderView(container: HTMLElement) {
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
  fileInput.addEventListener('change', (window as any).handleExcelUploadGlobal);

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

  const teamCard = document.createElement('div');
  teamCard.className = 'card';
  teamCard.style.marginTop = '20px';
  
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

  const btnCreateEmployee = teamCard.querySelector('#btnCreateEmployee') as HTMLButtonElement;
  btnCreateEmployee.addEventListener('click', async () => {
    const fullNameInput = teamCard.querySelector('#newEmpFullName') as HTMLInputElement;
    const emailInput = teamCard.querySelector('#newEmpEmail') as HTMLInputElement;
    const roleSelect = teamCard.querySelector('#newEmpRole') as HTMLSelectElement;

    const fullName = fullNameInput.value.trim();
    const email = emailInput.value.trim();
    const role = roleSelect.value as 'pracownik' | 'lider';

    if (!fullName || !email) {
      alert('Wypełnij wszystkie pola.');
      return;
    }

    if (!isRealEmployeeName(fullName)) {
      alert('Imię i Nazwisko musi składać się z dwóch wyrazów.');
      return;
    }

    const tempPassword = Math.random().toString(36).substring(2, 10);
    btnCreateEmployee.disabled = true;
    btnCreateEmployee.textContent = 'Tworzenie konta...';

    try {
      const { data: authData, error: authError } = await supabaseNoSession.auth.signUp({
        email,
        password: tempPassword
      });

      if (authError) throw authError;

      if (authData.user) {
        const { error: profileError } = await supabase
          .from('profiles')
          .insert({
            id: authData.user.id,
            full_name: fullName,
            role: role
          });

        if (profileError) throw profileError;

        setLastCreatedUserInfo(`
          <strong>Sukces! Konto pracownika zostało utworzone.</strong><br>
          Przekaż pracownikowi poniższe dane do pierwszego logowania:<br>
          <ul style="margin-top: 5px; padding-left: 20px;">
            <li><strong>Login (E-mail):</strong> ${email}</li>
            <li><strong>Hasło tymczasowe:</strong> <span style="font-family: monospace; background: #fff; padding: 2px 6px; border: 1px solid #ccc; border-radius: 3px; font-weight: bold;">${tempPassword}</span></li>
          </ul>
          <button class="btn-secondary" style="padding: 4px 8px; font-size: 0.85em; margin-top: 5px;" onclick="window.clearNewAccountResult()">Zamknij powiadomienie</button>
        `);

        fullNameInput.value = '';
        emailInput.value = '';
        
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

(window as any).clearNewAccountResult = () => {
  setLastCreatedUserInfo(null);
  render();
};

export function renderPracownikView(container: HTMLElement) {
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
    setActiveDraftReport(null);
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

export function renderReportForm(container: HTMLElement) {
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

          setActiveDraftReport(null);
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

  if (!activeDraftReport || activeDraftReport.user_id !== state.selectedEmployee || activeDraftReport.date !== state.selectedDate) {
    const todaySchedule = state.schedules.find(s => s.employee === state.selectedEmployee && s.date === state.selectedDate);
    let initialVisits: VisitItem[] = [];
    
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

    setActiveDraftReport({
      id: '',
      user_id: state.selectedEmployee,
      date: state.selectedDate,
      total_km: 0,
      visits: initialVisits
    });
  }

  let visitsFormHtml = '';
  activeDraftReport!.visits.forEach((visit, vIdx) => {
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
      <input type="number" step="0.1" id="totalKmInput" value="${activeDraftReport!.total_km}" style="max-width: 200px;" />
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

  const saveKmInput = () => {
    const kmInput = document.getElementById('totalKmInput') as HTMLInputElement;
    if (kmInput && activeDraftReport) {
      activeDraftReport.total_km = parseFloat(kmInput.value) || 0;
    }
  };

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

      setActiveDraftReport(null);
      showAlert("Raport został pomyślnie wysłany i zapisany w bazie danych Supabase!");
      await fetchDataFromSupabase();
      render();

    } catch (err) {
      console.error("Błąd podczas zapisu raportu:", err);
      showAlert(`Błąd zapisu raportu: ${(err as Error).message}`, 'danger');
    }
  });
}