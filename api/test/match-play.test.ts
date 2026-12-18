import {
  courseHandicapFromIndex,
  relativePlayingHandicaps,
  roundHalfUp,
  scoreBestBallMatch,
} from '../lib/lambda_handler/scoring/match-play';
import { HoleGross, HoleSetup, PlayerSetup, TeamSetup } from '../lib/lambda_handler/scoring/scoring';

function nineHoles(): HoleSetup[] {
  return Array.from({ length: 9 }, (_, index) => ({
    sequence: index + 1,
    par: 4,
    strokeIndex: index + 1,
    displayHoleNumber: index + 1,
    defaultLadderOrder: 1,
  }));
}

function players2v2(): PlayerSetup[] {
  return [
    { userId: 1, displayName: 'A', handicapIndex: 0, teamId: 10 },
    { userId: 2, displayName: 'B', handicapIndex: 0, teamId: 10 },
    { userId: 3, displayName: 'C', handicapIndex: 0, teamId: 20 },
    { userId: 4, displayName: 'D', handicapIndex: 0, teamId: 20 },
  ];
}

function teams2v2(): TeamSetup[] {
  return [
    { teamId: 10, name: 'Team 1', memberIds: [1, 2] },
    { teamId: 20, name: 'Team 2', memberIds: [3, 4] },
  ];
}

/** Same gross for every player on a hole → halved when handicaps are 0. */
function holeGrosses(
  sequence: number,
  scores: Record<number, number>
): HoleGross[] {
  return Object.entries(scores).map(([userId, gross]) => ({
    sequence,
    userId: Number(userId),
    teamId: null,
    gross,
    kept: null,
  }));
}

describe('relative handicaps', () => {
  test('lowest plays off zero at 100% of the difference', () => {
    const map = relativePlayingHandicaps(
      [
        { playerId: 1, handicapIndex: 5 },
        { playerId: 2, handicapIndex: 12 },
        { playerId: 3, handicapIndex: 15 },
        { playerId: 4, handicapIndex: 20 },
      ],
      18
    );
    expect(map.get(1)).toBe(0);
    expect(map.get(2)).toBe(7);
    expect(map.get(3)).toBe(10);
    expect(map.get(4)).toBe(15);
  });

  test('uses unrounded nine-hole course handicaps before rounding the difference', () => {
    expect(courseHandicapFromIndex(11, 9)).toBe(5.5);
    const map = relativePlayingHandicaps(
      [
        { playerId: 1, handicapIndex: 11 },
        { playerId: 2, handicapIndex: 20 },
      ],
      9
    );
    expect(map.get(1)).toBe(0);
    expect(map.get(2)).toBe(roundHalfUp(10 - 5.5));
  });

  test('plus handicap can be the lowest and others receive relative strokes', () => {
    const map = relativePlayingHandicaps(
      [
        { playerId: 1, handicapIndex: -2 },
        { playerId: 2, handicapIndex: 5 },
      ],
      18
    );
    expect(map.get(1)).toBe(0);
    expect(map.get(2)).toBe(7);
  });
});

describe('Scenario A: Basic 2v2', () => {
  test('Team 1 is 1 UP after winning 3 and losing 2', () => {
    const holes = nineHoles();
    const grosses: HoleGross[] = [];
    // Team 1 wins 1–3, Team 2 wins 4–5
    for (let h = 1; h <= 3; h++) {
      grosses.push(...holeGrosses(h, { 1: 4, 2: 5, 3: 5, 4: 6 }));
    }
    for (let h = 4; h <= 5; h++) {
      grosses.push(...holeGrosses(h, { 1: 5, 2: 6, 3: 4, 4: 5 }));
    }
    const match = scoreBestBallMatch(holes, players2v2(), teams2v2(), grosses);
    expect(match.team1HolesWon).toBe(3);
    expect(match.team2HolesWon).toBe(2);
    expect(match.team1.position).toBe('1 UP');
    expect(match.team2.position).toBe('');
    expect(match.matchComplete).toBe(false);
  });
});

describe('Scenario B: Halved holes', () => {
  test('identical best nets leave the position unchanged', () => {
    const holes = nineHoles().slice(0, 2);
    const grosses = [
      ...holeGrosses(1, { 1: 4, 2: 5, 3: 5, 4: 6 }),
      ...holeGrosses(2, { 1: 4, 2: 5, 3: 4, 4: 6 }),
    ];
    const match = scoreBestBallMatch(holes, players2v2(), teams2v2(), grosses);
    expect(match.holes[0].result).toBe('team1');
    expect(match.holes[1].result).toBe('halved');
    expect(match.holes[1].winningPlayerIds).toEqual([]);
    expect(match.team1.position).toBe('1 UP');
    expect(match.holesHalved).toBe(1);
  });
});

describe('Scenario C: Early match completion', () => {
  test('nine-hole match ends 5 & 4 after five straight wins', () => {
    const holes = nineHoles();
    const grosses: HoleGross[] = [];
    for (let h = 1; h <= 5; h++) {
      grosses.push(...holeGrosses(h, { 1: 4, 2: 5, 3: 5, 4: 6 }));
    }
    const match = scoreBestBallMatch(holes, players2v2(), teams2v2(), grosses);
    expect(match.matchComplete).toBe(true);
    expect(match.finalResult).toBe('5 & 4');
    expect(match.winningTeamId).toBe(10);
    expect(match.status).toBe('complete');
  });
});

describe('Scenario D: Match goes the distance', () => {
  test('Team 1 wins 1 UP after four wins, three losses, two halves', () => {
    const holes = nineHoles();
    const grosses: HoleGross[] = [];
    // T1: 1,2,3,4  T2: 5,6,7  Halved: 8,9
    for (let h = 1; h <= 4; h++) {
      grosses.push(...holeGrosses(h, { 1: 4, 2: 5, 3: 5, 4: 6 }));
    }
    for (let h = 5; h <= 7; h++) {
      grosses.push(...holeGrosses(h, { 1: 5, 2: 6, 3: 4, 4: 5 }));
    }
    for (let h = 8; h <= 9; h++) {
      grosses.push(...holeGrosses(h, { 1: 4, 2: 5, 3: 4, 4: 6 }));
    }
    const match = scoreBestBallMatch(holes, players2v2(), teams2v2(), grosses);
    expect(match.team1HolesWon).toBe(4);
    expect(match.team2HolesWon).toBe(3);
    expect(match.holesHalved).toBe(2);
    expect(match.matchComplete).toBe(true);
    expect(match.finalResult).toBe('1 UP');
    expect(match.winningTeamId).toBe(10);
  });
});

describe('Scenario E: 2v1', () => {
  test('two-player team beats the singleton on best net', () => {
    const holes = nineHoles().slice(0, 1);
    const players: PlayerSetup[] = [
      { userId: 1, displayName: 'A', handicapIndex: 0, teamId: 10 },
      { userId: 2, displayName: 'B', handicapIndex: 0, teamId: 10 },
      { userId: 3, displayName: 'C', handicapIndex: 0, teamId: 20 },
    ];
    const teams: TeamSetup[] = [
      { teamId: 10, name: 'Team 1', memberIds: [1, 2] },
      { teamId: 20, name: 'Team 2', memberIds: [3] },
    ];
    const grosses = holeGrosses(1, { 1: 5, 2: 4, 3: 5 });
    const match = scoreBestBallMatch(holes, players, teams, grosses);
    expect(match.holes[0].result).toBe('team1');
    expect(match.holes[0].team1BestNet).toBe(4);
    expect(match.holes[0].team2BestNet).toBe(5);
  });
});

describe('Scenario F: Handicap changes the winner', () => {
  test('stroke received halves a hole that gross would have lost', () => {
    const holes: HoleSetup[] = [
      { sequence: 1, par: 4, strokeIndex: 1, displayHoleNumber: 1, defaultLadderOrder: 1 },
    ];
    // Relative to 0: T1a=1, T1b=10, T2a=0, T2b=10. Hole SI1 gets stroke to anyone with PH>=1.
    // T1a gross 5, 1 stroke → net 4. T2a gross 4, 0 strokes → net 4. Halved.
    const playersF: PlayerSetup[] = [
      { userId: 1, displayName: 'T1a', handicapIndex: 1, teamId: 10 },
      { userId: 2, displayName: 'T1b', handicapIndex: 10, teamId: 10 },
      { userId: 3, displayName: 'T2a', handicapIndex: 0, teamId: 20 },
      { userId: 4, displayName: 'T2b', handicapIndex: 10, teamId: 20 },
    ];
    const grosses = holeGrosses(1, { 1: 5, 2: 6, 3: 4, 4: 6 });
    const match = scoreBestBallMatch(holes, playersF, teams2v2(), grosses);
    expect(match.playingHandicaps[1]).toBe(1);
    expect(match.playingHandicaps[3]).toBe(0);
    expect(match.holes[0].team1[0].net).toBe(4);
    expect(match.holes[0].team2[0].net).toBe(4);
    expect(match.holes[0].result).toBe('halved');
  });
});

describe('Scenario G: Score editing', () => {
  test('changing a hole flips the match progression', () => {
    const holes = nineHoles().slice(0, 2);
    const first = [
      ...holeGrosses(1, { 1: 4, 2: 5, 3: 5, 4: 6 }),
      ...holeGrosses(2, { 1: 4, 2: 5, 3: 5, 4: 6 }),
    ];
    const before = scoreBestBallMatch(holes, players2v2(), teams2v2(), first);
    expect(before.team1.position).toBe('2 UP');

    const edited = [
      ...holeGrosses(1, { 1: 5, 2: 6, 3: 4, 4: 5 }),
      ...holeGrosses(2, { 1: 4, 2: 5, 3: 5, 4: 6 }),
    ];
    const after = scoreBestBallMatch(holes, players2v2(), teams2v2(), edited);
    expect(after.holes[0].result).toBe('team2');
    expect(after.team1HolesWon).toBe(1);
    expect(after.team2HolesWon).toBe(1);
    expect(after.team1.position).toBe('A/S');
    expect(after.team2.position).toBe('A/S');
  });
});

describe('Scenario H: Post-match scoring', () => {
  test('scores after an early win do not change the official result', () => {
    const holes = nineHoles();
    const grosses: HoleGross[] = [];
    for (let h = 1; h <= 5; h++) {
      grosses.push(...holeGrosses(h, { 1: 4, 2: 5, 3: 5, 4: 6 }));
    }
    // Team 2 would "win" remaining holes if they counted
    for (let h = 6; h <= 9; h++) {
      grosses.push(...holeGrosses(h, { 1: 6, 2: 7, 3: 4, 4: 5 }));
    }
    const match = scoreBestBallMatch(holes, players2v2(), teams2v2(), grosses);
    expect(match.finalResult).toBe('5 & 4');
    expect(match.winningTeamId).toBe(10);
    expect(match.team1HolesWon).toBe(5);
    expect(match.team2HolesWon).toBe(0);
    expect(match.holes.filter(hole => hole.isPostMatch)).toHaveLength(4);
    expect(match.holes[5].result).toBe('team2');
    expect(match.holes[5].isPostMatch).toBe(true);
  });
});

describe('Scenario I: Plus handicap', () => {
  test('plus player forces relative strokes onto the field', () => {
    const holes: HoleSetup[] = Array.from({ length: 18 }, (_, index) => ({
      sequence: index + 1,
      par: 4,
      strokeIndex: index + 1,
      displayHoleNumber: index + 1,
      defaultLadderOrder: 1,
    }));
    // Plus -1 vs scratch: relative CH -1 and 0 → PH 0 and 1
    const players: PlayerSetup[] = [
      { userId: 1, displayName: 'Plus', handicapIndex: -1, teamId: 10 },
      { userId: 2, displayName: 'Partner', handicapIndex: -1, teamId: 10 },
      { userId: 3, displayName: 'Opp', handicapIndex: 0, teamId: 20 },
      { userId: 4, displayName: 'Opp2', handicapIndex: 0, teamId: 20 },
    ];
    const map = relativePlayingHandicaps(
      players.map(p => ({ playerId: p.userId, handicapIndex: p.handicapIndex })),
      18
    );
    expect(map.get(1)).toBe(0);
    expect(map.get(3)).toBe(1);

    // Hardest hole SI 1: Opp gets a stroke. Both sides shoot 4 → Opp net 3 wins.
    const grosses = holeGrosses(1, { 1: 4, 2: 5, 3: 4, 4: 5 });
    const match = scoreBestBallMatch(holes, players, teams2v2(), grosses);
    expect(match.holes[0].team2.find(p => p.playerId === 3)?.strokes).toBe(1);
    expect(match.holes[0].team2.find(p => p.playerId === 3)?.net).toBe(3);
    expect(match.holes[0].team1BestNet).toBe(4);
    expect(match.holes[0].result).toBe('team2');
  });
});

describe('edge cases', () => {
  test('does not award a hole until every required score is in', () => {
    const holes = nineHoles().slice(0, 1);
    const grosses = holeGrosses(1, { 1: 4, 2: 5, 3: 5 }); // D missing
    const match = scoreBestBallMatch(holes, players2v2(), teams2v2(), grosses);
    expect(match.holes[0].result).toBe('incomplete');
    expect(match.holesCompleted).toBe(0);
    expect(match.status).toBe('not_started');
  });

  test('highlights both teammates when they share the winning net', () => {
    const holes = nineHoles().slice(0, 1);
    const grosses = holeGrosses(1, { 1: 4, 2: 4, 3: 5, 4: 6 });
    const match = scoreBestBallMatch(holes, players2v2(), teams2v2(), grosses);
    expect(match.holes[0].winningPlayerIds.sort()).toEqual([1, 2]);
  });

  test('edit that reopens a decided match reevaluates later holes', () => {
    const holes = nineHoles();
    const early: HoleGross[] = [];
    for (let h = 1; h <= 5; h++) {
      early.push(...holeGrosses(h, { 1: 4, 2: 5, 3: 5, 4: 6 }));
    }
    for (let h = 6; h <= 9; h++) {
      early.push(...holeGrosses(h, { 1: 4, 2: 5, 3: 5, 4: 6 }));
    }
    const closed = scoreBestBallMatch(holes, players2v2(), teams2v2(), early);
    expect(closed.finalResult).toBe('5 & 4');

    // Flip hole 5 to Team 2 → after hole 5 lead is 3 UP with 4 left (continues),
    // then Team 1 wins hole 6 → 4 UP with 3 left → 4 & 3.
    const edited = early.map(score => {
      if (score.sequence !== 5) return score;
      if (score.userId === 1 || score.userId === 2) return { ...score, gross: 6 };
      return { ...score, gross: 4 };
    });
    const reopened = scoreBestBallMatch(holes, players2v2(), teams2v2(), edited);
    expect(reopened.matchComplete).toBe(true);
    expect(reopened.finalResult).toBe('4 & 3');
    expect(reopened.holes[5].isPostMatch).toBe(false);
    expect(reopened.holes[6].isPostMatch).toBe(true);
  });
});
