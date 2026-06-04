export function getTodayDateString(): string {
  const d = new Date();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

export function showAlert(message: string, type: 'success' | 'danger' = 'success') {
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

export function isRealEmployeeName(name: string): boolean {
  const trimmed = name.trim();
  const regex = /^[a-zA-ZąęćłńóśźżĄĘĆŁŃÓŚŹŻ]+\s+[a-zA-ZąęćłńóśźżĄĘĆŁŃÓŚŹŻ]+$/;
  return regex.test(trimmed);
}

export function parseHours(hoursStr: string | null): { start: string; end: string } {
  const defaultTimes = { start: '08:00', end: '16:00' };
  if (!hoursStr) return defaultTimes;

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