export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}

export function waitlistNotice(promoted: string[], demoted: string[]): string {
  const parts: string[] = [];
  if (promoted.length === 1) parts.push(`${promoted[0]} is in from the waitlist.`);
  else if (promoted.length > 1) parts.push(`${joinNames(promoted)} are in from the waitlist.`);
  if (demoted.length === 1) parts.push(`${demoted[0]} is on the waitlist.`);
  else if (demoted.length > 1) parts.push(`${joinNames(demoted)} are on the waitlist.`);
  return parts.join(' ');
}
