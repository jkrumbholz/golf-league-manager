import { gauntletMatchupCopy, scoreGauntlet } from '../lib/lambda_handler/scoring/gauntlet';
import { HoleGross, HoleSetup, PlayerSetup } from '../lib/lambda_handler/scoring/scoring';

function eighteenHoles(): HoleSetup[] {
  return Array.from({ length: 18 }, (_, index) => ({
    sequence: index + 1,
    par: 4,
    strokeIndex: index + 1,
    displayHoleNumber: index + 1,
    defaultLadderOrder: 1,
  }));
}

function players(handicaps: Record<number, number> = {}): PlayerSetup[] {
  return [
    { userId: 1, displayName: 'Bob', handicapIndex: handicaps[1] ?? 0, teamId: null },
    { userId: 2, displayName: 'Mike', handicapIndex: handicaps[2] ?? 0, teamId: null },
    { userId: 3, displayName: 'Steve', handicapIndex: handicaps[3] ?? 0, teamId: null },
    { userId: 4, displayName: 'Dave', handicapIndex: handicaps[4] ?? 0, teamId: null },
  ];
}

function holeGrosses(sequence: number, scores: Record<number, number>): HoleGross[] {
  return Object.entries(scores).map(([userId, gross]) => ({
    sequence,
    userId: Number(userId),
    teamId: null,
    gross,
    kept: null,
  }));
}

function scoreAll(
  holes: Array<{ hole: number; bob: number; mike: number; steve: number; dave: number }>
): HoleGross[] {
  return holes.flatMap(row => holeGrosses(row.hole, {
    1: row.bob,
    2: row.mike,
    3: row.steve,
    4: row.dave,
  }));
}

const challengers: [number, number, number] = [2, 3, 4];

describe('The Gauntlet', () => {
  test('spec example finishes 6/6 after hole 10', () => {
    const grosses = scoreAll([
      { hole: 1, bob: 5, mike: 5, steve: 4, dave: 4 },
      { hole: 2, bob: 5, mike: 6, steve: 4, dave: 4 },
      { hole: 3, bob: 6, mike: 4, steve: 5, dave: 4 },
      { hole: 4, bob: 4, mike: 4, steve: 5, dave: 4 },
      { hole: 5, bob: 5, mike: 4, steve: 4, dave: 5 },
      { hole: 6, bob: 4, mike: 4, steve: 4, dave: 5 },
      { hole: 7, bob: 5, mike: 6, steve: 4, dave: 4 },
      { hole: 8, bob: 5, mike: 4, steve: 5, dave: 4 },
      { hole: 9, bob: 4, mike: 4, steve: 5, dave: 4 },
      { hole: 10, bob: 5, mike: 4, steve: 4, dave: 6 },
    ]);
    const state = scoreGauntlet(eighteenHoles(), players(), 1, challengers, grosses);
    expect(state.holes[0].result).toBe('halved');
    expect(state.holes[0].opponentName).toBe('Mike');
    expect(state.holes[1].result).toBe('win');
    expect(state.holes[2].opponentName).toBe('Steve');
    expect(state.holes[2].result).toBe('loss');
    expect(state.holes[3].result).toBe('win');
    expect(state.holes[4].opponentName).toBe('Dave');
    expect(state.holes[5].result).toBe('win');
    expect(state.holes[6].opponentName).toBe('Mike');
    expect(state.holes[9].result).toBe('win');
    expect(state.holes[9].opponentName).toBe('Dave');
    expect(state.victories).toBe(6);
    expect(state.status).toBe('successful');
    expect(state.challengers.map(item => item.victories)).toEqual([2, 2, 2]);
    expect(state.holes[10].result).toBe('post');
    expect(state.currentChallengerId).toBeNull();
    expect(gauntletMatchupCopy(state).currentMatchup).toBeNull();
  });

  test('a tie or loss keeps the same Challenger', () => {
    const grosses = scoreAll([
      { hole: 1, bob: 5, mike: 5, steve: 4, dave: 4 },
      { hole: 2, bob: 6, mike: 5, steve: 4, dave: 4 },
      { hole: 3, bob: 5, mike: 5, steve: 4, dave: 4 },
    ]);
    const state = scoreGauntlet(eighteenHoles(), players(), 1, challengers, grosses);
    expect(state.holes.map(hole => hole.opponentName).slice(0, 3)).toEqual(['Mike', 'Mike', 'Mike']);
    expect(state.victories).toBe(0);
    expect(state.currentChallengerName).toBe('Mike');
    expect(state.status).toBe('in_progress');
  });

  test('a win advances and wraps from Challenger 3 back to Challenger 1', () => {
    const grosses = scoreAll([
      { hole: 1, bob: 4, mike: 5, steve: 6, dave: 6 },
      { hole: 2, bob: 4, mike: 6, steve: 5, dave: 6 },
      { hole: 3, bob: 4, mike: 6, steve: 6, dave: 5 },
    ]);
    const state = scoreGauntlet(eighteenHoles(), players(), 1, challengers, grosses);
    expect(state.victories).toBe(3);
    expect(state.currentChallengerName).toBe('Mike');
    expect(state.challengers.map(item => item.victories)).toEqual([1, 1, 1]);
    const copy = gauntletMatchupCopy(state);
    expect(copy.currentMatchup).toBe('Bob vs. Mike');
    expect(copy.explanation).toContain('one more victory against Mike');
  });

  test('each Challenger can receive at most two victories', () => {
    const grosses = scoreAll(
      Array.from({ length: 6 }, (_, index) => ({
        hole: index + 1,
        bob: 4,
        mike: 5,
        steve: 5,
        dave: 5,
      }))
    );
    const state = scoreGauntlet(eighteenHoles(), players(), 1, challengers, grosses);
    expect(state.challengers.every(item => item.victories === 2)).toBe(true);
    expect(state.victories).toBe(6);
    expect(state.status).toBe('successful');
  });

  test('the round is unsuccessful after 18 completed holes with fewer than six victories', () => {
    const grosses = scoreAll(
      Array.from({ length: 18 }, (_, index) => ({
        hole: index + 1,
        bob: 5,
        mike: 5,
        steve: 4,
        dave: 4,
      }))
    );
    const state = scoreGauntlet(eighteenHoles(), players(), 1, challengers, grosses);
    expect(state.victories).toBe(0);
    expect(state.status).toBe('unsuccessful');
    expect(state.complete).toBe(true);
    expect(state.currentChallengerId).toBeNull();
  });

  test('an incomplete hole stops later holes from awarding victories', () => {
    const grosses = [
      ...holeGrosses(1, { 1: 4, 2: 5, 3: 4, 4: 4 }),
      ...holeGrosses(3, { 1: 4, 2: 5, 3: 5, 4: 5 }),
    ];
    const state = scoreGauntlet(eighteenHoles(), players(), 1, challengers, grosses);
    expect(state.holes[0].result).toBe('win');
    expect(state.holes[1].result).toBe('incomplete');
    expect(state.holes[2].result).toBe('incomplete');
    expect(state.victories).toBe(1);
    expect(state.currentChallengerName).toBe('Steve');
  });

  test('editing an earlier hole recalculates later matchups without duplicating victories', () => {
    const original = scoreAll([
      { hole: 1, bob: 4, mike: 5, steve: 6, dave: 6 },
      { hole: 2, bob: 4, mike: 6, steve: 5, dave: 6 },
    ]);
    const first = scoreGauntlet(eighteenHoles(), players(), 1, challengers, original);
    expect(first.victories).toBe(2);
    expect(first.currentChallengerName).toBe('Dave');

    const edited = scoreAll([
      { hole: 1, bob: 5, mike: 5, steve: 6, dave: 6 },
      { hole: 2, bob: 4, mike: 6, steve: 5, dave: 6 },
    ]);
    const next = scoreGauntlet(eighteenHoles(), players(), 1, challengers, edited);
    expect(next.holes[0].result).toBe('halved');
    expect(next.holes[1].opponentName).toBe('Mike');
    expect(next.holes[1].result).toBe('win');
    expect(next.victories).toBe(1);
    expect(next.challengers.map(item => item.victories)).toEqual([1, 0, 0]);
    expect(next.currentChallengerName).toBe('Steve');
  });

  test('individual nets decide the hole', () => {
    const holes = eighteenHoles();
    const grosses = holeGrosses(1, { 1: 5, 2: 4, 3: 4, 4: 4 });
    const state = scoreGauntlet(holes, players({ 1: 18 }), 1, challengers, grosses);
    expect(state.holes[0].runnerNet).toBe(4);
    expect(state.holes[0].opponentNet).toBe(4);
    expect(state.holes[0].result).toBe('halved');
  });
});
