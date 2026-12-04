import { fieldChange, markWaitlist, nextFromWaitlist } from '../lib/lambda_handler/services/waitlist';

function seat(id: number, minute: number, name: string) {
  return { id, createdAt: `2026-10-19T14:${String(minute).padStart(2, '0')}:00Z`, userId: id, displayName: name };
}

describe('waitlist', () => {
  const rows = [seat(2, 2, 'Carson'), seat(1, 1, 'Jason'), seat(3, 3, 'Matt')];

  test('the first field-size signups play, in the order they were added', () => {
    const marked = markWaitlist(rows, 2);
    expect(marked.map(row => row.displayName)).toEqual(['Jason', 'Carson', 'Matt']);
    expect(marked.map(row => row.waitlisted)).toEqual([false, false, true]);
    expect(marked.map(row => row.signupOrder)).toEqual([1, 2, 3]);
  });

  test('a missing field size lets everyone play', () => {
    expect(markWaitlist(rows, null).every(row => !row.waitlisted)).toBe(true);
  });

  test('removing a player in the field promotes the first person waiting', () => {
    const marked = markWaitlist(rows, 2);
    expect(nextFromWaitlist(marked, 1)).toEqual({ userId: 3, displayName: 'Matt' });
    expect(nextFromWaitlist(marked, 3)).toBeNull();
  });

  test('a bigger field brings the next waiting players in', () => {
    expect(fieldChange(['Jason', 'Carson', 'Matt', 'Joe'], 2, 3)).toEqual({
      promoted: ['Matt'],
      demoted: [],
    });
    expect(fieldChange(['Jason', 'Carson', 'Matt'], 2, null)).toEqual({
      promoted: ['Matt'],
      demoted: [],
    });
  });

  test('a smaller field sends the latest players to the waitlist', () => {
    expect(fieldChange(['Jason', 'Carson', 'Matt'], null, 1)).toEqual({
      promoted: [],
      demoted: ['Carson', 'Matt'],
    });
  });
});
