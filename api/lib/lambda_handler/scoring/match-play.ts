import { HoleGross, HoleSetup, PlayerSetup, TeamSetup, strokeAllocation } from './scoring';

export type HoleMatchOutcome = 'team1' | 'team2' | 'halved' | 'incomplete';

export interface MatchPlayerNet {
  playerId: number;
  displayName: string;
  gross: number | null;
  strokes: number;
  net: number | null;
}

export interface MatchHoleResult {
  sequence: number;
  displayHoleNumber: number | null;
  par: number;
  team1BestNet: number | null;
  team2BestNet: number | null;
  result: HoleMatchOutcome;
  winningPlayerIds: number[];
  isPostMatch: boolean;
  team1: MatchPlayerNet[];
  team2: MatchPlayerNet[];
}

export interface MatchTeamView {
  teamId: number;
  name: string;
  memberIds: number[];
  holesWon: number;
  position: string;
}

export interface MatchState {
  team1: MatchTeamView;
  team2: MatchTeamView;
  holes: MatchHoleResult[];
  team1HolesWon: number;
  team2HolesWon: number;
  holesHalved: number;
  holesCompleted: number;
  holesRemaining: number;
  lead: number;
  matchComplete: boolean;
  winningTeamId: number | null;
  finalResult: string | null;
  status: 'not_started' | 'in_progress' | 'complete';
  playingHandicaps: Record<number, number>;
  strokesByPlayer: Record<number, Record<number, number>>;
}

/** Unrounded course handicap from Handicap Index (platform has no slope/rating). */
export function courseHandicapFromIndex(handicapIndex: number, holeCount: number): number {
  const index = Number(handicapIndex) || 0;
  return holeCount <= 9 ? index / 2 : index;
}

/** Round .5 toward +∞ (USGA-style "upwards"). */
export function roundHalfUp(value: number): number {
  return Math.round(value);
}

/**
 * Relative playing handicaps at 100%: lowest CH in the match plays off 0;
 * others receive the rounded difference from the lowest unrounded CH.
 */
export function relativePlayingHandicaps(
  players: Array<{ playerId: number; handicapIndex: number }>,
  holeCount: number
): Map<number, number> {
  const course = new Map<number, number>();
  players.forEach(player => {
    course.set(player.playerId, courseHandicapFromIndex(player.handicapIndex, holeCount));
  });
  const values = [...course.values()];
  if (values.length === 0) return new Map();
  const lowest = Math.min(...values);
  const result = new Map<number, number>();
  course.forEach((ch, playerId) => {
    result.set(playerId, roundHalfUp(ch - lowest));
  });
  return result;
}

function membersOf(team: TeamSetup, players: PlayerSetup[]): PlayerSetup[] {
  if (team.memberIds && team.memberIds.length > 0) {
    const ids = new Set(team.memberIds);
    return players.filter(player => ids.has(player.userId));
  }
  return players.filter(player => player.teamId === team.teamId);
}

function bestNet(nets: MatchPlayerNet[]): number | null {
  const ready = nets.map(line => line.net).filter((net): net is number => net != null);
  if (ready.length === 0 || ready.length !== nets.length) return null;
  return Math.min(...ready);
}

function playerNets(
  members: PlayerSetup[],
  hole: HoleSetup,
  strokesByPlayer: Map<number, Map<number, number>>,
  grosses: HoleGross[]
): MatchPlayerNet[] {
  return members.map(member => {
    const strokes = strokesByPlayer.get(member.userId)?.get(hole.sequence) ?? 0;
    const gross = grosses.find(
      score => score.sequence === hole.sequence && score.userId === member.userId
    )?.gross ?? null;
    const net = gross == null ? null : gross - strokes;
    return {
      playerId: member.userId,
      displayName: member.displayName,
      gross,
      strokes,
      net,
    };
  });
}

function positionFor(lead: number, forTeam1: boolean, holesCompleted: number): string {
  if (holesCompleted === 0) return '';
  if (lead === 0) return 'A/S';
  const ahead = forTeam1 ? lead > 0 : lead < 0;
  if (!ahead) return '';
  const n = Math.abs(lead);
  return `${n} UP`;
}

function finalResultLabel(lead: number, holesRemaining: number): string {
  const n = Math.abs(lead);
  if (n === 0) return 'A/S';
  if (holesRemaining > 0) return `${n} & ${holesRemaining}`;
  return `${n} UP`;
}

/**
 * Authoritative best-ball match-play state for exactly two teams (2v2 or 2v1).
 * Hole order is the order of `holes` (caller supplies playing order).
 */
export function scoreBestBallMatch(
  holes: HoleSetup[],
  players: PlayerSetup[],
  teams: TeamSetup[],
  grosses: HoleGross[]
): MatchState {
  if (teams.length !== 2) {
    throw new Error('Best Ball Match Play requires exactly two teams');
  }

  // Caller supplies holes in playing order (respects starting hole).
  const orderedHoles = [...holes];
  const cardHoles = [...holes].sort((a, b) => a.sequence - b.sequence);
  const team1Setup = teams[0];
  const team2Setup = teams[1];
  const team1Members = membersOf(team1Setup, players);
  const team2Members = membersOf(team2Setup, players);
  if (team1Members.length === 0 || team2Members.length === 0) {
    throw new Error('Both teams need at least one player');
  }

  const allMembers = [...team1Members, ...team2Members];
  const playing = relativePlayingHandicaps(
    allMembers.map(member => ({ playerId: member.userId, handicapIndex: member.handicapIndex })),
    cardHoles.length
  );

  const strokesByPlayer = new Map<number, Map<number, number>>();
  allMembers.forEach(member => {
    const ph = playing.get(member.userId) ?? 0;
    strokesByPlayer.set(member.userId, strokeAllocation(ph, cardHoles));
  });

  const playingHandicaps: Record<number, number> = {};
  const strokesRecord: Record<number, Record<number, number>> = {};
  playing.forEach((ph, id) => {
    playingHandicaps[id] = ph;
  });
  strokesByPlayer.forEach((alloc, id) => {
    const row: Record<number, number> = {};
    alloc.forEach((strokes, sequence) => {
      row[sequence] = strokes;
    });
    strokesRecord[id] = row;
  });

  const totalHoles = orderedHoles.length;
  let team1Wins = 0;
  let team2Wins = 0;
  let halved = 0;
  let matchComplete = false;
  let winningTeamId: number | null = null;
  let finalResult: string | null = null;
  let lockedLead = 0;

  const holeResults: MatchHoleResult[] = orderedHoles.map(hole => {
    const team1 = playerNets(team1Members, hole, strokesByPlayer, grosses);
    const team2 = playerNets(team2Members, hole, strokesByPlayer, grosses);
    const team1Best = bestNet(team1);
    const team2Best = bestNet(team2);

    let result: HoleMatchOutcome = 'incomplete';
    let winningPlayerIds: number[] = [];
    let isPostMatch = matchComplete;

    if (team1Best != null && team2Best != null) {
      if (!matchComplete) {
        if (team1Best < team2Best) {
          result = 'team1';
          team1Wins += 1;
          winningPlayerIds = team1.filter(line => line.net === team1Best).map(line => line.playerId);
        } else if (team2Best < team1Best) {
          result = 'team2';
          team2Wins += 1;
          winningPlayerIds = team2.filter(line => line.net === team2Best).map(line => line.playerId);
        } else {
          result = 'halved';
          halved += 1;
        }

        const completed = team1Wins + team2Wins + halved;
        const remaining = totalHoles - completed;
        const lead = team1Wins - team2Wins;
        if (Math.abs(lead) > remaining) {
          matchComplete = true;
          lockedLead = lead;
          winningTeamId = lead > 0 ? team1Setup.teamId : team2Setup.teamId;
          finalResult = finalResultLabel(lead, remaining);
        } else if (remaining === 0) {
          matchComplete = true;
          lockedLead = lead;
          winningTeamId = lead === 0 ? null : lead > 0 ? team1Setup.teamId : team2Setup.teamId;
          finalResult = finalResultLabel(lead, 0);
        }
      } else {
        isPostMatch = true;
        if (team1Best < team2Best) {
          result = 'team1';
          winningPlayerIds = team1.filter(line => line.net === team1Best).map(line => line.playerId);
        } else if (team2Best < team1Best) {
          result = 'team2';
          winningPlayerIds = team2.filter(line => line.net === team2Best).map(line => line.playerId);
        } else {
          result = 'halved';
        }
      }
    }

    return {
      sequence: hole.sequence,
      displayHoleNumber: hole.displayHoleNumber,
      par: hole.par,
      team1BestNet: team1Best,
      team2BestNet: team2Best,
      result,
      winningPlayerIds,
      isPostMatch,
      team1,
      team2,
    };
  });

  const holesCompleted = team1Wins + team2Wins + halved;
  const holesRemaining = totalHoles - holesCompleted;
  const liveLead = matchComplete ? lockedLead : team1Wins - team2Wins;

  let status: MatchState['status'] = 'not_started';
  if (matchComplete) status = 'complete';
  else if (holesCompleted > 0) status = 'in_progress';

  return {
    team1: {
      teamId: team1Setup.teamId,
      name: team1Setup.name,
      memberIds: team1Members.map(member => member.userId),
      holesWon: team1Wins,
      position: positionFor(liveLead, true, holesCompleted),
    },
    team2: {
      teamId: team2Setup.teamId,
      name: team2Setup.name,
      memberIds: team2Members.map(member => member.userId),
      holesWon: team2Wins,
      position: positionFor(liveLead, false, holesCompleted),
    },
    holes: holeResults,
    team1HolesWon: team1Wins,
    team2HolesWon: team2Wins,
    holesHalved: halved,
    holesCompleted,
    holesRemaining,
    lead: liveLead,
    matchComplete,
    winningTeamId,
    finalResult,
    status,
    playingHandicaps,
    strokesByPlayer: strokesRecord,
  };
}

export function assertMatchTeams(teams: Array<{ members: unknown[] }>): void {
  if (teams.length !== 2) {
    throw new Error('Best Ball Match Play needs exactly two teams');
  }
  const sizes = teams.map(team => team.members.length).sort((a, b) => b - a);
  const ok = (sizes[0] === 2 && sizes[1] === 2) || (sizes[0] === 2 && sizes[1] === 1);
  if (!ok) {
    throw new Error('Seat players as 2 vs 2 or 2 vs 1');
  }
}
