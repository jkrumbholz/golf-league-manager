import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ApiService } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import { PickupBoardRow, PickupCardHole, PickupGameDetail, PickupGauntletChallenger } from '../../models/pickup';
import { ShellComponent } from '../../ui/shell.component';
import { FaceComponent } from '../../ui/face.component';

const REFRESH_MS = 30_000;

@Component({
  selector: 'app-game-board',
  standalone: true,
  imports: [RouterLink, ShellComponent, FaceComponent],
  templateUrl: './game-board.component.html',
})
export class GameBoardComponent implements OnInit, OnDestroy {
  gameId = 0;
  detail: PickupGameDetail | null = null;
  openId: number | null = null;
  error = '';
  private timer = 0;

  constructor(private route: ActivatedRoute, private api: ApiService, private auth: AuthService) {}

  async ngOnInit(): Promise<void> {
    this.gameId = Number(this.route.snapshot.paramMap.get('gameId'));
    await this.refresh();
  }

  ngOnDestroy(): void {
    this.stopRefreshing();
  }

  get matchPlay(): boolean {
    return !!this.detail?.game.matchPlay || this.detail?.game.format === 'best_ball_match';
  }

  get gauntletPlay(): boolean {
    return !!this.detail?.game.gauntlet || this.detail?.game.format === 'gauntlet';
  }

  get gauntlet() {
    return this.detail?.gauntlet ?? null;
  }

  get gauntletRunner() {
    return this.gauntlet?.runner ?? null;
  }

  get gauntletProgress(): number {
    return Math.round(((this.gauntlet?.victories ?? 0) / 6) * 100);
  }

  get completedGauntletHoles() {
    return (this.gauntlet?.holes ?? []).filter(hole => hole.result !== 'incomplete');
  }

  gauntletStatusLabel(): string {
    const status = this.gauntlet?.status;
    if (status === 'successful') return 'Successful';
    if (status === 'unsuccessful') return 'Unsuccessful';
    if (status === 'in_progress') return 'In progress';
    return 'Not started';
  }

  slotFilled(challenger: PickupGauntletChallenger, slot: number): boolean {
    return challenger.victories > slot;
  }

  gauntletHoleLabel(hole: { result: string; opponentName: string | null; isPostGauntlet: boolean }): string {
    if (hole.isPostGauntlet || hole.result === 'post') return 'After the Gauntlet';
    if (hole.result === 'win') return `Beat ${hole.opponentName ?? 'Challenger'}`;
    if (hole.result === 'halved') return `Tied ${hole.opponentName ?? 'Challenger'}`;
    if (hole.result === 'loss') return `${hole.opponentName ?? 'Challenger'} held`;
    return '';
  }

  get match() {
    return this.detail?.match?.match ?? null;
  }

  get completedMatchHoles() {
    return (this.match?.holes ?? []).filter(hole => hole.result !== 'incomplete');
  }

  holeResultLabel(result: string): string {
    if (result === 'team1') return this.match?.team1.name ?? 'Team 1';
    if (result === 'team2') return this.match?.team2.name ?? 'Team 2';
    if (result === 'halved') return 'Halved';
    return '';
  }

  holeNumber(hole: { sequence: number; displayHoleNumber: number | null }): number {
    return hole.displayHoleNumber || hole.sequence;
  }

  toggle(row: PickupBoardRow): void {
    this.openId = this.openId === row.competitorId ? null : row.competitorId;
  }

  isOpen(row: PickupBoardRow): boolean {
    return this.openId === row.competitorId;
  }

  isMe(row: PickupBoardRow): boolean {
    const id = this.auth.user()?.id;
    return id != null && row.memberUserIds.includes(id);
  }

  scoreLabel(row: PickupBoardRow): string {
    if (row.matchPosition) return row.matchPosition;
    if (row.toPar != null) return this.toPar(row.toPar);
    if (row.total != null) return String(row.total);
    if (row.lastHole != null || row.finished || row.keeps?.some(item => item.discarded > 0)) return 'NS';
    return '–';
  }

  noScore(row: PickupBoardRow): boolean {
    if (row.matchPosition) return false;
    return row.toPar == null && row.total == null;
  }

  holeLabel(row: PickupBoardRow): string {
    if (row.finished) return 'F';
    if (row.lastHole != null) return String(row.lastHole);
    return '';
  }

  teamCard(row: PickupBoardRow): boolean {
    return row.card.some(hole => hole.players.length > 0);
  }

  private toPar(value: number): string {
    if (value === 0) return 'E';
    return value > 0 ? `+${value}` : `${value}`;
  }

  grossText(hole: PickupCardHole): string {
    if (hole.gross == null) return '–';
    return hole.net != null && hole.net !== hole.gross ? `${hole.gross} (${hole.net})` : String(hole.gross);
  }

  private async refresh(quiet = false): Promise<void> {
    try {
      this.detail = await this.api.post<PickupGameDetail>('game', { id: this.gameId }, { quiet });
      this.error = '';
    } catch (error: unknown) {
      if (!quiet) this.error = error instanceof Error ? error.message : 'Could not load the leaderboard';
    }
    this.syncRefresh();
  }

  private roundFinished(): boolean {
    if (this.matchPlay) {
      return !!this.detail?.match?.match?.matchComplete;
    }
    if (this.gauntletPlay) {
      return !!this.detail?.gauntlet?.complete;
    }
    const rows = this.detail?.leaderboard ?? [];
    return rows.length > 0 && rows.every(row => row.finished);
  }

  private syncRefresh(): void {
    if (!this.detail?.game.courseReady || this.roundFinished()) {
      this.stopRefreshing();
      return;
    }
    if (this.timer) return;
    this.timer = window.setInterval(() => void this.refresh(true), REFRESH_MS);
  }

  private stopRefreshing(): void {
    window.clearInterval(this.timer);
    this.timer = 0;
  }
}
