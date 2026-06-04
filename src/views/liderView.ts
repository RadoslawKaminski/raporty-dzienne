import { supabase, supabaseNoSession } from '../supabaseClient';
import { state, lastCreatedUserInfo, setLastCreatedUserInfo, appCallbacks } from '../state';
import { isRealEmployeeName } from '../utils';

export function renderLiderView(container: HTMLElement) {
  const importCard = document.createElement('div');
  importCard.className = 'card';
  importCard.innerHTML = `
    <h3>Panel Lidera: Import grafiku</h3>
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
    employeesRowsHtml = `<tr><td colspan="4" style="text-align:center; color: var(--text-muted); padding: 20px;">Brak danych o grafikach. Wgraj plik Excel powyżej.</td></tr>`;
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
        statusText = `<span style="color: var(--success); font-weight: bold;">Wysłano</span>`;
      } else {
        if (isWorkingDay) {
          statusText = `<span style="color: var(--danger); font-weight: bold;">Brak raportu</span>`;
        } else {
          statusText = `<span style="color: var(--text-muted);">Nie dotyczy</span>`;
        }
      }

      const actionBtn = hasReport 
        ? `<button style="min-height: 36px; padding: 6px 12px; font-size: 0.85em;" onclick="window.viewReportDetails('${emp}')">Podgląd</button>` 
        : `-`;

      employeesRowsHtml += `
        <tr>
          <td><strong>${emp}</strong></td>
          <td>${scheduleInfo}</td>
          <td>${statusText}</td>
          <td style="text-align: center;">${actionBtn}</td>
        </tr>
      `;
    });
  }

  monitoringCard.innerHTML = `
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px; flex-wrap: wrap; gap: 10px;">
      <h3 style="margin: 0;">Podgląd zespołu</h3>
      <div style="display: flex; gap: 8px; align-items: center;">
        <input type="date" id="liderDateSelect" value="${state.selectedDate}" style="width: auto; min-height: 36px; padding: 4px 8px; font-size: 0.9em;" />
      </div>
    </div>
    
    <div class="table-wrapper">
      <table>
        <thead>
          <tr>
            <th>Pracownik</th>
            <th>Planowany grafik</th>
            <th>Status</th>
            <th style="text-align: center;">Raport</th>
          </tr>
        </thead>
        <tbody>
          ${employeesRowsHtml}
        </tbody>
      </table>
    </div>

    <div id="reportDetailsContainer" style="margin-top: 20px; border-top: 2px dashed var(--border-color); padding-top: 20px; display: none;"></div>
  `;

  container.appendChild(monitoringCard);

  const dateSelect = monitoringCard.querySelector('#liderDateSelect') as HTMLInputElement;
  dateSelect.addEventListener('change', async (e) => {
    state.selectedDate = (e.target as HTMLInputElement).value;
    await appCallbacks.fetchData();
    appCallbacks.render();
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
        eventsHtml = `<p style="font-style: italic; color: var(--text-muted); margin-left: 15px; margin-top: 5px;">Brak wpisanych zdarzeń.</p>`;
      } else {
        v.events.forEach(ev => {
          eventsHtml += `
            <div style="background: #2c2c2e; padding: 10px; margin: 8px 0 8px 15px; border-radius: 6px; border-left: 3px solid var(--primary); font-size: 0.9em;">
              <strong>Typ:</strong> ${ev.type.toUpperCase()} | 
              <strong>AMODIT:</strong> ${ev.amodit_id || 'Brak'} | 
              <strong>Kwota:</strong> ${ev.amount.toFixed(2)} zł
            </div>
          `;
        });
      }

      visitsHtml += `
        <div style="border: 1px solid var(--border-color); padding: 12px; margin-bottom: 12px; border-radius: 8px; background: #1c1c1e;">
          <strong>Wizyta #${index + 1}:</strong> Drogeria nr <strong>${v.store_number}</strong> 
          w godzinach: <strong>${v.start_time} - ${v.end_time}</strong>
          <div style="margin-top: 8px;">
            <strong>Zdarzenia w sklepie:</strong>
            ${eventsHtml}
          </div>
        </div>
      `;
    });

    detailsContainer.style.display = 'block';
    detailsContainer.innerHTML = `
      <div style="background: #1c1c1e; border: 1px solid var(--primary); padding: 16px; border-radius: 10px;">
        <div style="display:flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
          <h4 style="margin: 0; color: var(--primary); font-size: 1.05em;">Raport: ${employeeName}</h4>
          <button class="btn-secondary" style="min-height: 32px; padding: 4px 10px; width: auto; font-size: 0.85em;" onclick="document.getElementById('reportDetailsContainer').style.display='none'">Zamknij</button>
        </div>
        <p style="margin: 0 0 12px 0; font-size: 0.95em;"><strong>Suma kilometrów:</strong> ${report.total_km} km</p>
        <h5 style="margin: 0 0 8px 0; font-size: 0.9em; color: var(--text-muted);">Sklepy:</h5>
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
    <h3>Zarządzanie zespołem</h3>
    <div style="display: flex; flex-direction: column; gap: 12px; margin-bottom: 15px;">
      <div class="form-group" style="margin-bottom: 0;">
        <label>Imię i Nazwisko:</label>
        <input type="text" id="newEmpFullName" placeholder="np. Jan Kowalski" />
      </div>
      <div class="form-group" style="margin-bottom: 0;">
        <label>Adres E-mail:</label>
        <input type="email" id="newEmpEmail" placeholder="np. jan.kowalski@firma.pl" />
      </div>
      <div class="form-group" style="margin-bottom: 0;">
        <label>Rola:</label>
        <select id="newEmpRole">
          <option value="pracownik">Pracownik</option>
          <option value="lider">Lider / Admin</option>
        </select>
      </div>
    </div>
    <button id="btnCreateEmployee" style="background-color: var(--success);">Utwórz konto pracownika</button>
    
    <div id="newAccountResult" style="display: ${resultStyle}; margin-top: 15px; padding: 15px; background: #2c2c2e; border-left: 4px solid var(--success); border-radius: 8px; font-size: 0.9em;">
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
          <strong style="color: var(--success);">Sukces! Konto zostało utworzone.</strong><br><br>
          Przekaż pracownikowi dane do pierwszego logowania:<br>
          <ul style="margin-top: 8px; padding-left: 20px; line-height: 1.4;">
            <li><strong>E-mail:</strong> ${email}</li>
            <li><strong>Hasło:</strong> <span style="font-family: monospace; background: #1c1c1e; padding: 2px 6px; border: 1px solid var(--border-color); border-radius: 4px; font-weight: bold;">${tempPassword}</span></li>
          </ul>
          <button class="btn-secondary" style="min-height: 32px; padding: 4px 10px; width: auto; font-size: 0.85em; margin-top: 8px;" onclick="window.clearNewAccountResult()">Zamknij powiadomienie</button>
        `);

        fullNameInput.value = '';
        emailInput.value = '';
        
        await appCallbacks.fetchData();
        appCallbacks.render();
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
  appCallbacks.render();
};