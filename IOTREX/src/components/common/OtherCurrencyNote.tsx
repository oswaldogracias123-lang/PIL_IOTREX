/** Says so when records are left out of the totals, because they are in another currency. */
export function OtherCurrencyNote({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
      Records in another currency are not counted in these totals: {count}
    </p>
  );
}
