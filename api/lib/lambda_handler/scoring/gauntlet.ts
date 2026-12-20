import {
  HoleGross,
  HoleSetup,
  PlayerSetup,
  individualPlayingHandicap,
  strokeAllocation,
} from './scoring';

export const GAUNTLET_HOLES = 18;
export const GAUNTLET_VICTORIES = 6;

export type GauntletHoleResult = 'win' | 'loss' | 'halved' | 'incomplete' | 'post';
export type GauntletStatus = 'not_started' | 'in_progress' | 'successful' | 'unsuccessful';

export interface GauntletPlayerNet {
  playerId: number;
  displayName: string;
  gross: number | null;
  strokes: number;
  net: number | null;
}

export interface GauntletHole {
  sequence: number;
  displayHoleNumber: number | null;
  par: number;
  opponentId: number | null;
  opponentName: string | null;
  runnerNet: number | null;
  opponentNet: number | null;
  result: GauntletHoleResult;
  isPostGauntlet: boolean;
  players: GauntletPlayerNet[];
}

export interface GauntletChallengerState {
  playerId: number;
  displayName: string;
  order: number;
  victories: number;
}

export interface GauntletState {
  runnerId: number;
  runnerName: string;
  challengers: GauntletChallengerState[];
  currentChallengerId: number | null;
  currentChallengerName: string | null;
  nextChallengerId: number | null;
  nextChallengerName: string | null;
  victories: number;
  holesCompleted: number;
  status: GauntletStatus;
  complete: boolean;
  holes: GauntletHole[];
  playingHandicaps: Record<number, number>;
  strokesByPlayer: Record<number, Record<number, number>>;
}

function playerNet(
  player: PlayerSetup,
  hole: HoleSetup,
  strokesByPlayer: Map<number, Map<number, number>>,
  grosses: HoleGross[]
): GauntletPlayerNet {
  const strokes = strokesByPlayer.get(player.userId)?.get(hole.sequence) ?? 0;
  const gross = grosses.find(
    score => score.sequence === hole.sequence && score.userId === player.userId
  )?.gross ?? null;
  return {
    playerId: player.userId,
    displayName: player.displayName,
    gross,
    strokes,
    net: gross == null ? null : gross - strokes,
  };
}

/**
 * Authoritative Gauntlet state. Hole order is the order of `holes`
 * (caller supplies playing order). Nets use each player's own handicap.
 */
export function scoreGauntlet(
  holes: HoleSetup[],
  players: PlayerSetup[],
  runnerId: number,
  challengerIds: [number, number, number],
  grosses: HoleGross[],
  allowance = 100
): GauntletState {
  const runner = players.find(player => player.userId === runnerId);
  const challengers = challengerIds.map(id => players.find(player => player.userId === id));
  if (!runner || challengers.some(player => !player)) {
    throw new Error('The Gauntlet needs a Runner and three Challengers');
  }
  const orderedChallengers = challengers as PlayerSetup[];
  const field = [runner, ...orderedChallengers];
  const unique = new Set(field.map(player => player.userId));
  if (unique.size !== 4) {
    throw new Error('The Gauntlet needs four distinct players');
  }

  const orderedHoles = [...holes];
  const cardHoles = [...holes].sort((a, b) => a.sequence - b.sequence);
  const strokesByPlayer = new Map<number, Map<number, number>>();
  const playingHandicaps: Record<number, number> = {};
  const strokesRecord: Record<number, Record<number, number>> = {};

  field.forEach(player => {
    const handicap = individualPlayingHandicap('gauntlet', player.handicapIndex, cardHoles.length, allowance);
    playingHandicaps[player.userId] = handicap;
    const allocation = strokeAllocation(handicap, cardHoles);
    strokesByPlayer.set(player.userId, allocation);
    const row: Record<number, number> = {};
    allocation.forEach((strokes, sequence) => {
      row[sequence] = strokes;
    });
    strokesRecord[player.userId] = row;
  });

  const victories = [0, 0, 0];
  let opponentIndex = 0;
  let complete = false;
  let blocked = false;
  let holesCompleted = 0;

  const holeResults: GauntletHole[] = orderedHoles.map(hole => {
    const nets = field.map(player => playerNet(player, hole, strokesByPlayer, grosses));
    const runnerLine = nets[0];
    const opponent = orderedChallengers[opponentIndex];
    const opponentLine = nets.find(line => line.playerId === opponent.userId)!;

    if (complete) {
      return {
        sequence: hole.sequence,
        displayHoleNumber: hole.displayHoleNumber,
        par: hole.par,
        opponentId: null,
        opponentName: null,
        runnerNet: runnerLine.net,
        opponentNet: null,
        result: 'post',
        isPostGauntlet: true,
        players: nets,
      };
    }

    if (blocked || runnerLine.net == null || opponentLine.net == null) {
      blocked = true;
      return {
        sequence: hole.sequence,
        displayHoleNumber: hole.displayHoleNumber,
        par: hole.par,
        opponentId: opponent.userId,
        opponentName: opponent.displayName,
        runnerNet: runnerLine.net,
        opponentNet: opponentLine.net,
        result: 'incomplete',
        isPostGauntlet: false,
        players: nets,
      };
    }

    holesCompleted += 1;
    let result: GauntletHoleResult = 'loss';
    if (runnerLine.net < opponentLine.net) {
      result = 'win';
      victories[opponentIndex] += 1;
      const total = victories[0] + victories[1] + victories[2];
      if (total >= GAUNTLET_VICTORIES) {
        complete = true;
      } else {
        opponentIndex = (opponentIndex + 1) % 3;
      }
    } else if (runnerLine.net === opponentLine.net) {
      result = 'halved';
    }

    return {
      sequence: hole.sequence,
      displayHoleNumber: hole.displayHoleNumber,
      par: hole.par,
      opponentId: opponent.userId,
      opponentName: opponent.displayName,
      runnerNet: runnerLine.net,
      opponentNet: opponentLine.net,
      result,
      isPostGauntlet: false,
      players: nets,
    };
  });

  const totalVictories = victories[0] + victories[1] + victories[2];
  let status: GauntletStatus = 'not_started';
  if (complete) status = 'successful';
  else if (holesCompleted >= orderedHoles.length && orderedHoles.length > 0 && !blocked) status = 'unsuccessful';
  else if (holesCompleted > 0) status = 'in_progress';

  const finished = status === 'successful' || status === 'unsuccessful';
  const current = finished ? null : orderedChallengers[opponentIndex];
  const next = finished || !current
    ? null
    : orderedChallengers[(opponentIndex + 1) % 3];

  return {
    runnerId: runner.userId,
    runnerName: runner.displayName,
    challengers: orderedChallengers.map((player, index) => ({
      playerId: player.userId,
      displayName: player.displayName,
      order: index + 1,
      victories: victories[index],
    })),
    currentChallengerId: current?.userId ?? null,
    currentChallengerName: current?.displayName ?? null,
    nextChallengerId: next?.userId ?? null,
    nextChallengerName: next?.displayName ?? null,
    victories: totalVictories,
    holesCompleted,
    status,
    complete: finished,
    holes: holeResults,
    playingHandicaps,
    strokesByPlayer: strokesRecord,
  };
}

export function gauntletMatchupCopy(state: GauntletState): { currentMatchup: string | null; explanation: string | null } {
  if (state.complete || !state.currentChallengerName) {
    return { currentMatchup: null, explanation: null };
  }
  const currentMatchup = `${state.runnerName} vs. ${state.currentChallengerName}`;
  const current = state.challengers.find(item => item.playerId === state.currentChallengerId);
  const remaining = GAUNTLET_VICTORIES - state.victories;
  if (remaining <= 1) {
    return {
      currentMatchup,
      explanation: `${state.runnerName} needs one more victory against ${state.currentChallengerName} to complete the Gauntlet.`,
    };
  }
  const nextName = state.nextChallengerName ?? 'the next Challenger';
  if ((current?.victories ?? 0) === 0) {
    return {
      currentMatchup,
      explanation: `${state.runnerName} needs to beat ${state.currentChallengerName} before advancing to ${nextName}.`,
    };
  }
  return {
    currentMatchup,
    explanation: `${state.runnerName} needs one more victory against ${state.currentChallengerName} before advancing to ${nextName}.`,
  };
}
