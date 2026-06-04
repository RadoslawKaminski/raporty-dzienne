import * as XLSX from 'xlsx';
import { supabase } from './supabaseClient';
import { state } from './state';
import { isRealEmployeeName, showAlert } from './utils';
import { fetchDataFromSupabase, render } from './main';
import type { DailyScheduleRecord } from './types';

export function handleExcelUpload(event: Event): void {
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

// Rejestrujemy funkcję jako globalną do łatwego dostępu z poziomu views.ts
(window as any).handleExcelUploadGlobal = handleExcelUpload;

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