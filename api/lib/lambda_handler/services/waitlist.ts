export interface WaitlistSeat {
  createdAt: string | Date;
  id: number;
}

export type MarkedSeat<T> = T & {
  signupOrder: number;
  waitlisted: boolean;
};

function signedUpAt(value: string | Date): number {
  return new Date(value).getTime();
}

/** Signup order. The first fieldSize seats play. Everyone after that waits. Null field size has no cap. */
export function markWaitlist<T extends WaitlistSeat>(rows: T[], fieldSize: number | null): Array<MarkedSeat<T>> {
  const ordered = [...rows].sort((a, b) => signedUpAt(a.createdAt) - signedUpAt(b.createdAt) || a.id - b.id);
  return ordered.map((row, index) => ({
    ...row,
    signupOrder: index + 1,
    waitlisted: fieldSize != null && index >= fieldSize,
  }));
}

/** The first waiting player, when someone in the field is removed. Removing a waiting player promotes nobody. */
export function nextFromWaitlist<T extends { userId: number; displayName: string; waitlisted: boolean }>(
  rows: T[],
  removedUserId: number
): { userId: number; displayName: string } | null {
  const removed = rows.find(row => Number(row.userId) === Number(removedUserId));
  if (!removed || removed.waitlisted) return null;
  const next = rows.find(row => row.waitlisted);
  if (!next) return null;
  return { userId: Number(next.userId), displayName: next.displayName };
}

/** Who crosses the line when the field size changes. Names are already in signup order. */
export function fieldChange(
  names: string[],
  oldSize: number | null,
  newSize: number | null
): { promoted: string[]; demoted: string[] } {
  const count = names.length;
  const oldCut = oldSize == null ? count : Math.min(oldSize, count);
  const newCut = newSize == null ? count : Math.min(newSize, count);
  return {
    promoted: newCut > oldCut ? names.slice(oldCut, newCut) : [],
    demoted: oldCut > newCut ? names.slice(newCut, oldCut) : [],
  };
}
