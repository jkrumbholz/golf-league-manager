export interface PickupListItem {
  id: number;
  name: string;
  playDate: string;
  format: string;
  formatLabel: string;
  host: boolean;
  hostUserId: number;
  courseReady: boolean;
  playerCount: number;
}

export interface PickupLeaguePlayer {
  userId: number;
  displayName: string;
  handicapIndex: number;
  photo: string | null;
}

export interface PickupLeagueGroup {
  leagueId: number;
  name: string;
  players: PickupLeaguePlayer[];
}

export interface PickupMatch {
  userId: number;
  displayName: string;
  handicapIndex: number;
}

export interface PickupPlayer {
  playerId: number;
  userId: number | null;
  guest: boolean;
  displayName: string;
  handicapIndex: number;
  photo: string | null;
}

export interface PickupTeam {
  teamId: number;
  name: string;
  members: Array<{ playerId: number; displayName: string; handicapIndex: number }>;
}

export interface PickupGroup {
  groupId: number;
  teeTime: string | null;
  startingHole: number;
  members: Array<{ playerId: number | null; teamId: number | null; displayName: string }>;
}

export interface PickupCardHole {
  sequence: number;
  hole: number;
  par: number;
  gross: number | null;
  net: number | null;
  strokes: number;
  kept: boolean | null;
  players: Array<{ name: string; gross: number | null; net: number | null; strokes: number }>;
}

export interface PickupBoardRow {
  rank: number;
  competitorId: number;
  kind: 'player' | 'team';
  name: string;
  detailName: string;
  thru: number;
  total: number | null;
  toPar: number | null;
  lastHole: number | null;
  finished: boolean;
  keeps: Array<{ par: number; need: number; kept: number; discarded: number }> | null;
  memberUserIds: number[];
  faces: Array<{ name: string; photo: string | null }>;
  card: PickupCardHole[];
  matchPosition?: string;
  matchWinner?: boolean;
}

export interface PickupMatchSide {
  teamId: number;
  name: string;
  holesWon: number;
  position: string;
  memberIds: number[];
  memberUserIds: number[];
  faces: Array<{ name: string; photo: string | null }>;
  winner: boolean;
}

export interface PickupGauntletPerson {
  playerId: number;
  userId: number | null;
  displayName: string;
  photo: string | null;
  faces: Array<{ name: string; photo: string | null }>;
}

export interface PickupGauntletChallenger extends PickupGauntletPerson {
  order: number;
  victories: number;
  current: boolean;
}

export interface PickupGauntletBoard {
  ready: boolean;
  locked: boolean;
  notice: string | null;
  runnerPlayerId: number | null;
  challengerPlayerIds: Array<number | null>;
  runner: PickupGauntletPerson | null;
  challengers: PickupGauntletChallenger[];
  victories: number;
  status: 'not_started' | 'in_progress' | 'successful' | 'unsuccessful';
  complete: boolean;
  currentMatchup: string | null;
  explanation: string | null;
  holes: Array<{
    sequence: number;
    displayHoleNumber: number | null;
    opponentId: number | null;
    opponentName: string | null;
    runnerNet: number | null;
    opponentNet: number | null;
    result: string;
    isPostGauntlet: boolean;
  }>;
}

export interface PickupMatchBoard {
  ready: boolean;
  notice: string | null;
  match: {
    team1: PickupMatchSide;
    team2: PickupMatchSide;
    team1HolesWon: number;
    team2HolesWon: number;
    holesHalved: number;
    holesCompleted: number;
    holesRemaining: number;
    matchComplete: boolean;
    winningTeamId: number | null;
    finalResult: string | null;
    status: 'not_started' | 'in_progress' | 'complete';
    holes: Array<{
      sequence: number;
      displayHoleNumber: number | null;
      result: string;
      winningPlayerIds: number[];
      isPostMatch: boolean;
      team1BestNet: number | null;
      team2BestNet: number | null;
    }>;
  } | null;
}

export interface PickupScoreLine {
  playerId: number | null;
  teamId: number | null;
  displayName: string;
  teamName?: string | null;
  gross: number | null;
  strokes: number;
  net: number | null;
  kept: boolean | null;
  winningBall?: boolean;
}

export interface PickupFavorite {
  userId: number;
  displayName: string;
  handicapIndex: number;
  photo: string | null;
}

export interface PickupScoreHole {
  sequence: number;
  par: number;
  displayHoleNumber: number | null;
  teeName: string;
  teeColor: string | null;
  lines: PickupScoreLine[];
  matchResult?: string;
  isPostMatch?: boolean;
  gauntletResult?: string;
  gauntletOpponent?: string | null;
  isPostGauntlet?: boolean;
}

export interface PickupScoreGroup {
  groupId: number;
  teeTime: string;
  startingHole: number;
  names: string;
  thru: number;
  own: boolean;
}

export interface PickupScorecard {
  host: boolean;
  teamGross: boolean;
  oceans6: boolean;
  oceans11?: boolean;
  matchPlay?: boolean;
  gauntlet?: boolean;
  holes: PickupScoreHole[];
  teams: Array<{ teamId: number; name: string }>;
  groups: PickupScoreGroup[];
  canPickGroup: boolean;
  canSwitchGroup: boolean;
  groupId: number | null;
  ownGroupId: number | null;
  startingHole: number | null;
  notice: string | null;
  match?: {
    team1HolesWon: number;
    team2HolesWon: number;
    holesHalved: number;
    matchComplete: boolean;
    finalResult: string | null;
    status: string;
    team1Position: string;
    team2Position: string;
    team1Name: string;
    team2Name: string;
  } | null;
  gauntletBoard?: {
    victories: number;
    status: string;
    complete: boolean;
    currentMatchup: string | null;
    explanation: string | null;
    runnerName: string;
    currentChallengerName: string | null;
  } | null;
}

export interface PickupGameInfo {
  id: number;
  name: string;
  playDate: string;
  format: string;
  formatLabel: string;
  teamSize: number;
  handicapAllowance: number;
  facilityId: number | null;
  courseConfigurationId: number | null;
  hostUserId: number;
  hostName: string;
  courseReady: boolean;
  scored: boolean;
  teamFormat: boolean;
  teamGross: boolean;
  oceans6: boolean;
  oceans11?: boolean;
  matchPlay?: boolean;
  gauntlet?: boolean;
  holeCount: number;
  holes?: number[];
  startingHole?: number | null;
}

export interface PickupGameDetail {
  role: 'host' | 'player';
  myPlayerId: number | null;
  game: PickupGameInfo;
  players: PickupPlayer[];
  teams: PickupTeam[];
  groups: PickupGroup[];
  leaderboard: PickupBoardRow[];
  match?: PickupMatchBoard | null;
  gauntlet?: PickupGauntletBoard | null;
  favorites?: PickupFavorite[];
  scorecard: PickupScorecard | null;
}
