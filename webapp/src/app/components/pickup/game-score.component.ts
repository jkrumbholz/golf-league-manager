import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import { PickupBoardRow, PickupGameDetail, PickupScoreHole, PickupScoreLine, PickupScorecard } from '../../models/pickup';
import { FaceComponent } from '../../ui/face.component';

interface LineGroup {
  key: string;
  lines: PickupScoreLine[];
}

@Component({
  selector: 'app-game-score',
  standalone: true,
  imports: [RouterLink, FaceComponent],
  templateUrl: './game-score.component.html',
})
export class GameScoreComponent implements OnInit {
  gameId = 0;
  groupId: number | null = null;
  card: PickupScorecard | null = null;
  board: PickupBoardRow[] = [];
  gameName = '';
  holeIndex = 0;
  picking = false;
  sheet: 'leaderboard' | 'scorecard' | null = null;
  error = '';
  saving = false;
  private baseline: Array<{ gross: number | null; kept: boolean | null }> = [];
  private chain: Promise<boolean> = Promise.resolve(true);
  private requestedHole: number | null = null;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private api: ApiService,
    private auth: AuthService
  ) {}

  async ngOnInit(): Promise<void> {
    this.gameId = Number(this.route.snapshot.paramMap.get('gameId'));
    const requested = Number(this.route.snapshot.queryParamMap.get('group'));
    if (Number.isInteger(requested) && requested > 0) this.groupId = requested;
    const hole = Number(this.route.snapshot.queryParamMap.get('hole'));
    if (Number.isInteger(hole) && hole > 0) this.requestedHole = hole;
    await this.load();
    this.place();
    this.capture();
    this.applyForced();
  }

  get hole(): PickupScoreHole | null {
    return this.card?.holes[this.holeIndex] ?? null;
  }

  get backTo(): unknown[] {
    return ['/games', this.gameId];
  }

  get onFirstHole(): boolean {
    return this.playOrder().indexOf(this.holeIndex) <= 0;
  }

  get onLastHole(): boolean {
    const order = this.playOrder();
    return order.indexOf(this.holeIndex) >= order.length - 1;
  }

  get nextLabel(): string {
    return this.onLastHole ? 'Complete Round' : 'Next Hole';
  }

  get needsDecision(): boolean {
    return this.keepGame && !!this.hole?.lines.some(line => line.gross != null && line.kept == null);
  }

  get keepGame(): boolean {
    return !!this.card?.oceans6;
  }

  courseHole(hole: PickupScoreHole): number {
    return hole.displayHoleNumber || hole.sequence;
  }

  get startNote(): string {
    const holes = this.card?.holes ?? [];
    const start = this.card?.startingHole;
    if (start == null || holes.length === 0) return '';
    const first = this.courseHole(holes[0]);
    if (start === first) return '';
    return `Starting on hole ${start}.`;
  }

  get tickerRows(): PickupBoardRow[] {
    return this.board;
  }

  get tickerDuration(): string {
    return `${Math.max(36, this.tickerRows.length * 7)}s`;
  }

  placeLabel(row: PickupBoardRow): string {
    if (this.card?.matchPlay || this.card?.gauntlet) return '';
    const tied = this.board.some(item => item !== row && item.rank === row.rank && (item.toPar != null || item.total != null));
    return tied ? `T${row.rank})` : `${row.rank})`;
  }

  isMe(row: PickupBoardRow): boolean {
    const id = this.auth.user()?.id;
    return id != null && row.memberUserIds.includes(id);
  }

  rowScore(row: PickupBoardRow): string {
    if (row.matchPosition) return row.matchPosition;
    if (row.toPar != null) {
      if (row.toPar === 0) return 'E';
      return row.toPar > 0 ? `+${row.toPar}` : `−${Math.abs(row.toPar)}`;
    }
    if (row.total != null) return String(row.total);
    return '–';
  }

  get matchNote(): string {
    const gauntlet = this.card?.gauntletBoard;
    if (gauntlet) {
      if (gauntlet.status === 'successful') return 'Gauntlet complete — 6/6';
      if (gauntlet.status === 'unsuccessful') return `Round over — ${gauntlet.victories}/6`;
      return gauntlet.currentMatchup || '';
    }
    const match = this.card?.match;
    if (!match) return '';
    if (match.matchComplete && match.finalResult) {
      if (match.finalResult === 'A/S') return 'Match halved — A/S';
      return `Match over: ${match.finalResult}`;
    }
    if (match.team1Position === 'A/S' || match.team2Position === 'A/S') return 'A/S';
    return match.team1Position || match.team2Position || '';
  }

  get matchProgress(): string {
    const gauntlet = this.card?.gauntletBoard;
    if (gauntlet) {
      if (gauntlet.complete) return `${gauntlet.runnerName}: ${gauntlet.victories}/6`;
      return gauntlet.explanation || `${gauntlet.runnerName}: ${gauntlet.victories}/6`;
    }
    const match = this.card?.match;
    if (!match) return '';
    return `${match.team1Name}: ${match.team1HolesWon} · ${match.team2Name}: ${match.team2HolesWon} · Halved: ${match.holesHalved}`;
  }

  openSheet(tab: 'leaderboard' | 'scorecard'): void {
    this.sheet = tab;
  }

  closeSheet(): void {
    this.sheet = null;
  }

  gripDown(event: PointerEvent): void {
    const start = event.clientY;
    const move = (pointer: PointerEvent) => {
      if (pointer.clientY - start > 70) {
        this.closeSheet();
        window.removeEventListener('pointermove', move);
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  async jumpTo(hole: PickupScoreHole): Promise<void> {
    const index = this.card?.holes.indexOf(hole) ?? -1;
    if (index < 0 || !(await this.flush())) return;
    this.holeIndex = index;
    this.sheet = null;
    this.capture();
    this.applyForced();
  }

  nines(): PickupScoreHole[][] {
    if (!this.card) return [];
    const front = this.card.holes.filter(hole => {
      const number = this.courseHole(hole);
      return number >= 1 && number <= 9;
    });
    const back = this.card.holes.filter(hole => {
      const number = this.courseHole(hole);
      return number >= 10 && number <= 18;
    });
    const extra = this.card.holes.filter(hole => this.courseHole(hole) > 18);
    return [front, back, extra].filter(nine => nine.length > 0);
  }

  nineColumns(nine: PickupScoreHole[]): string {
    return `88px repeat(${nine.length}, 44px)`;
  }

  sheetRows(): Array<{ key: string; name: string }> {
    if (!this.card) return [];
    const seen = new Map<string, string>();
    for (const hole of this.card.holes) {
      for (const line of hole.lines) {
        const key = this.lineKey(line);
        if (!seen.has(key)) seen.set(key, line.displayName);
      }
    }
    return [...seen.entries()].map(([key, name]) => ({ key, name }));
  }

  lineOn(hole: PickupScoreHole, key: string): PickupScoreLine | null {
    return hole.lines.find(line => this.lineKey(line) === key) ?? null;
  }

  isUnder(hole: PickupScoreHole, key: string): boolean {
    const gross = this.lineOn(hole, key)?.gross;
    return gross != null && gross < hole.par;
  }

  isOver(hole: PickupScoreHole, key: string): boolean {
    const gross = this.lineOn(hole, key)?.gross;
    return gross != null && gross > hole.par;
  }

  sheetDots(hole: PickupScoreHole, key: string): number[] {
    const line = this.lineOn(hole, key);
    return line ? this.strokeDots(line) : [];
  }

  sheetGive(hole: PickupScoreHole, key: string): string {
    const strokes = this.lineOn(hole, key)?.strokes ?? 0;
    return strokes < 0 ? this.givenMarks(strokes) : '';
  }

  private lineKey(line: PickupScoreLine): string {
    return line.playerId != null ? `p${line.playerId}` : `t${line.teamId ?? 0}`;
  }

  scoreGroups(hole: PickupScoreHole): LineGroup[] {
    const groups: LineGroup[] = [];
    for (const line of hole.lines) {
      const key = line.teamId != null ? `t${line.teamId}` : `p${line.playerId ?? 0}`;
      let group = groups.find(item => item.key === key);
      if (!group) {
        group = { key, lines: [] };
        groups.push(group);
      }
      group.lines.push(line);
    }
    return groups;
  }

  groupHasScore(group: LineGroup): boolean {
    return group.lines.some(line => line.gross != null);
  }

  cardName(group: LineGroup): string {
    if (group.lines.length === 1 && group.lines[0].playerId != null && group.lines[0].teamId == null) {
      return group.lines[0].displayName;
    }
    const teamId = group.lines[0]?.teamId;
    return this.card?.teams.find(team => team.teamId === teamId)?.name || group.lines[0]?.displayName || 'Team';
  }

  resultLabel(line: PickupScoreLine): string {
    if (line.gross == null || !this.hole) return 'Tap + to start at par';
    const diff = line.gross - this.hole.par;
    if (diff === 0) return 'Par';
    if (diff === -1) return 'Birdie';
    if (diff === -2) return 'Eagle';
    if (diff <= -3) return 'Albatross';
    if (diff === 1) return 'Bogey';
    if (diff === 2) return 'Double bogey';
    if (diff === 3) return 'Triple bogey';
    return `${diff} over`;
  }

  strokeDots(line: PickupScoreLine): number[] {
    return Array.from({ length: Math.max(0, line.strokes) }, (_, index) => index);
  }

  givenMarks(count: number): string {
    return '+'.repeat(Math.abs(count));
  }

  bump(line: PickupScoreLine, delta: number): void {
    const par = this.hole?.par ?? 4;
    const next = line.gross == null ? par : line.gross + delta;
    if (next < 1 || next > 20) return;
    line.gross = next;
    line.net = next - line.strokes;
    this.applyForced();
  }

  clearGroup(group: LineGroup): void {
    if (group.lines.some(line => this.decisionLocked(line))) return;
    for (const line of group.lines) {
      line.gross = null;
      line.net = null;
      line.kept = null;
    }
    this.applyForced();
  }

  decisionLocked(line: PickupScoreLine): boolean {
    if (!this.keepGame || this.card?.host) return false;
    const index = this.hole?.lines.indexOf(line) ?? -1;
    return index >= 0 && this.baseline[index]?.kept != null;
  }

  setKept(line: PickupScoreLine, kept: boolean): void {
    if (this.decisionLocked(line)) return;
    if (line.gross == null) {
      this.error = 'Enter the gross score first.';
      return;
    }
    this.error = '';
    line.kept = kept;
  }

  keepTally(playerId: number | null): Array<{ par: number; need: number; kept: number; discarded: number }> {
    if (this.card?.oceans11) {
      return [{
        par: 0,
        need: 11,
        kept: this.keptAny(playerId),
        discarded: this.discardedAny(playerId),
      }];
    }
    return [3, 4, 5].map(par => ({
      par,
      need: this.quota(par),
      kept: this.keptCount(par, playerId),
      discarded: this.discardedCount(par, playerId),
    }));
  }

  keepLabel(par: number): string {
    return par ? `Par ${par}` : 'Holes';
  }

  canKeep(par: number, playerId: number | null): boolean {
    if (this.card?.oceans11) return this.keptAny(playerId) < 11;
    const quota = this.quota(par);
    return quota > 0 && this.keptCount(par, playerId) < quota;
  }

  canDiscard(par: number, sequence: number, playerId: number | null): boolean {
    if (!this.card || playerId == null) return false;
    if (this.card.oceans11) {
      const stillAvailable = this.card.holes.filter(hole => {
        if (hole.sequence === sequence) return false;
        const line = hole.lines.find(item => item.playerId === playerId);
        return line?.kept !== false;
      }).length;
      return stillAvailable >= 11;
    }
    const quota = this.quota(par);
    if (!quota) return false;
    const stillAvailable = this.card.holes.filter(hole => {
      if (hole.par !== par || hole.sequence === sequence) return false;
      const line = hole.lines.find(item => item.playerId === playerId);
      return line?.kept !== false;
    }).length;
    return stillAvailable >= quota;
  }

  async previous(): Promise<void> {
    if (this.onFirstHole) return;
    if (!await this.flush()) return;
    const order = this.playOrder();
    const at = order.indexOf(this.holeIndex);
    this.holeIndex = order[Math.max(0, at - 1)];
    this.capture();
    this.applyForced();
  }

  async next(): Promise<void> {
    if (this.needsDecision) return;
    if (!await this.flush()) return;
    if (this.onLastHole) {
      await this.router.navigate(['/games', this.gameId, 'board']);
      return;
    }
    const order = this.playOrder();
    const at = order.indexOf(this.holeIndex);
    this.holeIndex = order[Math.min(order.length - 1, at + 1)];
    this.capture();
    this.applyForced();
  }

  async pickGroup(groupId: number): Promise<void> {
    if (!await this.flush()) return;
    this.groupId = groupId;
    this.picking = false;
    await this.load();
    this.place();
    this.capture();
    this.applyForced();
  }

  openPicker(): void {
    this.picking = true;
  }

  private async load(): Promise<void> {
    this.error = '';
    try {
      const detail = await this.api.post<PickupGameDetail>('game', {
        id: this.gameId,
        scorecard: true,
        groupId: this.groupId,
      });
      this.applyDetail(detail);
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not load the card';
    }
  }

  private applyDetail(detail: PickupGameDetail): void {
    this.gameName = detail.game.name;
    this.board = detail.leaderboard ?? [];
    this.applyCard(detail.scorecard);
  }

  private applyCard(card: PickupScorecard | null): void {
    this.card = card;
    this.groupId = card?.groupId ?? this.groupId;
  }

  private playOrder(): number[] {
    const count = this.card?.holes.length ?? 0;
    if (count === 0 || !this.card) return [];
    const start = this.card.startingHole;
    const startIndex = start == null ? 0 : this.card.holes.findIndex(hole => this.courseHole(hole) === start);
    const first = startIndex >= 0 ? startIndex : 0;
    return Array.from({ length: count }, (_, offset) => (first + offset) % count);
  }

  private place(): void {
    if (!this.card) return;
    if (this.card.canPickGroup && this.card.groupId == null) {
      this.picking = true;
      return;
    }
    const found = this.requestedHole == null
      ? -1
      : this.card.holes.findIndex(hole => this.courseHole(hole) === this.requestedHole);
    this.holeIndex = found >= 0 ? found : this.nextOpenHole();
  }

  private nextOpenHole(): number {
    const order = this.playOrder();
    if (order.length === 0 || !this.card) return 0;
    let lastPlayed = -1;
    order.forEach((index, step) => {
      if (this.card!.holes[index].lines.some(line => line.gross != null)) lastPlayed = step;
    });
    if (lastPlayed < 0) return order[0];
    if (lastPlayed >= order.length - 1) return order[lastPlayed];
    return order[lastPlayed + 1];
  }

  private quota(par: number): number {
    if (par === 3 || par === 5) return 1;
    if (par === 4) return 4;
    return 0;
  }

  private keptCount(par: number, playerId: number | null): number {
    if (!this.card) return 0;
    return this.card.holes.filter(hole => hole.par === par && hole.lines.some(line => line.playerId === playerId && line.kept === true)).length;
  }

  private discardedCount(par: number, playerId: number | null): number {
    if (!this.card) return 0;
    return this.card.holes.filter(hole => hole.par === par && hole.lines.some(line => line.playerId === playerId && line.kept === false)).length;
  }

  private keptAny(playerId: number | null): number {
    if (!this.card) return 0;
    return this.card.holes.filter(hole => hole.lines.some(line => line.playerId === playerId && line.kept === true)).length;
  }

  private discardedAny(playerId: number | null): number {
    if (!this.card) return 0;
    return this.card.holes.filter(hole => hole.lines.some(line => line.playerId === playerId && line.kept === false)).length;
  }

  private applyForced(): void {
    if (!this.keepGame || !this.hole) return;
    for (const line of this.hole.lines) {
      if (line.kept != null || line.playerId == null) continue;
      if (!this.canKeep(this.hole.par, line.playerId)) line.kept = false;
      else if (!this.canDiscard(this.hole.par, this.hole.sequence, line.playerId)) line.kept = true;
    }
  }

  private capture(): void {
    this.baseline = (this.hole?.lines ?? []).map(line => ({ gross: line.gross, kept: line.kept }));
  }

  private get dirty(): boolean {
    return !!this.hole?.lines.some((line, index) => {
      const saved = this.baseline[index];
      if (!saved) return line.gross != null || line.kept != null;
      return saved.gross !== line.gross || saved.kept !== line.kept;
    });
  }

  private queueSave(): void {
    this.chain = this.chain.then(() => this.writeHole());
  }

  private async flush(): Promise<boolean> {
    const ok = await this.chain;
    if (!ok) return false;
    if (!this.dirty) return true;
    this.queueSave();
    return this.chain;
  }

  private async writeHole(): Promise<boolean> {
    if (!this.hole || !this.dirty) return true;
    this.saving = true;
    this.error = '';
    const holeIndex = this.holeIndex;
    const sequence = this.hole.sequence;
    const local = this.hole.lines.map(line => ({ ...line }));
    const scores = local.flatMap((line, index) => {
      const saved = this.baseline[index];
      if (saved && saved.gross === line.gross && saved.kept === line.kept) return [];
      return [{
        sequence,
        playerId: line.playerId,
        teamId: line.teamId,
        gross: line.gross,
        kept: line.kept,
      }];
    });
    try {
      const saved = await this.api.put<PickupGameDetail>('game', {
        id: this.gameId,
        action: 'saveScores',
        groupId: this.groupId,
        scores,
      }, { quiet: true });
      this.applyDetail(saved);
      this.holeIndex = holeIndex;
      this.capture();
      this.hole?.lines.forEach((line, index) => {
        const want = local[index];
        if (!want) return;
        if (want.gross !== line.gross || want.kept !== line.kept) {
          line.gross = want.gross;
          line.kept = want.kept;
          line.net = want.net;
        }
      });
      return true;
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not save the score';
      return false;
    } finally {
      this.saving = false;
    }
  }
}
