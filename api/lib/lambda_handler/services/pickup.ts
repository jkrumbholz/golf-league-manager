import { Client } from 'pg';
import { AuthUser } from '../util/auth';
import { HttpError } from '../util/http';
import {
  EventFormat,
  FORMAT_LABELS,
  HoleGross,
  HoleSetup,
  LadderTee,
  PlayerSetup,
  TeamSetup,
  combineRounds,
  courseHoleNumber,
  defaultDisplayName,
  fixedTeamSize,
  isTeamFormat,
  isTeamGrossFormat,
  isKeepFormat,
  keepQuotaError,
  OCEANS_11_HOLES,
  latestPlayedHole,
  mergeGroupHoles,
  orderFromStartingHole,
  orderLeaderboard,
  scoreRound,
  teamNameFromPlayers,
} from '../scoring/scoring';
import { MatchState, scoreBestBallMatch } from '../scoring/match-play';
import {
  GAUNTLET_HOLES,
  GauntletState,
  gauntletMatchupCopy,
  scoreGauntlet,
} from '../scoring/gauntlet';

export const PICKUP_FORMATS = ['stroke_play', 'oceans_6', 'oceans_11', 'gauntlet', 'best_ball', 'best_ball_match', 'scramble'] as const;
export type PickupFormat = (typeof PICKUP_FORMATS)[number];
export const PICKUP_GROUP_CAP = 4;

export function isPickupFormat(value: string): value is PickupFormat {
  return (PICKUP_FORMATS as readonly string[]).includes(value);
}

export function groupsRequired(playerCount: number): boolean {
  return playerCount > PICKUP_GROUP_CAP;
}

export function canSeat(currentPlayers: number, adding: number): boolean {
  return currentPlayers + adding <= PICKUP_GROUP_CAP;
}

/** A player cannot change or clear a keep/discard after it is saved. The host can. */
export function keepChangeBlocked(
  isPlayer: boolean,
  existingKept: boolean | null,
  nextKept: boolean | null,
  nextGross: number | null
): boolean {
  if (!isPlayer) return false;
  if (existingKept == null) return false;
  if (nextGross == null) return true;
  return (nextKept ?? null) !== existingKept;
}

export function pickupTeamSize(format: PickupFormat, requested: unknown): number {
  const fixed = fixedTeamSize(format);
  if (fixed != null) return fixed;
  const raw = requested == null || requested === '' ? 2 : Number(requested);
  const size = Number.isFinite(raw) ? Math.round(raw) : NaN;
  if (!Number.isInteger(size) || size < 2 || size > 4) {
    throw new HttpError('Players per team must be from 2 to 4');
  }
  return size;
}

interface GameRow {
  id: number;
  hostUserId: number;
  hostName: string;
  name: string;
  playDate: string;
  format: PickupFormat;
  teamSize: number;
  handicapAllowance: number;
  facilityId: number | null;
  courseConfigurationId: number | null;
  gauntletRunnerPlayerId: number | null;
  gauntletChallengerIds: [number | null, number | null, number | null];
}

interface PlayerRow {
  id: number;
  userId: number | null;
  displayName: string;
  handicapIndex: number;
  photo: string | null;
}

interface TeamRow {
  id: number;
  name: string;
  members: Array<{ playerId: number; displayName: string; handicapIndex: number }>;
}

interface GroupMember {
  playerId: number | null;
  teamId: number | null;
  displayName: string;
}

interface GroupRow {
  id: number;
  teeTime: string | null;
  startingHole: number;
  members: GroupMember[];
}

interface HoleRow {
  sequence: number;
  par: number;
  strokeIndex: number | null;
  displayHoleNumber: number | null;
  defaultLadderOrder: number | null;
}

interface ScoreRow {
  sequence: number;
  playerId: number | null;
  teamId: number | null;
  gross: number | null;
  kept: boolean | null;
}

interface Bundle {
  game: GameRow;
  roundId: number;
  players: PlayerRow[];
  teams: TeamRow[];
  groups: GroupRow[];
  holes: HoleRow[];
  ladder: LadderTee[];
  scores: ScoreRow[];
  startingHole: number | null;
}

interface Access {
  role: 'host' | 'player';
  playerId: number | null;
}

interface FavoriteRow {
  userId: number;
  displayName: string;
  handicapIndex: number;
  photo: string | null;
}

interface Scope {
  notice: string | null;
  canPickGroup: boolean;
  groupId: number | null;
  ownGroupId: number | null;
  startingHole: number | null;
  playerIds: number[];
  teamIds: number[];
}

export async function listGames(client: Client, user: AuthUser) {
  const result = await client.query(
    `
      SELECT g.id, g.name, g.play_date::text AS "playDate", g.format,
             g.host_user_id AS "hostUserId",
             (g.host_user_id = $1) AS host,
             (g.course_configuration_id IS NOT NULL) AS "courseReady",
             (SELECT COUNT(*)::int FROM pickup_player p WHERE p.game_id = g.id) AS "playerCount"
      FROM pickup_game g
      WHERE g.host_user_id = $1
         OR EXISTS (
           SELECT 1 FROM pickup_player p WHERE p.game_id = g.id AND p.user_id = $1
         )
      ORDER BY g.play_date DESC, g.id DESC
    `,
    [user.id]
  );
  return {
    games: result.rows.map(row => ({
      ...row,
      hostUserId: Number(row.hostUserId),
      playerCount: Number(row.playerCount),
      formatLabel: FORMAT_LABELS[row.format as EventFormat] ?? row.format,
    })),
  };
}

export async function getGame(client: Client, user: AuthUser, body: any) {
  const loaded = await loadAuthorized(client, Number(body.id), user.id);
  const fullCard = Boolean(body.fullCard);
  return present(loaded.bundle, loaded.access, {
    scorecard: Boolean(body.scorecard) || fullCard,
    groupId: asNumber(body.groupId),
    fullCard,
    favorites: await listFavorites(client, user.id),
  });
}

export async function saveGame(client: Client, user: AuthUser, body: any) {
  if (!body.id) return createGame(client, user, body);
  const gameId = Number(body.id);
  const action = String(body.action || '');
  if (action === 'delete') return deleteGame(client, user, gameId);
  if (action === 'searchPlayers') return searchPlayers(client, user, gameId, body);
  if (action === 'leaguePlayers') return leaguePlayers(client, user, gameId);
  if (action === 'addPlayer') {
    await addPlayer(client, user, gameId, Number(body.userId));
    return reload(client, user, gameId);
  }
  if (action === 'setFavorite') {
    await setFavorite(client, user, gameId, body);
    return reload(client, user, gameId);
  }
  if (action === 'addFavorites') {
    await addFavorites(client, user, gameId);
    return reload(client, user, gameId);
  }
  if (action === 'addGuest') {
    await addGuest(client, user, gameId, body);
    return reload(client, user, gameId);
  }
  if (action === 'removePlayer') {
    await removePlayer(client, user, gameId, Number(body.playerId));
    return reload(client, user, gameId);
  }
  if (action === 'leave') {
    await leaveGame(client, user, gameId);
    return { ok: true };
  }
  if (action === 'saveCourse') {
    await saveCourse(client, user, gameId, body);
    return reload(client, user, gameId);
  }
  if (action === 'setStartingHole') {
    await setStartingHole(client, user, gameId, body);
    return reload(client, user, gameId);
  }
  if (action === 'ensureTeams') {
    await ensureTeams(client, user, gameId);
    return reload(client, user, gameId);
  }
  if (action === 'createTeam') {
    await createTeam(client, user, gameId, Number(body.playerId));
    return reload(client, user, gameId);
  }
  if (action === 'addMember') {
    await addMember(client, user, gameId, Number(body.teamId), Number(body.playerId));
    return reload(client, user, gameId);
  }
  if (action === 'removeMember') {
    await removeMember(client, user, gameId, Number(body.teamId), Number(body.playerId));
    return reload(client, user, gameId);
  }
  if (action === 'deleteTeam') {
    await deleteTeam(client, user, gameId, Number(body.teamId));
    return reload(client, user, gameId);
  }
  if (action === 'createGroup') {
    await createGroup(client, user, gameId);
    return reload(client, user, gameId);
  }
  if (action === 'setGroup') {
    await setGroup(client, user, gameId, body);
    return reload(client, user, gameId);
  }
  if (action === 'deleteGroup') {
    await deleteGroup(client, user, gameId, Number(body.groupId));
    return reload(client, user, gameId);
  }
  if (action === 'addToGroup') {
    await addToGroup(client, user, gameId, body);
    return reload(client, user, gameId);
  }
  if (action === 'removeFromGroup') {
    await removeFromGroup(client, user, gameId, body);
    return reload(client, user, gameId);
  }
  if (action === 'setGauntlet') {
    await setGauntlet(client, user, gameId, body);
    return reload(client, user, gameId);
  }
  if (action === 'saveScores') return saveScores(client, user, gameId, body);
  if (action) throw new HttpError('Unknown action');
  await updateGame(client, user, gameId, body);
  return reload(client, user, gameId);
}

async function reload(client: Client, user: AuthUser, gameId: number) {
  return getGame(client, user, { id: gameId });
}

async function createGame(client: Client, user: AuthUser, body: any) {
  const name = requireName(body.name, 'Give the game a name');
  const playDate = requireDate(body.playDate);
  const format = requireFormat(body.format);
  const teamSize = pickupTeamSize(format, body.teamSize);
  const allowance = format === 'best_ball_match' ? 100 : readAllowance(body.handicapAllowance, 100);
  return transaction(client, async () => {
    const inserted = await client.query(
      `
        INSERT INTO pickup_game (host_user_id, name, play_date, format, team_size, handicap_allowance)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING id
      `,
      [user.id, name, playDate, format, teamSize, allowance]
    );
    const id = Number(inserted.rows[0].id);
    await client.query(`INSERT INTO pickup_round (game_id) VALUES ($1)`, [id]);
    await client.query(
      `
        INSERT INTO pickup_player (game_id, user_id, display_name, handicap_index)
        VALUES ($1, $2, $3, $4)
      `,
      [id, user.id, user.displayName, user.handicapIndex]
    );
    return { id };
  });
}

async function updateGame(client: Client, user: AuthUser, gameId: number, body: any) {
  const { bundle } = await loadHost(client, gameId, user.id);
  const name = body.name == null ? bundle.game.name : requireName(body.name, 'Give the game a name');
  const playDate = body.playDate == null ? bundle.game.playDate : requireDate(body.playDate);
  const format = body.format == null ? bundle.game.format : requireFormat(body.format);
  const allowance = format === 'best_ball_match'
    ? 100
    : body.handicapAllowance == null
      ? bundle.game.handicapAllowance
      : readAllowance(body.handicapAllowance, bundle.game.handicapAllowance);
  const teamSize = body.format == null && body.teamSize == null
    ? bundle.game.teamSize
    : pickupTeamSize(format, body.teamSize ?? bundle.game.teamSize);
  const formatChanged = format !== bundle.game.format;
  const sizeChanged = teamSize !== bundle.game.teamSize;
  if ((formatChanged || sizeChanged) && hasScores(bundle)) {
    throw new HttpError('The format is locked once a score is entered');
  }
  if (format === 'oceans_11' && bundle.holes.length > 0 && bundle.holes.length !== OCEANS_11_HOLES) {
    throw new HttpError("Ocean's 11 needs an 18-hole course");
  }
  if (format === 'gauntlet' && bundle.holes.length > 0 && bundle.holes.length !== GAUNTLET_HOLES) {
    throw new HttpError('The Gauntlet needs an 18-hole course');
  }
  if (format === 'gauntlet' && bundle.players.length > 4) {
    throw new HttpError('The Gauntlet is for exactly 4 players');
  }
  if (!formatChanged && sizeChanged) {
    const crowded = bundle.teams.find(team => team.members.length > teamSize);
    if (crowded) throw new HttpError(`A team already has more than ${teamSize} players`);
  }
  await transaction(client, async () => {
    if (formatChanged) {
      await client.query(`DELETE FROM pickup_group WHERE game_id = $1`, [gameId]);
      await client.query(`DELETE FROM pickup_team WHERE game_id = $1`, [gameId]);
      await clearGauntletSetup(client, gameId);
    }
    await client.query(
      `
        UPDATE pickup_game
        SET name = $2, play_date = $3, format = $4, team_size = $5, handicap_allowance = $6
        WHERE id = $1
      `,
      [gameId, name, playDate, format, teamSize, allowance]
    );
  });
}

async function deleteGame(client: Client, user: AuthUser, gameId: number) {
  await loadHost(client, gameId, user.id);
  await client.query(`DELETE FROM pickup_game WHERE id = $1`, [gameId]);
  return { ok: true };
}

async function searchPlayers(client: Client, user: AuthUser, gameId: number, body: any) {
  const { bundle } = await loadHost(client, gameId, user.id);
  const query = String(body.query || '').trim();
  if (query.length < 2) return { matches: [] };
  const pattern = `%${query.replace(/[\\%_]/g, char => `\\${char}`)}%`;
  const taken = bundle.players.flatMap(player => player.userId == null ? [] : [player.userId]);
  const result = await client.query(
    `
      SELECT u.id AS "userId", u.display_name AS "displayName", u.handicap_index::float AS "handicapIndex"
      FROM app_user u
      WHERE u.username IS NOT NULL
        AND (cardinality($2::int[]) = 0 OR NOT (u.id = ANY($2::int[])))
        AND (
          u.display_name ILIKE $1 ESCAPE '\\'
          OR u.first_name ILIKE $1 ESCAPE '\\'
          OR u.last_name ILIKE $1 ESCAPE '\\'
          OR (u.first_name || ' ' || u.last_name) ILIKE $1 ESCAPE '\\'
        )
      ORDER BY u.display_name
      LIMIT 20
    `,
    [pattern, taken]
  );
  return { matches: result.rows };
}

async function leaguePlayers(client: Client, user: AuthUser, gameId: number) {
  await loadHost(client, gameId, user.id);
  const result = await client.query(
    `
      SELECT l.id AS "leagueId", l.name AS "leagueName",
             u.id AS "userId", u.display_name AS "displayName",
             u.handicap_index::float AS "handicapIndex",
             u.profile_picture_url AS photo
      FROM league_member mine
      JOIN league l ON l.id = mine.league_id
      JOIN league_member m ON m.league_id = l.id
      JOIN app_user u ON u.id = m.user_id
      WHERE mine.user_id = $1
        AND u.id <> $1
      ORDER BY l.name, u.display_name
    `,
    [user.id]
  );
  const leagues: Array<{ leagueId: number; name: string; players: any[] }> = [];
  for (const row of result.rows) {
    const leagueId = Number(row.leagueId);
    let league = leagues.find(item => item.leagueId === leagueId);
    if (!league) {
      league = { leagueId, name: row.leagueName, players: [] };
      leagues.push(league);
    }
    league.players.push({
      userId: Number(row.userId),
      displayName: row.displayName,
      handicapIndex: Number(row.handicapIndex),
      photo: row.photo || null,
    });
  }
  return { leagues };
}

async function addPlayer(client: Client, user: AuthUser, gameId: number, userId: number) {
  const { bundle } = await loadHost(client, gameId, user.id);
  assertRosterRoom(bundle, 1);
  if (!userId) throw new HttpError('Choose a player');
  if (bundle.players.some(player => player.userId === userId)) {
    throw new HttpError('That player is already in this game');
  }
  const account = await client.query(
    `
      SELECT display_name AS "displayName", handicap_index::float AS "handicapIndex"
      FROM app_user
      WHERE id = $1
    `,
    [userId]
  );
  if (account.rows.length === 0) throw new HttpError('That player was not found');
  const row = account.rows[0];
  await client.query(
    `
      INSERT INTO pickup_player (game_id, user_id, display_name, handicap_index)
      VALUES ($1, $2, $3, $4)
    `,
    [gameId, userId, row.displayName, Number(row.handicapIndex)]
  );
}

async function setFavorite(client: Client, user: AuthUser, gameId: number, body: any) {
  await loadHost(client, gameId, user.id);
  const favoriteUserId = Number(body.userId);
  if (!favoriteUserId || favoriteUserId === user.id) throw new HttpError('Choose another player');
  if (body.favorite === false) {
    await client.query(
      `DELETE FROM pickup_favorite WHERE user_id = $1 AND favorite_user_id = $2`,
      [user.id, favoriteUserId]
    );
    return;
  }
  const account = await client.query(
    `SELECT id FROM app_user WHERE id = $1`,
    [favoriteUserId]
  );
  if (account.rows.length === 0) throw new HttpError('That player was not found');
  await client.query(
    `
      INSERT INTO pickup_favorite (user_id, favorite_user_id)
      VALUES ($1, $2)
      ON CONFLICT DO NOTHING
    `,
    [user.id, favoriteUserId]
  );
}

async function addFavorites(client: Client, user: AuthUser, gameId: number) {
  const { bundle } = await loadHost(client, gameId, user.id);
  const favorites = await listFavorites(client, user.id);
  for (const favorite of favorites) {
    if (bundle.players.some(player => player.userId === Number(favorite.userId))) continue;
    try {
      assertRosterRoom(bundle, 1);
    } catch {
      break;
    }
    await client.query(
      `
        INSERT INTO pickup_player (game_id, user_id, display_name, handicap_index)
        VALUES ($1, $2, $3, $4)
      `,
      [gameId, favorite.userId, favorite.displayName, Number(favorite.handicapIndex)]
    );
    bundle.players.push({
      id: -1,
      userId: Number(favorite.userId),
      displayName: favorite.displayName,
      handicapIndex: Number(favorite.handicapIndex),
      photo: favorite.photo,
    });
  }
}

async function listFavorites(client: Client, userId: number) {
  try {
    const result = await client.query(
      `
        SELECT u.id AS "userId", u.display_name AS "displayName",
               u.handicap_index::float AS "handicapIndex",
               u.profile_picture_url AS photo
        FROM pickup_favorite f
        JOIN app_user u ON u.id = f.favorite_user_id
        WHERE f.user_id = $1
        ORDER BY u.display_name
      `,
      [userId]
    );
    return result.rows.map(row => ({
      userId: Number(row.userId),
      displayName: row.displayName,
      handicapIndex: Number(row.handicapIndex),
      photo: row.photo || null,
    }));
  } catch (error: any) {
    if (error?.code === '42P01') return [];
    throw error;
  }
}

async function addGuest(client: Client, user: AuthUser, gameId: number, body: any) {
  const { bundle } = await loadHost(client, gameId, user.id);
  assertRosterRoom(bundle, 1);
  const firstName = String(body.firstName || '').trim();
  const lastName = String(body.lastName || '').trim();
  if (!firstName || !lastName) throw new HttpError('First name and last name are required');
  if (firstName.length > 40 || lastName.length > 40) throw new HttpError('Use a shorter name');
  const handicapIndex = readHandicap(body.handicapIndex);
  await client.query(
    `
      INSERT INTO pickup_player (game_id, first_name, last_name, display_name, handicap_index)
      VALUES ($1, $2, $3, $4, $5)
    `,
    [gameId, firstName, lastName, defaultDisplayName(firstName, lastName), handicapIndex]
  );
}

async function removePlayer(client: Client, user: AuthUser, gameId: number, playerId: number) {
  const { bundle } = await loadHost(client, gameId, user.id);
  if (!bundle.players.some(player => player.id === playerId)) throw new HttpError('Player not found', 404);
  await client.query(`DELETE FROM pickup_player WHERE id = $1 AND game_id = $2`, [playerId, gameId]);
  await clearGauntletIfPlayer(client, bundle, playerId);
}

async function leaveGame(client: Client, user: AuthUser, gameId: number) {
  const { bundle, access } = await loadAuthorized(client, gameId, user.id);
  if (access.role === 'host') throw new HttpError('Delete the game to remove it');
  if (access.playerId == null) throw new HttpError('You are not on this game', 404);
  if (playerHasScores(bundle, access.playerId)) {
    throw new HttpError('You already have scores in this game');
  }
  await client.query(`DELETE FROM pickup_player WHERE id = $1 AND game_id = $2`, [access.playerId, gameId]);
  await clearGauntletIfPlayer(client, bundle, access.playerId);
}

async function saveCourse(client: Client, user: AuthUser, gameId: number, body: any) {
  const { bundle } = await loadHost(client, gameId, user.id);
  const teeSets = Array.isArray(body.teeSets) ? body.teeSets : [];
  const holes = Array.isArray(body.holes) ? body.holes : [];
  if (teeSets.length === 0 || holes.length === 0) {
    throw new HttpError('Add tees and holes before saving the course');
  }
  if (bundle.game.format === 'oceans_11' && holes.length !== OCEANS_11_HOLES) {
    throw new HttpError("Ocean's 11 is an 18-hole game");
  }
  if (bundle.game.format === 'gauntlet' && holes.length !== GAUNTLET_HOLES) {
    throw new HttpError('The Gauntlet is an 18-hole game');
  }
  const facilityId = asNumber(body.facilityId);
  const courseConfigurationId = asNumber(body.courseConfigurationId);
  if (facilityId == null || courseConfigurationId == null) throw new HttpError('Choose a course');

  await transaction(client, async () => {
    await client.query(`DELETE FROM pickup_score WHERE round_id = $1`, [bundle.roundId]);
    await client.query(`DELETE FROM pickup_round_hole WHERE round_id = $1`, [bundle.roundId]);
    await client.query(`DELETE FROM pickup_round_tee_set WHERE round_id = $1`, [bundle.roundId]);

    const teeIds = new Map<number, number>();
    for (const tee of teeSets) {
      const name = String(tee.name || '').trim();
      if (!name) throw new HttpError('Each tee needs a name');
      const inserted = await client.query(
        `
          INSERT INTO pickup_round_tee_set (round_id, platform_tee_set_id, name, hex_color_code, ladder_order)
          VALUES ($1, $2, $3, $4, $5)
          RETURNING id
        `,
        [bundle.roundId, Number(tee.platformTeeSetId), name, tee.hexColorCode ?? null, Number(tee.ladderOrder)]
      );
      teeIds.set(Number(tee.platformTeeSetId), Number(inserted.rows[0].id));
    }

    for (const hole of holes) {
      const par = Number(hole.par);
      if (!Number.isInteger(par) || par < 1) throw new HttpError('Each hole needs a par');
      const teeId = teeIds.get(Number(hole.platformTeeSetId)) ?? null;
      await client.query(
        `
          INSERT INTO pickup_round_hole (
            round_id, sequence, platform_hole_id, display_hole_number, par, stroke_index, default_tee_set_id
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7)
        `,
        [
          bundle.roundId,
          Number(hole.sequence),
          Number(hole.platformHoleId),
          hole.displayHoleNumber == null ? null : Number(hole.displayHoleNumber),
          par,
          hole.strokeIndex == null || hole.strokeIndex === '' ? null : Number(hole.strokeIndex),
          teeId,
        ]
      );
    }

    await client.query(
      `UPDATE pickup_game SET facility_id = $2, course_configuration_id = $3 WHERE id = $1`,
      [gameId, facilityId, courseConfigurationId]
    );
    await client.query(
      `UPDATE pickup_round SET starting_hole = $2 WHERE id = $1`,
      [bundle.roundId, chosenStart(holes, body.startingHole)]
    );
  });
}

async function setStartingHole(client: Client, user: AuthUser, gameId: number, body: any) {
  const { bundle } = await loadHost(client, gameId, user.id);
  const holes = courseHoleNumbers(bundle);
  if (holes.length === 0) throw new HttpError('Save the course before choosing a starting hole');
  const hole = Number(body.startingHole);
  if (!holes.includes(hole)) throw new HttpError('Choose a hole on this course');
  await client.query(`UPDATE pickup_round SET starting_hole = $2 WHERE id = $1`, [bundle.roundId, hole]);
}

async function ensureTeams(client: Client, user: AuthUser, gameId: number) {
  const { bundle } = await loadHost(client, gameId, user.id);
  assertTeamFormat(bundle);
  const size = bundle.game.teamSize;
  if (size < 1) return;
  const needed = bundle.game.format === 'best_ball_match'
    ? 2
    : Math.ceil(bundle.players.length / size);
  while (bundle.teams.length < needed) {
    const label = `Team ${bundle.teams.length + 1}`;
    const inserted = await client.query(
      `INSERT INTO pickup_team (game_id, name) VALUES ($1, $2) RETURNING id`,
      [gameId, label]
    );
    bundle.teams.push({ id: Number(inserted.rows[0].id), name: label, members: [] });
  }
  while (bundle.teams.length > needed) {
    const empty = [...bundle.teams].reverse().find(team => team.members.length === 0);
    if (!empty) break;
    await client.query(`DELETE FROM pickup_team WHERE id = $1 AND game_id = $2`, [empty.id, gameId]);
    bundle.teams = bundle.teams.filter(team => team.id !== empty.id);
  }
  let index = 1;
  for (const team of bundle.teams) {
    if (team.members.length > 0) {
      await refreshTeamName(client, team.id);
    } else {
      await client.query(`UPDATE pickup_team SET name = $2 WHERE id = $1`, [team.id, `Team ${index}`]);
    }
    index += 1;
  }
}

async function createTeam(client: Client, user: AuthUser, gameId: number, playerId: number) {
  const { bundle } = await loadHost(client, gameId, user.id);
  assertTeamFormat(bundle);
  const player = requirePlayer(bundle, playerId);
  if (teamIdFor(bundle, player.id) != null) throw new HttpError('That player is already on a team');
  const inserted = await client.query(
    `INSERT INTO pickup_team (game_id, name) VALUES ($1, 'Team') RETURNING id`,
    [gameId]
  );
  const teamId = Number(inserted.rows[0].id);
  await client.query(`INSERT INTO pickup_team_member (team_id, player_id) VALUES ($1, $2)`, [teamId, player.id]);
  await refreshTeamName(client, teamId);
}

async function addMember(client: Client, user: AuthUser, gameId: number, teamId: number, playerId: number) {
  const { bundle } = await loadHost(client, gameId, user.id);
  assertTeamFormat(bundle);
  const team = requireTeam(bundle, teamId);
  const player = requirePlayer(bundle, playerId);
  const existing = teamIdFor(bundle, player.id);
  if (existing === team.id) return;
  if (existing != null) throw new HttpError('That player is already on a team');
  if (team.members.length >= bundle.game.teamSize) {
    throw new HttpError(`This format uses ${bundle.game.teamSize} players per team`);
  }
  await client.query(`INSERT INTO pickup_team_member (team_id, player_id) VALUES ($1, $2)`, [team.id, player.id]);
  await refreshTeamName(client, team.id);
}

async function removeMember(client: Client, user: AuthUser, gameId: number, teamId: number, playerId: number) {
  const { bundle } = await loadHost(client, gameId, user.id);
  requireTeam(bundle, teamId);
  await client.query(`DELETE FROM pickup_team_member WHERE team_id = $1 AND player_id = $2`, [teamId, playerId]);
  await refreshTeamName(client, teamId);
}

async function deleteTeam(client: Client, user: AuthUser, gameId: number, teamId: number) {
  const { bundle } = await loadHost(client, gameId, user.id);
  requireTeam(bundle, teamId);
  await client.query(`DELETE FROM pickup_team WHERE id = $1 AND game_id = $2`, [teamId, gameId]);
}

async function createGroup(client: Client, user: AuthUser, gameId: number) {
  const { bundle } = await loadHost(client, gameId, user.id);
  const start = effectiveStart(bundle) ?? 1;
  await client.query(
    `INSERT INTO pickup_group (game_id, starting_hole) VALUES ($1, $2)`,
    [gameId, start]
  );
}

async function setGroup(client: Client, user: AuthUser, gameId: number, body: any) {
  const { bundle } = await loadHost(client, gameId, user.id);
  const group = requireGroup(bundle, Number(body.groupId));
  const teeTime = readTeeTime(body.teeTime);
  const startingHole = readStartingHole(bundle, body.startingHole);
  await client.query(
    `UPDATE pickup_group SET tee_time = $2, starting_hole = $3 WHERE id = $1 AND game_id = $4`,
    [group.id, teeTime, startingHole, gameId]
  );
}

async function deleteGroup(client: Client, user: AuthUser, gameId: number, groupId: number) {
  const { bundle } = await loadHost(client, gameId, user.id);
  requireGroup(bundle, groupId);
  await client.query(`DELETE FROM pickup_group WHERE id = $1 AND game_id = $2`, [groupId, gameId]);
}

async function addToGroup(client: Client, user: AuthUser, gameId: number, body: any) {
  const { bundle } = await loadHost(client, gameId, user.id);
  const group = requireGroup(bundle, Number(body.groupId));
  if (isTeamFormat(bundle.game.format)) {
    const team = requireTeam(bundle, Number(body.teamId));
    if (team.members.length === 0) throw new HttpError('Add players to the team first');
    if (bundle.groups.some(item => item.members.some(member => member.teamId === team.id))) {
      throw new HttpError('That team is already in a group');
    }
    const seated = seatedPlayers(bundle, group);
    if (!canSeat(seated, team.members.length)) throw new HttpError('A group holds at most 4 players');
    await client.query(
      `INSERT INTO pickup_group_member (group_id, team_id) VALUES ($1, $2)`,
      [group.id, team.id]
    );
    return;
  }
  const player = requirePlayer(bundle, Number(body.playerId));
  if (bundle.groups.some(item => item.members.some(member => member.playerId === player.id))) {
    throw new HttpError('That player is already in a group');
  }
  if (!canSeat(seatedPlayers(bundle, group), 1)) throw new HttpError('A group holds at most 4 players');
  await client.query(
    `INSERT INTO pickup_group_member (group_id, player_id) VALUES ($1, $2)`,
    [group.id, player.id]
  );
}

async function removeFromGroup(client: Client, user: AuthUser, gameId: number, body: any) {
  const { bundle } = await loadHost(client, gameId, user.id);
  const group = requireGroup(bundle, Number(body.groupId));
  if (body.teamId != null) {
    await client.query(
      `DELETE FROM pickup_group_member WHERE group_id = $1 AND team_id = $2`,
      [group.id, Number(body.teamId)]
    );
    return;
  }
  await client.query(
    `DELETE FROM pickup_group_member WHERE group_id = $1 AND player_id = $2`,
    [group.id, Number(body.playerId)]
  );
}

async function setGauntlet(client: Client, user: AuthUser, gameId: number, body: any) {
  const { bundle } = await loadHost(client, gameId, user.id);
  if (bundle.game.format !== 'gauntlet') throw new HttpError('This format does not use a Gauntlet setup');
  if (hasScores(bundle)) throw new HttpError('The Runner and Challenger order are locked once a score is entered');
  if (bundle.players.length !== 4) throw new HttpError('Add exactly 4 players before setting the Gauntlet');
  const runnerId = Number(body.runnerPlayerId);
  const challengerIds = Array.isArray(body.challengerPlayerIds)
    ? body.challengerPlayerIds.map((value: unknown) => Number(value))
    : [];
  if (!Number.isInteger(runnerId) || challengerIds.length !== 3 || challengerIds.some((id: number) => !Number.isInteger(id))) {
    throw new HttpError('Choose a Runner and three Challengers in order');
  }
  const ids = [runnerId, ...challengerIds];
  if (new Set(ids).size !== 4) throw new HttpError('Each player can fill only one Gauntlet role');
  const seated = new Set(bundle.players.map(player => player.id));
  if (ids.some(id => !seated.has(id))) throw new HttpError('Every Gauntlet role must be a player in this game');
  await client.query(
    `
      UPDATE pickup_game
      SET gauntlet_runner_player_id = $2,
          gauntlet_challenger_1_id = $3,
          gauntlet_challenger_2_id = $4,
          gauntlet_challenger_3_id = $5
      WHERE id = $1
    `,
    [gameId, runnerId, challengerIds[0], challengerIds[1], challengerIds[2]]
  );
}

async function saveScores(client: Client, user: AuthUser, gameId: number, body: any) {
  const { bundle, access } = await loadAuthorized(client, gameId, user.id);
  const scope = resolveScope(bundle, access, asNumber(body.groupId));
  if (scope.notice) throw new HttpError(scope.notice);
  if (scope.canPickGroup) throw new HttpError('Pick a group');
  if (bundle.game.format === 'gauntlet' && !gauntletReady(bundle)) {
    throw new HttpError(gauntletNotice(bundle) ?? 'Set up The Gauntlet before scoring');
  }

  const incoming = (Array.isArray(body.scores) ? body.scores : []).map(normalizeScore);
  for (const score of incoming) {
    if (!bundle.holes.some(hole => hole.sequence === score.sequence)) throw new HttpError('Hole not found');
    if (!scoreInScope(bundle, scope, score)) throw new HttpError('You can only enter scores for this group', 403);
    if (score.gross != null && (!Number.isInteger(score.gross) || score.gross < 1 || score.gross > 20)) {
      throw new HttpError('Enter a gross score from 1 to 20');
    }
  }

  if (isKeepFormat(bundle.game.format)) {
    for (const score of incoming) {
      const existing = bundle.scores.find(row => row.sequence === score.sequence && row.playerId === score.playerId);
      if (keepChangeBlocked(access.role !== 'host', existing?.kept ?? null, score.kept, score.gross)) {
        throw new HttpError('Only the host can change a keep or discard');
      }
    }
    const merged = mergeGrosses(grossesFor(bundle), incoming.map((score: NormalizedScore) => ({
      sequence: score.sequence,
      userId: score.playerId,
      teamId: score.teamId,
      gross: score.gross,
      kept: score.kept,
    })));
    const holes = holeSetups(bundle);
    for (const score of incoming) {
      if (score.playerId == null) continue;
      const error = keepQuotaError(holes, merged, score.playerId, score.sequence, score.kept, bundle.game.format);
      if (error) throw new HttpError(error);
    }
  }

  await transaction(client, async () => {
    for (const score of incoming) {
      if (isTeamGrossFormat(bundle.game.format)) {
        await client.query(
          `DELETE FROM pickup_score WHERE round_id = $1 AND sequence = $2 AND team_id = $3`,
          [bundle.roundId, score.sequence, score.teamId]
        );
        if (score.gross != null) {
          await client.query(
            `
              INSERT INTO pickup_score (round_id, sequence, team_id, gross, updated_by_user_id)
              VALUES ($1, $2, $3, $4, $5)
            `,
            [bundle.roundId, score.sequence, score.teamId, score.gross, user.id]
          );
        }
      } else {
        await client.query(
          `DELETE FROM pickup_score WHERE round_id = $1 AND sequence = $2 AND player_id = $3`,
          [bundle.roundId, score.sequence, score.playerId]
        );
        if (score.gross != null) {
          await client.query(
            `
              INSERT INTO pickup_score (round_id, sequence, player_id, gross, kept, updated_by_user_id)
              VALUES ($1, $2, $3, $4, $5, $6)
            `,
            [bundle.roundId, score.sequence, score.playerId, score.gross, isKeepFormat(bundle.game.format) ? score.kept : null, user.id]
          );
        }
      }
    }
  });

  return getGame(client, user, { id: gameId, scorecard: true, groupId: scope.groupId });
}

function present(
  bundle: Bundle,
  access: Access,
  options: { scorecard: boolean; groupId: number | null; fullCard?: boolean; favorites?: FavoriteRow[] }
) {
  const game = bundle.game;
  const scored = hasScores(bundle);
  const detail: any = {
    role: access.role,
    myPlayerId: access.playerId,
    game: {
      id: game.id,
      name: game.name,
      playDate: game.playDate,
      format: game.format,
      formatLabel: FORMAT_LABELS[game.format],
      teamSize: game.teamSize,
      handicapAllowance: game.handicapAllowance,
      facilityId: game.facilityId,
      courseConfigurationId: game.courseConfigurationId,
      hostUserId: game.hostUserId,
      hostName: game.hostName,
      courseReady: bundle.holes.length > 0,
      scored,
      teamFormat: isTeamFormat(game.format),
      teamGross: isTeamGrossFormat(game.format),
      oceans6: isKeepFormat(game.format),
      oceans11: game.format === 'oceans_11',
      matchPlay: game.format === 'best_ball_match',
      gauntlet: game.format === 'gauntlet',
      holeCount: bundle.holes.length,
      holes: courseHoleNumbers(bundle),
      startingHole: effectiveStart(bundle),
    },
    players: bundle.players.map(player => ({
      playerId: player.id,
      userId: player.userId,
      guest: player.userId == null,
      displayName: player.displayName,
      handicapIndex: player.handicapIndex,
      photo: player.photo,
    })),
    teams: bundle.teams.map(team => ({
      teamId: team.id,
      name: team.name,
      members: team.members.map(member => ({
        playerId: member.playerId,
        displayName: member.displayName,
        handicapIndex: member.handicapIndex,
      })),
    })),
    groups: bundle.groups.map(group => ({
      groupId: group.id,
      teeTime: group.teeTime,
      startingHole: group.startingHole,
      members: group.members,
    })),
    leaderboard: leaderboardRows(bundle),
    match: matchBoard(bundle),
    gauntlet: gauntletBoard(bundle),
    favorites: options.favorites ?? [],
    scorecard: null,
  };
  if (options.scorecard) detail.scorecard = scorecardFor(bundle, access, options.groupId, Boolean(options.fullCard));
  return detail;
}

function assertRosterRoom(bundle: Bundle, adding: number) {
  if (bundle.game.format === 'best_ball_match' && bundle.players.length + adding > 4) {
    throw new HttpError('Best Ball Match Play is for 3–4 players');
  }
  if (bundle.game.format === 'gauntlet' && bundle.players.length + adding > 4) {
    throw new HttpError('The Gauntlet is for exactly 4 players');
  }
}

function gauntletSetupIds(bundle: Bundle): [number, number, number, number] | null {
  const runner = bundle.game.gauntletRunnerPlayerId;
  const [first, second, third] = bundle.game.gauntletChallengerIds;
  if (runner == null || first == null || second == null || third == null) return null;
  const ids = [runner, first, second, third];
  if (new Set(ids).size !== 4) return null;
  const seated = new Set(bundle.players.map(player => player.id));
  if (ids.some(id => !seated.has(id))) return null;
  return [runner, first, second, third];
}

function gauntletReady(bundle: Bundle): boolean {
  return bundle.game.format === 'gauntlet'
    && bundle.holes.length === GAUNTLET_HOLES
    && bundle.players.length === 4
    && gauntletSetupIds(bundle) != null;
}

function gauntletNotice(bundle: Bundle): string | null {
  if (bundle.game.format !== 'gauntlet') return null;
  if (bundle.holes.length === 0) return 'Save the course before this round can be scored.';
  if (bundle.holes.length !== GAUNTLET_HOLES) return 'The Gauntlet needs an 18-hole course.';
  if (bundle.players.length !== 4) return 'Add exactly 4 players to start The Gauntlet.';
  if (!gauntletSetupIds(bundle)) return 'Set the Runner and Challenger order before scoring.';
  return null;
}

async function clearGauntletSetup(client: Client, gameId: number) {
  await client.query(
    `
      UPDATE pickup_game
      SET gauntlet_runner_player_id = NULL,
          gauntlet_challenger_1_id = NULL,
          gauntlet_challenger_2_id = NULL,
          gauntlet_challenger_3_id = NULL
      WHERE id = $1
    `,
    [gameId]
  );
}

async function clearGauntletIfPlayer(client: Client, bundle: Bundle, playerId: number) {
  if (bundle.game.format !== 'gauntlet') return;
  const ids = [
    bundle.game.gauntletRunnerPlayerId,
    ...bundle.game.gauntletChallengerIds,
  ];
  if (!ids.includes(playerId)) return;
  await clearGauntletSetup(client, bundle.game.id);
}

function matchReady(bundle: Bundle): boolean {
  if (bundle.game.format !== 'best_ball_match') return false;
  if (bundle.holes.length === 0) return false;
  const teams = bundle.teams.filter(team => team.members.length > 0);
  if (teams.length !== 2) return false;
  const sizes = teams.map(team => team.members.length).sort((a, b) => b - a);
  return (sizes[0] === 2 && sizes[1] === 2) || (sizes[0] === 2 && sizes[1] === 1);
}

function playOrderedHoles(bundle: Bundle): HoleSetup[] {
  const holes = holeSetups(bundle);
  const start = effectiveStart(bundle);
  const tagged = holes.map(hole => ({ ...hole, hole: courseHoleNumber(hole) }));
  return orderFromStartingHole(tagged, start).map(({ hole: _hole, ...rest }) => rest);
}

function computeMatch(bundle: Bundle): MatchState | null {
  if (!matchReady(bundle)) return null;
  try {
    return scoreBestBallMatch(
      playOrderedHoles(bundle),
      playerSetups(bundle),
      teamSetups(bundle),
      grossesFor(bundle)
    );
  } catch {
    return null;
  }
}

function matchBoard(bundle: Bundle) {
  if (bundle.game.format !== 'best_ball_match') return null;
  if (bundle.holes.length === 0) {
    return { ready: false, notice: 'Save the course before this match can be scored.', match: null };
  }
  if (!matchReady(bundle)) {
    return {
      ready: false,
      notice: 'Seat two teams as 2 vs 2 or 2 vs 1 (3–4 players) to start the match.',
      match: null,
    };
  }
  const match = computeMatch(bundle);
  if (!match) {
    return { ready: false, notice: 'Could not score the match yet.', match: null };
  }
  const side = (team: MatchState['team1']) => {
    const members = memberUsers(bundle, 'team', team.teamId);
    return {
      teamId: team.teamId,
      name: team.name,
      holesWon: team.holesWon,
      position: team.position,
      memberIds: team.memberIds,
      memberUserIds: members.ids,
      faces: members.faces,
      winner: match.winningTeamId === team.teamId,
    };
  };
  return {
    ready: true,
    notice: null,
    match: {
      team1: side(match.team1),
      team2: side(match.team2),
      team1HolesWon: match.team1HolesWon,
      team2HolesWon: match.team2HolesWon,
      holesHalved: match.holesHalved,
      holesCompleted: match.holesCompleted,
      holesRemaining: match.holesRemaining,
      matchComplete: match.matchComplete,
      winningTeamId: match.winningTeamId,
      finalResult: match.finalResult,
      status: match.status,
      holes: match.holes.map(hole => ({
        sequence: hole.sequence,
        displayHoleNumber: hole.displayHoleNumber,
        result: hole.result,
        winningPlayerIds: hole.winningPlayerIds,
        isPostMatch: hole.isPostMatch,
        team1BestNet: hole.team1BestNet,
        team2BestNet: hole.team2BestNet,
      })),
    },
  };
}

function computeGauntlet(bundle: Bundle): GauntletState | null {
  const setup = gauntletSetupIds(bundle);
  if (!gauntletReady(bundle) || !setup) return null;
  try {
    return scoreGauntlet(
      playOrderedHoles(bundle),
      playerSetups(bundle),
      setup[0],
      [setup[1], setup[2], setup[3]],
      grossesFor(bundle),
      bundle.game.handicapAllowance
    );
  } catch {
    return null;
  }
}

function playerFace(bundle: Bundle, playerId: number) {
  const player = bundle.players.find(item => item.id === playerId);
  return {
    playerId,
    userId: player?.userId ?? null,
    displayName: player?.displayName ?? 'Player',
    photo: player?.photo ?? null,
    faces: [{ name: player?.displayName ?? 'Player', photo: player?.photo ?? null }],
  };
}

function gauntletBoard(bundle: Bundle) {
  if (bundle.game.format !== 'gauntlet') return null;
  const notice = gauntletNotice(bundle);
  const setup = gauntletSetupIds(bundle);
  const state = computeGauntlet(bundle);
  const copy = state ? gauntletMatchupCopy(state) : { currentMatchup: null, explanation: null };
  return {
    ready: gauntletReady(bundle),
    locked: hasScores(bundle),
    notice,
    runnerPlayerId: bundle.game.gauntletRunnerPlayerId,
    challengerPlayerIds: bundle.game.gauntletChallengerIds,
    runner: setup ? playerFace(bundle, setup[0]) : null,
    challengers: state
      ? state.challengers.map(item => ({
          ...playerFace(bundle, item.playerId),
          order: item.order,
          victories: item.victories,
          current: state.currentChallengerId === item.playerId,
        }))
      : (setup
        ? setup.slice(1).map((playerId, index) => ({
            ...playerFace(bundle, playerId),
            order: index + 1,
            victories: 0,
            current: index === 0,
          }))
        : []),
    victories: state?.victories ?? 0,
    status: state?.status ?? 'not_started',
    complete: state?.complete ?? false,
    currentMatchup: copy.currentMatchup,
    explanation: copy.explanation,
    holes: state?.holes.map(hole => ({
      sequence: hole.sequence,
      displayHoleNumber: hole.displayHoleNumber,
      opponentId: hole.opponentId,
      opponentName: hole.opponentName,
      runnerNet: hole.runnerNet,
      opponentNet: hole.opponentNet,
      result: hole.result,
      isPostGauntlet: hole.isPostGauntlet,
    })) ?? [],
  };
}

function gauntletLeaderboardRows(bundle: Bundle) {
  const board = gauntletBoard(bundle);
  if (!board?.ready || !board.runner) return [];
  const runner = board.runner;
  const rows = [
    {
      rank: 1,
      competitorId: runner.playerId,
      kind: 'player' as const,
      name: runner.displayName,
      detailName: runner.displayName,
      thru: board.holes.filter(hole => hole.result !== 'incomplete' && hole.result !== 'post').length,
      total: null as number | null,
      toPar: null as number | null,
      lastHole: null as number | null,
      finished: board.complete,
      keeps: null,
      memberUserIds: runner.userId == null ? [] : [runner.userId],
      faces: runner.faces,
      card: [],
      matchPosition: `${board.victories}/6`,
      matchWinner: board.status === 'successful',
    },
    ...board.challengers.map((challenger, index) => ({
      rank: index + 2,
      competitorId: challenger.playerId,
      kind: 'player' as const,
      name: challenger.displayName,
      detailName: challenger.displayName,
      thru: challenger.victories,
      total: null as number | null,
      toPar: null as number | null,
      lastHole: null as number | null,
      finished: board.complete,
      keeps: null,
      memberUserIds: challenger.userId == null ? [] : [challenger.userId],
      faces: challenger.faces,
      card: [],
      matchPosition: `${challenger.victories}/2`,
      matchWinner: challenger.victories >= 2,
    })),
  ];
  return rows;
}

function matchLeaderboardRows(bundle: Bundle) {
  const state = computeMatch(bundle);
  if (!state) return [];
  const start = effectiveStart(bundle);
  const sides = [
    { team: state.team1, lines: (hole: (typeof state.holes)[number]) => hole.team1 },
    { team: state.team2, lines: (hole: (typeof state.holes)[number]) => hole.team2 },
  ] as const;

  return sides.map((side, index) => {
    const members = memberUsers(bundle, 'team', side.team.teamId);
    const label = state.matchComplete
      ? (state.winningTeamId === side.team.teamId
        ? (state.finalResult ?? 'Won')
        : (state.finalResult === 'A/S' ? 'A/S' : ''))
      : (side.team.position || (state.status === 'not_started' ? '–' : ''));

    const card = state.holes
      .filter(hole => side.lines(hole).some(line => line.gross != null))
      .map(hole => {
        const lines = side.lines(hole);
        const best = hole.result === 'incomplete'
          ? null
          : (index === 0 ? hole.team1BestNet : hole.team2BestNet);
        return {
          sequence: hole.sequence,
          hole: hole.displayHoleNumber ?? hole.sequence,
          par: hole.par,
          gross: best,
          net: best,
          strokes: 0,
          kept: null as boolean | null,
          strokeIndex: null as number | null,
          players: lines.map(line => ({
            name: line.displayName,
            gross: line.gross,
            net: line.net,
            strokes: line.strokes,
          })),
        };
      });

    const lastHole = latestPlayedHole(card, start);

    return {
      rank: index + 1,
      competitorId: side.team.teamId,
      kind: 'team' as const,
      name: side.team.name,
      detailName: detailName(bundle, 'team', side.team.teamId, side.team.name),
      thru: state.holesCompleted,
      total: null as number | null,
      toPar: null as number | null,
      lastHole,
      finished: state.matchComplete,
      keeps: null,
      memberUserIds: members.ids,
      faces: members.faces,
      card,
      matchPosition: label,
      matchWinner: state.winningTeamId === side.team.teamId,
    };
  });
}

function leaderboardRows(bundle: Bundle) {
  if (bundle.holes.length === 0) return [];
  if (bundle.game.format === 'best_ball_match') return matchLeaderboardRows(bundle);
  if (bundle.game.format === 'gauntlet') return gauntletLeaderboardRows(bundle);
  const format = bundle.game.format;
  const scored = scoreRound(
    format,
    holeSetups(bundle),
    bundle.ladder,
    playerSetups(bundle),
    teamSetups(bundle),
    grossesFor(bundle),
    bundle.game.handicapAllowance
  );
  const ranked = orderLeaderboard(combineRounds([scored], format).map(row => {
    const group = groupForCompetitor(bundle, row.kind, row.competitorId);
    return {
      ...row,
      teeTimeSort: group?.teeTime ?? null,
      startingHole: groupsRequired(bundle.players.length)
        ? (group?.startingHole ?? effectiveStart(bundle))
        : effectiveStart(bundle),
    };
  }));
  return ranked.map(row => {
    const { teeTimeSort: _tee, card, ...rest } = row;
    const startingHole = rest.startingHole ?? null;
    const played = orderFromStartingHole(card ?? [], startingHole).filter(hole =>
      hole.gross != null || hole.players.some(player => player.gross != null)
    );
    const members = memberUsers(bundle, rest.kind, rest.competitorId);
    return {
      rank: rest.rank,
      competitorId: rest.competitorId,
      kind: rest.kind,
      name: rest.name,
      detailName: detailName(bundle, rest.kind, rest.competitorId, rest.name),
      thru: rest.thru,
      total: rest.total,
      toPar: rest.toPar,
      lastHole: latestPlayedHole(card ?? [], startingHole) ?? rest.lastHole,
      finished: rest.finished,
      keeps: rest.keeps,
      memberUserIds: members.ids,
      faces: members.faces,
      card: played,
    };
  });
}

function scorecardFor(bundle: Bundle, access: Access, requestedGroupId: number | null, fullCard = false) {
  const scope = resolveScope(bundle, access, requestedGroupId, fullCard);
  const format = bundle.game.format;
  const match = format === 'best_ball_match' ? computeMatch(bundle) : null;
  const gauntlet = format === 'gauntlet' ? computeGauntlet(bundle) : null;
  const players = playerSetups(bundle).filter(player => scope.playerIds.includes(player.userId));
  const teams = teamSetups(bundle).filter(team => scope.teamIds.includes(team.teamId));
  let holes: Array<{
    sequence: number;
    par: number;
    displayHoleNumber: number | null;
    teeName: string;
    teeColor: string | null;
    lines: Array<{
      playerId: number | null;
      teamId: number | null;
      displayName: string;
      teamName: string | null;
      gross: number | null;
      strokes: number;
      net: number | null;
      kept: boolean | null;
      winningBall?: boolean;
    }>;
    matchResult?: string;
    isPostMatch?: boolean;
    gauntletResult?: string;
    gauntletOpponent?: string | null;
    isPostGauntlet?: boolean;
  }> = [];

  if (scope.playerIds.length > 0 || scope.teamIds.length > 0) {
    if (format === 'best_ball_match') {
      if (match) {
        const tee = bundle.ladder[0];
        holes = match.holes.map(hole => {
          const setup = bundle.holes.find(item => item.sequence === hole.sequence);
          const lines = [...hole.team1, ...hole.team2].map(line => {
            const teamId = teamIdFor(bundle, line.playerId);
            return {
              playerId: line.playerId,
              teamId,
              displayName: line.displayName,
              teamName: teamId == null ? null : bundle.teams.find(team => team.id === teamId)?.name ?? null,
              gross: line.gross,
              strokes: line.strokes,
              net: line.net,
              kept: null as boolean | null,
              winningBall: hole.result !== 'halved' && hole.result !== 'incomplete'
                && hole.winningPlayerIds.includes(line.playerId),
            };
          }).filter(line => scope.playerIds.includes(line.playerId));
          return {
            sequence: hole.sequence,
            par: setup?.par ?? hole.par,
            displayHoleNumber: hole.displayHoleNumber,
            teeName: tee?.name ?? '',
            teeColor: tee?.hexColorCode ?? null,
            lines,
            matchResult: hole.result,
            isPostMatch: hole.isPostMatch,
          };
        });
      }
    } else {
      holes = mergeGroupHoles(scoreRound(
        format,
        holeSetups(bundle),
        bundle.ladder,
        players,
        teams,
        grossesFor(bundle),
        bundle.game.handicapAllowance
      )).map(hole => ({
        sequence: hole.sequence,
        par: hole.par,
        displayHoleNumber: hole.displayHoleNumber,
        teeName: hole.teeName,
        teeColor: hole.teeColor,
        lines: hole.lines.map(line => ({
          playerId: line.userId,
          teamId: line.teamId,
          displayName: line.displayName,
          teamName: line.teamId == null ? null : bundle.teams.find(team => team.id === line.teamId)?.name ?? null,
          gross: line.gross,
          strokes: line.strokes,
          net: line.net,
          kept: line.kept,
        })),
      }));
      if (gauntlet) {
        holes = holes.map(hole => {
          const result = gauntlet.holes.find(item => item.sequence === hole.sequence);
          return {
            ...hole,
            gauntletResult: result?.result,
            gauntletOpponent: result?.opponentName ?? null,
            isPostGauntlet: result?.isPostGauntlet ?? false,
          };
        });
      }
    }
  }

  const groups = bundle.groups.map(group => ({
    groupId: group.id,
    teeTime: formatTeeTime(group.teeTime),
    startingHole: group.startingHole,
    names: group.members.map(member => member.displayName).join(', '),
    thru: groupThru(bundle, group),
    own: scope.ownGroupId === group.id,
  }));

  let notice = scope.notice;
  if (!notice && format === 'best_ball_match' && !matchReady(bundle) && bundle.holes.length > 0) {
    notice = 'Seat two teams as 2 vs 2 or 2 vs 1 before scoring.';
  }
  if (!notice && format === 'gauntlet') {
    notice = gauntletNotice(bundle);
  }

  return {
    host: access.role === 'host',
    teamGross: isTeamGrossFormat(format),
    oceans6: isKeepFormat(format),
    oceans11: format === 'oceans_11',
    matchPlay: format === 'best_ball_match',
    gauntlet: format === 'gauntlet',
    holes,
    teams: bundle.teams.map(team => ({ teamId: team.id, name: team.name })),
    groups,
    canPickGroup: scope.canPickGroup,
    canSwitchGroup: access.role === 'host' && groupsRequired(bundle.players.length) && bundle.groups.length > 0,
    groupId: scope.groupId,
    ownGroupId: scope.ownGroupId,
    startingHole: scope.startingHole,
    notice,
    match: match
      ? {
          team1HolesWon: match.team1HolesWon,
          team2HolesWon: match.team2HolesWon,
          holesHalved: match.holesHalved,
          matchComplete: match.matchComplete,
          finalResult: match.finalResult,
          status: match.status,
          team1Position: match.team1.position,
          team2Position: match.team2.position,
          team1Name: match.team1.name,
          team2Name: match.team2.name,
        }
      : null,
    gauntletBoard: gauntlet
      ? {
          victories: gauntlet.victories,
          status: gauntlet.status,
          complete: gauntlet.complete,
          currentMatchup: gauntletMatchupCopy(gauntlet).currentMatchup,
          explanation: gauntletMatchupCopy(gauntlet).explanation,
          runnerName: gauntlet.runnerName,
          currentChallengerName: gauntlet.currentChallengerName,
        }
      : null,
  };
}

function resolveScope(bundle: Bundle, access: Access, requestedGroupId: number | null, fullCard = false): Scope {
  const own = access.playerId == null ? null : groupForPlayer(bundle, access.playerId);
  const empty: Scope = {
    notice: null,
    canPickGroup: false,
    groupId: null,
    ownGroupId: own?.id ?? null,
    startingHole: null,
    playerIds: [],
    teamIds: [],
  };
  if (bundle.holes.length === 0) {
    return { ...empty, notice: fullCard ? 'Save the course to see the card' : 'Save the course before entering scores' };
  }
  if (bundle.players.length === 0) {
    return { ...empty, notice: 'Add players before scoring' };
  }
  if (bundle.game.format === 'gauntlet') {
    const notice = gauntletNotice(bundle);
    if (notice) return { ...empty, notice };
  }
  if (isTeamFormat(bundle.game.format) && !bundle.teams.some(team => team.members.length > 0)) {
    return { ...empty, notice: 'Put players on teams before scoring' };
  }
  if (fullCard || !groupsRequired(bundle.players.length)) {
    const unteamed = isTeamFormat(bundle.game.format)
      && bundle.players.some(player => teamIdFor(bundle, player.id) == null);
    return {
      notice: unteamed ? 'Players who are not on a team are not on this card.' : null,
      canPickGroup: false,
      groupId: null,
      ownGroupId: own?.id ?? null,
      startingHole: effectiveStart(bundle),
      ...idsForField(bundle),
    };
  }
  if (groupsRequired(bundle.players.length)) {
    if (bundle.groups.length === 0) {
      return { ...empty, notice: 'Split the field into groups of four before scoring' };
    }
    if (access.role === 'host' && requestedGroupId == null) {
      return { ...empty, canPickGroup: true };
    }
    const group = access.role === 'host'
      ? bundle.groups.find(item => item.id === requestedGroupId) ?? null
      : own;
    if (!group) {
      if (access.role === 'host') throw new HttpError('Group not found', 404);
      return { ...empty, notice: "The host hasn't put you in a group yet" };
    }
    const ids = idsForGroup(bundle, group);
    return {
      notice: null,
      canPickGroup: false,
      groupId: group.id,
      ownGroupId: own?.id ?? null,
      startingHole: group.startingHole,
      playerIds: ids.playerIds,
      teamIds: ids.teamIds,
    };
  }
  return {
    notice: null,
    canPickGroup: false,
    groupId: null,
    ownGroupId: own?.id ?? null,
    startingHole: effectiveStart(bundle),
    ...idsForField(bundle),
  };
}

function idsForGroup(bundle: Bundle, group: GroupRow) {
  if (isTeamFormat(bundle.game.format)) {
    const teamIds = group.members.flatMap(member => member.teamId == null ? [] : [member.teamId]);
    const playerIds = bundle.teams
      .filter(team => teamIds.includes(team.id))
      .flatMap(team => team.members.map(member => member.playerId));
    return { teamIds, playerIds };
  }
  return {
    teamIds: [] as number[],
    playerIds: group.members.flatMap(member => member.playerId == null ? [] : [member.playerId]),
  };
}

function idsForField(bundle: Bundle) {
  if (isTeamFormat(bundle.game.format)) {
    const teams = bundle.teams.filter(team => team.members.length > 0);
    return {
      teamIds: teams.map(team => team.id),
      playerIds: teams.flatMap(team => team.members.map(member => member.playerId)),
    };
  }
  return { teamIds: [] as number[], playerIds: bundle.players.map(player => player.id) };
}

function scoreInScope(bundle: Bundle, scope: Scope, score: NormalizedScore): boolean {
  if (isTeamGrossFormat(bundle.game.format)) {
    return score.teamId != null && scope.teamIds.includes(score.teamId);
  }
  return score.playerId != null && scope.playerIds.includes(score.playerId);
}

function holeSetups(bundle: Bundle): HoleSetup[] {
  const fallback = bundle.ladder[Math.floor((bundle.ladder.length - 1) / 2)]?.ladderOrder ?? 1;
  return bundle.holes.map(hole => ({
    sequence: hole.sequence,
    par: hole.par,
    strokeIndex: hole.strokeIndex,
    displayHoleNumber: hole.displayHoleNumber,
    defaultLadderOrder: hole.defaultLadderOrder ?? fallback,
  }));
}

function playerSetups(bundle: Bundle): PlayerSetup[] {
  return bundle.players.map(player => ({
    userId: player.id,
    displayName: player.displayName,
    handicapIndex: player.handicapIndex,
    teamId: teamIdFor(bundle, player.id),
  }));
}

function teamSetups(bundle: Bundle): TeamSetup[] {
  return bundle.teams
    .filter(team => team.members.length > 0)
    .map(team => ({ teamId: team.id, name: team.name }));
}

function grossesFor(bundle: Bundle): HoleGross[] {
  return bundle.scores.map(score => ({
    sequence: score.sequence,
    userId: score.playerId,
    teamId: score.teamId,
    gross: score.gross,
    kept: score.kept,
  }));
}

function groupForPlayer(bundle: Bundle, playerId: number): GroupRow | null {
  if (isTeamFormat(bundle.game.format)) {
    const teamId = teamIdFor(bundle, playerId);
    if (teamId == null) return null;
    return bundle.groups.find(group => group.members.some(member => member.teamId === teamId)) ?? null;
  }
  return bundle.groups.find(group => group.members.some(member => member.playerId === playerId)) ?? null;
}

function groupForCompetitor(bundle: Bundle, kind: 'player' | 'team', competitorId: number): GroupRow | null {
  if (kind === 'team') {
    return bundle.groups.find(group => group.members.some(member => member.teamId === competitorId)) ?? null;
  }
  return groupForPlayer(bundle, competitorId);
}

function groupThru(bundle: Bundle, group: GroupRow): number {
  const ids = idsForGroup(bundle, group);
  const sequences = new Set<number>();
  for (const score of bundle.scores) {
    if (score.gross == null) continue;
    if (score.playerId != null && ids.playerIds.includes(score.playerId)) sequences.add(score.sequence);
    if (score.teamId != null && ids.teamIds.includes(score.teamId)) sequences.add(score.sequence);
  }
  return sequences.size;
}

function memberUsers(bundle: Bundle, kind: 'player' | 'team', competitorId: number) {
  const players = kind === 'team'
    ? (bundle.teams.find(team => team.id === competitorId)?.members ?? []).map(member => bundle.players.find(player => player.id === member.playerId)).filter((player): player is PlayerRow => !!player)
    : bundle.players.filter(player => player.id === competitorId);
  return {
    ids: players.flatMap(player => player.userId == null ? [] : [player.userId]),
    faces: players.map(player => ({ name: player.displayName, photo: player.photo })),
  };
}

function detailName(bundle: Bundle, kind: 'player' | 'team', competitorId: number, name: string): string {
  if (kind === 'player') {
    const player = bundle.players.find(item => item.id === competitorId);
    return player ? `${player.displayName} (${handicapLabel(player.handicapIndex)})` : name;
  }
  const team = bundle.teams.find(item => item.id === competitorId);
  if (!team) return name;
  return team.members.map(member => `${member.displayName} (${handicapLabel(member.handicapIndex)})`).join(' / ') || name;
}

function handicapLabel(index: number): string {
  const magnitude = Math.round(Math.abs(Number(index)) * 10) / 10;
  return index < 0 ? `+${magnitude}` : String(magnitude);
}

function seatedPlayers(bundle: Bundle, group: GroupRow): number {
  if (isTeamFormat(bundle.game.format)) {
    return group.members.reduce((sum, member) => {
      if (member.teamId == null) return sum;
      const team = bundle.teams.find(item => item.id === member.teamId);
      return sum + (team?.members.length ?? 0);
    }, 0);
  }
  return group.members.length;
}

function teamIdFor(bundle: Bundle, playerId: number): number | null {
  const team = bundle.teams.find(item => item.members.some(member => member.playerId === playerId));
  return team?.id ?? null;
}

function playerHasScores(bundle: Bundle, playerId: number): boolean {
  const teamId = teamIdFor(bundle, playerId);
  return bundle.scores.some(score =>
    score.gross != null && (score.playerId === playerId || (teamId != null && score.teamId === teamId))
  );
}

function hasScores(bundle: Bundle): boolean {
  return bundle.scores.some(score => score.gross != null);
}

function assertTeamFormat(bundle: Bundle) {
  if (!isTeamFormat(bundle.game.format)) throw new HttpError('This format does not use teams');
}

function requirePlayer(bundle: Bundle, playerId: number): PlayerRow {
  const player = bundle.players.find(item => item.id === playerId);
  if (!player) throw new HttpError('Player not found', 404);
  return player;
}

function requireTeam(bundle: Bundle, teamId: number): TeamRow {
  const team = bundle.teams.find(item => item.id === teamId);
  if (!team) throw new HttpError('Team not found', 404);
  return team;
}

function requireGroup(bundle: Bundle, groupId: number): GroupRow {
  const group = bundle.groups.find(item => item.id === groupId);
  if (!group) throw new HttpError('Group not found', 404);
  return group;
}

async function refreshTeamName(client: Client, teamId: number) {
  const members = await client.query(
    `
      SELECT p.display_name AS "displayName"
      FROM pickup_team_member m
      JOIN pickup_player p ON p.id = m.player_id
      WHERE m.team_id = $1
      ORDER BY p.display_name, p.id
    `,
    [teamId]
  );
  const name = teamNameFromPlayers(members.rows.map(row => row.displayName)) || 'Team';
  await client.query(`UPDATE pickup_team SET name = $2 WHERE id = $1`, [teamId, name]);
}

async function loadHost(client: Client, gameId: number, userId: number) {
  const loaded = await loadAuthorized(client, gameId, userId);
  if (loaded.access.role !== 'host') throw new HttpError('Only the host can do that', 403);
  return loaded;
}

async function loadAuthorized(client: Client, gameId: number, userId: number) {
  if (!Number.isInteger(gameId) || gameId <= 0) throw new HttpError('Game not found', 404);
  const bundle = await loadBundle(client, gameId);
  const access = accessFor(bundle, userId);
  if (!access) throw new HttpError('Game not found', 404);
  return { bundle, access };
}

function accessFor(bundle: Bundle, userId: number): Access | null {
  const player = bundle.players.find(item => item.userId === userId) ?? null;
  if (bundle.game.hostUserId === userId) return { role: 'host', playerId: player?.id ?? null };
  if (player) return { role: 'player', playerId: player.id };
  return null;
}

async function loadBundle(client: Client, gameId: number): Promise<Bundle> {
  const gameResult = await client.query(
    `
      SELECT g.id, g.host_user_id AS "hostUserId", u.display_name AS "hostName",
             g.name, g.play_date::text AS "playDate", g.format,
             g.team_size AS "teamSize", g.handicap_allowance::float AS "handicapAllowance",
             g.facility_id AS "facilityId", g.course_configuration_id AS "courseConfigurationId",
             g.gauntlet_runner_player_id AS "gauntletRunnerPlayerId",
             g.gauntlet_challenger_1_id AS "gauntletChallenger1Id",
             g.gauntlet_challenger_2_id AS "gauntletChallenger2Id",
             g.gauntlet_challenger_3_id AS "gauntletChallenger3Id"
      FROM pickup_game g
      JOIN app_user u ON u.id = g.host_user_id
      WHERE g.id = $1
    `,
    [gameId]
  );
  if (gameResult.rows.length === 0) throw new HttpError('Game not found', 404);
  const gameRow = gameResult.rows[0];
  if (!isPickupFormat(gameRow.format)) throw new HttpError('Game not found', 404);

  const round = await client.query(
    `SELECT id, starting_hole AS "startingHole" FROM pickup_round WHERE game_id = $1`,
    [gameId]
  );
  if (round.rows.length === 0) throw new HttpError('Game not found', 404);
  const roundId = Number(round.rows[0].id);
  const startingHole = round.rows[0].startingHole == null ? null : Number(round.rows[0].startingHole);

  const [players, teamRows, memberRows, groupRows, groupMembers, holes, tees, scores] = await Promise.all([
    client.query(
      `
        SELECT p.id, p.user_id AS "userId", p.display_name AS "displayName",
               p.handicap_index::float AS "handicapIndex", u.profile_picture_url AS photo
        FROM pickup_player p
        LEFT JOIN app_user u ON u.id = p.user_id
        WHERE p.game_id = $1
        ORDER BY p.display_name, p.id
      `,
      [gameId]
    ),
    client.query(
      `SELECT id, name FROM pickup_team WHERE game_id = $1 ORDER BY id`,
      [gameId]
    ),
    client.query(
      `
        SELECT m.team_id AS "teamId", m.player_id AS "playerId",
               p.display_name AS "displayName", p.handicap_index::float AS "handicapIndex"
        FROM pickup_team_member m
        JOIN pickup_team t ON t.id = m.team_id
        JOIN pickup_player p ON p.id = m.player_id
        WHERE t.game_id = $1
        ORDER BY p.display_name
      `,
      [gameId]
    ),
    client.query(
      `
        SELECT id, tee_time::text AS "teeTime", starting_hole AS "startingHole"
        FROM pickup_group
        WHERE game_id = $1
        ORDER BY tee_time NULLS LAST, starting_hole, id
      `,
      [gameId]
    ),
    client.query(
      `
        SELECT m.group_id AS "groupId", m.player_id AS "playerId", m.team_id AS "teamId",
               COALESCE(p.display_name, t.name) AS "displayName"
        FROM pickup_group_member m
        JOIN pickup_group g ON g.id = m.group_id
        LEFT JOIN pickup_player p ON p.id = m.player_id
        LEFT JOIN pickup_team t ON t.id = m.team_id
        WHERE g.game_id = $1
        ORDER BY COALESCE(p.display_name, t.name)
      `,
      [gameId]
    ),
    client.query(
      `
        SELECT h.sequence, h.par, h.stroke_index AS "strokeIndex",
               h.display_hole_number AS "displayHoleNumber", ts.ladder_order AS "defaultLadderOrder"
        FROM pickup_round_hole h
        LEFT JOIN pickup_round_tee_set ts ON ts.id = h.default_tee_set_id
        WHERE h.round_id = $1
        ORDER BY h.sequence
      `,
      [roundId]
    ),
    client.query(
      `
        SELECT ladder_order AS "ladderOrder", name, hex_color_code AS "hexColorCode"
        FROM pickup_round_tee_set
        WHERE round_id = $1
        ORDER BY ladder_order
      `,
      [roundId]
    ),
    client.query(
      `
        SELECT sequence, player_id AS "playerId", team_id AS "teamId", gross, kept
        FROM pickup_score
        WHERE round_id = $1
      `,
      [roundId]
    ),
  ]);

  const teams: TeamRow[] = teamRows.rows.map(team => ({
    id: Number(team.id),
    name: team.name,
    members: memberRows.rows
      .filter(member => Number(member.teamId) === Number(team.id))
      .map(member => ({
        playerId: Number(member.playerId),
        displayName: member.displayName,
        handicapIndex: Number(member.handicapIndex),
      })),
  }));

  const groups: GroupRow[] = groupRows.rows.map(group => ({
    id: Number(group.id),
    teeTime: group.teeTime == null ? null : String(group.teeTime).slice(0, 5),
    startingHole: Number(group.startingHole) || 1,
    members: groupMembers.rows
      .filter(member => Number(member.groupId) === Number(group.id))
      .map(member => ({
        playerId: member.playerId == null ? null : Number(member.playerId),
        teamId: member.teamId == null ? null : Number(member.teamId),
        displayName: member.displayName,
      })),
  }));

  return {
    game: {
      id: Number(gameRow.id),
      hostUserId: Number(gameRow.hostUserId),
      hostName: gameRow.hostName,
      name: gameRow.name,
      playDate: gameRow.playDate,
      format: gameRow.format,
      teamSize: Number(gameRow.teamSize),
      handicapAllowance: Number(gameRow.handicapAllowance),
      facilityId: gameRow.facilityId == null ? null : Number(gameRow.facilityId),
      courseConfigurationId: gameRow.courseConfigurationId == null ? null : Number(gameRow.courseConfigurationId),
      gauntletRunnerPlayerId: gameRow.gauntletRunnerPlayerId == null ? null : Number(gameRow.gauntletRunnerPlayerId),
      gauntletChallengerIds: [
        gameRow.gauntletChallenger1Id == null ? null : Number(gameRow.gauntletChallenger1Id),
        gameRow.gauntletChallenger2Id == null ? null : Number(gameRow.gauntletChallenger2Id),
        gameRow.gauntletChallenger3Id == null ? null : Number(gameRow.gauntletChallenger3Id),
      ],
    },
    roundId,
    players: players.rows.map(player => ({
      id: Number(player.id),
      userId: player.userId == null ? null : Number(player.userId),
      displayName: player.displayName,
      handicapIndex: Number(player.handicapIndex),
      photo: player.photo || null,
    })),
    teams,
    groups,
    holes: holes.rows.map(hole => ({
      sequence: Number(hole.sequence),
      par: Number(hole.par),
      strokeIndex: hole.strokeIndex == null ? null : Number(hole.strokeIndex),
      displayHoleNumber: hole.displayHoleNumber == null ? null : Number(hole.displayHoleNumber),
      defaultLadderOrder: hole.defaultLadderOrder == null ? null : Number(hole.defaultLadderOrder),
    })),
    ladder: tees.rows.map(tee => ({
      ladderOrder: Number(tee.ladderOrder),
      name: tee.name,
      hexColorCode: tee.hexColorCode ?? null,
    })),
    scores: scores.rows.map(score => ({
      sequence: Number(score.sequence),
      playerId: score.playerId == null ? null : Number(score.playerId),
      teamId: score.teamId == null ? null : Number(score.teamId),
      gross: score.gross == null ? null : Number(score.gross),
      kept: score.kept == null ? null : Boolean(score.kept),
    })),
    startingHole,
  };
}

interface NormalizedScore {
  sequence: number;
  playerId: number | null;
  teamId: number | null;
  gross: number | null;
  kept: boolean | null;
}

function normalizeScore(raw: any): NormalizedScore {
  const gross = raw?.gross == null || raw.gross === '' ? null : Number(raw.gross);
  return {
    sequence: Number(raw?.sequence),
    playerId: raw?.playerId == null || raw.playerId === '' ? null : Number(raw.playerId),
    teamId: raw?.teamId == null || raw.teamId === '' ? null : Number(raw.teamId),
    gross: gross == null || Number.isNaN(gross) ? null : gross,
    kept: raw?.kept == null ? null : Boolean(raw.kept),
  };
}

function mergeGrosses(existing: HoleGross[], incoming: HoleGross[]): HoleGross[] {
  const key = (score: HoleGross) => `${score.sequence}:${score.userId ?? ''}:${score.teamId ?? ''}`;
  const map = new Map<string, HoleGross>();
  existing.forEach(score => map.set(key(score), score));
  incoming.forEach(score => map.set(key(score), score));
  return [...map.values()];
}

function formatTeeTime(value: string | null): string {
  if (!value) return 'No tee time';
  const [hourText, minute] = value.slice(0, 5).split(':');
  let hour = Number(hourText);
  if (!Number.isFinite(hour) || !minute) return value;
  const suffix = hour >= 12 ? 'pm' : 'am';
  hour = hour % 12 || 12;
  return `${hour}:${minute} ${suffix}`;
}

function requireFormat(value: unknown): PickupFormat {
  const format = String(value || '');
  if (!isPickupFormat(format)) throw new HttpError('Choose a format');
  return format;
}

function requireName(value: unknown, message: string): string {
  const name = String(value || '').trim();
  if (!name) throw new HttpError(message);
  if (name.length > 80) throw new HttpError('Use a shorter name');
  return name;
}

function requireDate(value: unknown): string {
  const date = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError('Pick a date');
  return date;
}

function readAllowance(value: unknown, fallback: number): number {
  if (value == null || value === '') return fallback;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > 100) {
    throw new HttpError('Handicap allowance must be from 0 to 100');
  }
  return Math.round(amount * 10) / 10;
}

function readHandicap(value: unknown): number {
  let handicap = Number.NaN;
  if (typeof value === 'string' && value.trim().startsWith('+')) {
    const magnitude = Number(value.trim().slice(1));
    handicap = magnitude === 0 ? 0 : -magnitude;
  } else if (value == null || value === '') {
    handicap = 0;
  } else {
    handicap = Number(value);
  }
  if (!Number.isFinite(handicap) || handicap < -10 || handicap > 54) {
    throw new HttpError('Enter a handicap from 0 to 54, or a plus index up to +10');
  }
  return Math.round(handicap * 10) / 10;
}

function readTeeTime(value: unknown): string | null {
  const text = String(value || '').trim();
  if (!text) return null;
  if (!/^\d{2}:\d{2}$/.test(text)) throw new HttpError('Enter a tee time like 08:30');
  return text;
}

function courseHoleNumbers(bundle: Bundle): number[] {
  return bundle.holes.map(hole => hole.displayHoleNumber || hole.sequence);
}

function effectiveStart(bundle: Bundle): number | null {
  const holes = courseHoleNumbers(bundle);
  if (holes.length === 0) return null;
  if (bundle.startingHole != null && holes.includes(bundle.startingHole)) return bundle.startingHole;
  return holes[0];
}

function chosenStart(holes: any[], value: unknown): number | null {
  const numbers = holes.map(hole => {
    const display = hole.displayHoleNumber == null || hole.displayHoleNumber === ''
      ? null
      : Number(hole.displayHoleNumber);
    return display || Number(hole.sequence);
  });
  const hole = Number(value);
  if (numbers.includes(hole)) return hole;
  return numbers[0] ?? null;
}

function readStartingHole(bundle: Bundle, value: unknown): number {
  const hole = Number(value);
  const holes = courseHoleNumbers(bundle);
  if (holes.length > 0) {
    if (!holes.includes(hole)) throw new HttpError('Choose a hole on this course');
    return hole;
  }
  if (!Number.isInteger(hole) || hole < 1) throw new HttpError('Choose a starting hole');
  return hole;
}

function asNumber(value: unknown): number | null {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

async function transaction<T>(client: Client, fn: () => Promise<T>): Promise<T> {
  await client.query('BEGIN');
  try {
    const result = await fn();
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
