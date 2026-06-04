import { supabase } from '../supabaseClient';
import { state, activeDraftReport, setActiveDraftReport, appCallbacks } from '../state';
import { parseHours, showAlert } from '../utils';
import type { VisitItem, EventItem } from '../types';

export function renderPracownikView(container: HTMLElement) {
  const profileCard = document.createElement('div');
  profileCard.className = 'card';
  profileCard.innerHTML = `
    <div style="display: flex; justify-content: space-between; flex-wrap: wrap; gap: 10px; align-items: center;">
      <div>
        <h3 style="margin: 0; font-size: 1.05em;">Pracownik: ${state.currentUser ? state.currentUser.fullName : ''}</h3>
      </div>
      <div style="display: flex; gap: 8px; align-items: center;">
        <input type="date" id="pracownikDateSelect" value="${state.selectedDate}" style="width: auto; min-height: 36px; padding: 4px 8px; font-size: 0.9em;" />
      </div>
    </div>
  `;
  container.appendChild(profileCard);

  const dateSelect = profileCard.querySelector('#pracownikDateSelect') as HTMLInputElement;
  dateSelect.addEventListener('change', async (e) => {
    state.selectedDate = (e.target as HTMLInputElement).value;
    setActiveDraftReport(null);
    await appCallbacks.fetchData();
    appCallbacks.render();
  });

  const scheduleCard = document.createElement('div');
  scheduleCard.className = 'card';
  
  const todaySchedule = state.schedules.find(s => s.employee === state.selectedEmployee && s.date === state.selectedDate);
  
  let scheduleDetailsHtml = '';
  let showReportForm = true;

  if (!todaySchedule) {
    scheduleDetailsHtml = `<p style="color: var(--text-muted); font-style: italic; margin: 0;">Brak zaimportowanego grafiku na ten dzień.</p>`;
  } else if (todaySchedule.statusType === 'off') {
    scheduleDetailsHtml = `<h4 style="color: var(--text-muted); margin: 0;">Dzisiaj masz zaplanowane: <strong>WOLNE (W)</strong></h4>`;
    showReportForm = false;
  } else if (todaySchedule.statusType === 'sick') {
    scheduleDetailsHtml = `<h4 style="color: var(--danger); margin: 0;">Dzisiaj przebywasz na: <strong>CHOROBOWYM (L4)</strong></h4>`;
    showReportForm = false;
  } else {
    scheduleDetailsHtml = `
      <h4 style="margin-top: 0; color: var(--success); font-size: 1em;">Dzisiejszy plan pracy z grafiku:</h4>
      <p style="margin: 6px 0; font-size: 0.95em;"><strong>Drogerie:</strong> ${todaySchedule.stores.map(s => `[Sklep nr ${s}]`).join(', ')}</p>
      <p style="margin: 6px 0; font-size: 0.95em;"><strong>Godziny pracy:</strong> ${todaySchedule.hours}</p>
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
      <h3 style="color: var(--success); display: flex; align-items: center; gap: 8px;">
        <svg width="20" height="20" fill="currentColor" viewBox="0 0 24 24"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>
        Raport dzienny wysłany
      </h3>
      <p style="font-size: 0.95em; color: var(--text-muted);">Raport jest zapisany w bazie danych Supabase.</p>
      <button class="btn-danger" id="btnDeleteReport" style="margin-top: 10px;">Usuń raport i uzupełnij na nowo</button>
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
          await appCallbacks.fetchData();
          appCallbacks.render();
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
            <strong style="font-size: 0.9em; color: var(--primary);">Zdarzenie #${eIdx + 1}</strong>
            <button class="btn-danger" style="min-height: 28px; width: auto; padding: 4px 10px; font-size: 0.8em;" onclick="window.removeEvent(${vIdx}, ${eIdx})">Usuń</button>
          </div>
          <div style="display: flex; flex-direction: column; gap: 10px;">
            <div class="form-group" style="margin-bottom: 0;">
              <label>Typ:</label>
              <select onchange="window.updateEventField(${vIdx}, ${eIdx}, 'type', this.value)">
                <option value="ujecie" ${event.type === 'ujecie' ? 'selected' : ''}>Ujęcie</option>
                <option value="udaremnienie" ${event.type === 'udaremnienie' ? 'selected' : ''}>Udaremnienie</option>
                <option value="wykrycie" ${event.type === 'wykrycie' ? 'selected' : ''}>Wykrycie</option>
              </select>
            </div>
            <div class="form-group" style="margin-bottom: 0;">
              <label>ID AMODIT:</label>
              <input type="text" value="${event.amodit_id}" placeholder="np. AM-2023-10-001" oninput="window.updateEventField(${vIdx}, ${eIdx}, 'amodit_id', this.value)" />
            </div>
            <div class="form-group" style="margin-bottom: 0;">
              <label>Kwota (PLN):</label>
              <input type="number" step="0.01" value="${event.amount}" inputmode="decimal" placeholder="0.00" oninput="window.updateEventField(${vIdx}, ${eIdx}, 'amount', this.value)" />
            </div>
          </div>
        </div>
      `;
    });

    visitsFormHtml += `
      <div class="visit-box">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
          <h4 style="margin: 0; font-size: 1em; color: var(--primary);">Drogeria nr ${visit.store_number || '...'}</h4>
          <button class="btn-danger" style="min-height: 32px; width: auto; padding: 4px 10px; font-size: 0.85em;" onclick="window.removeVisit(${vIdx})">Usuń sklep</button>
        </div>
        
        <div style="display: flex; flex-direction: column; gap: 10px; margin-bottom: 12px;">
          <div class="form-group" style="margin-bottom: 0;">
            <label>Numer drogerii:</label>
            <input type="text" value="${visit.store_number}" placeholder="np. 1410" oninput="window.updateVisitField(${vIdx}, 'store_number', this.value)" />
          </div>
          <div class="form-group" style="margin-bottom: 0;">
            <label>Godzina rozpoczęcia:</label>
            <input type="time" value="${visit.start_time}" oninput="window.updateVisitField(${vIdx}, 'start_time', this.value)" />
          </div>
          <div class="form-group" style="margin-bottom: 0;">
            <label>Godzina zakończenia:</label>
            <input type="time" value="${visit.end_time}" oninput="window.updateVisitField(${vIdx}, 'end_time', this.value)" />
          </div>
        </div>

        <div style="background: #1c1c1e; padding: 12px; border-radius: 8px; margin-top: 10px; border: 1px solid var(--border-color);">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; flex-wrap: wrap; gap: 10px;">
            <span style="font-weight: bold; font-size: 0.9em;">Wpisy zdarzeń w sklepie:</span>
            <button type="button" style="min-height: 32px; width: auto; padding: 4px 10px; font-size: 0.85em; background-color: var(--secondary);" onclick="window.addEvent(${vIdx})">+ Dodaj zdarzenie</button>
          </div>
          ${eventsFormHtml}
        </div>
      </div>
    `;
  });

  formCard.innerHTML = `
    <h3>Wypełnij raport dzienny</h3>
    
    <div class="form-group">
      <label>Suma kilometrów (km):</label>
      <input type="number" step="0.1" id="totalKmInput" inputmode="decimal" value="${activeDraftReport!.total_km}" style="max-width: 150px;" />
    </div>

    <div style="margin-top: 20px;">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; flex-wrap: wrap; gap: 10px;">
        <h3 style="margin: 0;">Drogerie w tym dniu</h3>
        <button type="button" style="min-height: 36px; width: auto; padding: 6px 12px; font-size: 0.9em; background-color: var(--success);" onclick="window.addVisit()">+ Dodaj kolejny sklep</button>
      </div>
      
      ${visitsFormHtml === '' ? '<p style="font-style: italic; color: var(--text-muted); text-align: center; padding: 20px; border: 1px dashed var(--border-color); border-radius: 8px; margin: 0;">Brak dodanych sklepów. Kliknij przycisk powyżej, aby dodać wizytę.</p>' : visitsFormHtml}
    </div>

    <div style="margin-top: 30px;">
      <button id="btnSubmitReport" style="background-color: var(--primary); font-size: 1.05em; width: 100%;">Wyślij raport do bazy</button>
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
    appCallbacks.render();
  };

  (window as any).removeVisit = (index: number) => {
    activeDraftReport?.visits.splice(index, 1);
    saveKmInput();
    appCallbacks.render();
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
    appCallbacks.render();
  };

  (window as any).removeEvent = (visitIndex: number, eventIndex: number) => {
    activeDraftReport?.visits[visitIndex].events.splice(eventIndex, 1);
    saveKmInput();
    appCallbacks.render();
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

    showAlert("Wysyłanie raportu...");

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
      showAlert("Raport został pomyślnie wysłany!");
      await appCallbacks.fetchData();
      appCallbacks.render();

    } catch (err) {
      console.error("Błąd podczas zapisu raportu:", err);
      showAlert(`Błąd zapisu raportu: ${(err as Error).message}`, 'danger');
    }
  });
}