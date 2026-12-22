/** YYYY-MM-DD in the user's timezone. toISOString() is UTC, which is still yesterday before 05:30 in India. */
export function localDateString(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function localDatePlusDays(days: number, from: Date = new Date()): string {
  return localDateString(new Date(from.getFullYear(), from.getMonth(), from.getDate() + days));
}

/** Indian cropping season a date falls in, e.g. "Rabi 2026". Rabi keeps the year it was sown. */
export function indianSeason(date: Date = new Date()): string {
  const month = date.getMonth() + 1;
  const year = date.getFullYear();
  if (month >= 6 && month <= 9) return `Kharif ${year}`;
  if (month >= 10) return `Rabi ${year}`;
  if (month <= 3) return `Rabi ${year - 1}`;
  return `Zaid ${year}`;
}
