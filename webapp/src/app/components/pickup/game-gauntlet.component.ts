import { Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { ApiService } from '../../services/api.service';
import { PickupGameDetail, PickupPlayer } from '../../models/pickup';
import { ShellComponent } from '../../ui/shell.component';
import { FaceComponent } from '../../ui/face.component';

@Component({
  selector: 'app-game-gauntlet',
  standalone: true,
  imports: [ShellComponent, FaceComponent],
  templateUrl: './game-gauntlet.component.html',
})
export class GameGauntletComponent implements OnInit {
  gameId = 0;
  detail: PickupGameDetail | null = null;
  runnerPlayerId: number | null = null;
  challengerPlayerIds: number[] = [];
  error = '';
  busy = false;

  constructor(private route: ActivatedRoute, private api: ApiService) {}

  async ngOnInit(): Promise<void> {
    this.gameId = Number(this.route.snapshot.paramMap.get('gameId'));
    await this.load();
  }

  get host(): boolean {
    return this.detail?.role === 'host';
  }

  get locked(): boolean {
    return !!this.detail?.game.scored || !!this.detail?.gauntlet?.locked;
  }

  get players(): PickupPlayer[] {
    return this.detail?.players ?? [];
  }

  get remaining(): PickupPlayer[] {
    return this.players.filter(player =>
      player.playerId !== this.runnerPlayerId && !this.challengerPlayerIds.includes(player.playerId)
    );
  }

  nameOf(playerId: number | null): string {
    return this.players.find(player => player.playerId === playerId)?.displayName ?? 'Open';
  }

  photoOf(playerId: number | null): string | null {
    return this.players.find(player => player.playerId === playerId)?.photo ?? null;
  }

  chooseRunner(playerId: number): void {
    if (!this.host || this.locked || this.busy) return;
    this.runnerPlayerId = playerId;
    this.challengerPlayerIds = this.challengerPlayerIds.filter(id => id !== playerId);
  }

  addChallenger(playerId: number): void {
    if (!this.host || this.locked || this.busy) return;
    if (playerId === this.runnerPlayerId) return;
    if (this.challengerPlayerIds.includes(playerId) || this.challengerPlayerIds.length >= 3) return;
    this.challengerPlayerIds = [...this.challengerPlayerIds, playerId];
  }

  removeChallenger(playerId: number): void {
    if (!this.host || this.locked || this.busy) return;
    this.challengerPlayerIds = this.challengerPlayerIds.filter(id => id !== playerId);
  }

  moveChallenger(index: number, delta: number): void {
    if (!this.host || this.locked || this.busy) return;
    const next = index + delta;
    if (next < 0 || next >= this.challengerPlayerIds.length) return;
    const copy = [...this.challengerPlayerIds];
    const [item] = copy.splice(index, 1);
    copy.splice(next, 0, item);
    this.challengerPlayerIds = copy;
  }

  get canSave(): boolean {
    return this.host && !this.locked && this.runnerPlayerId != null && this.challengerPlayerIds.length === 3;
  }

  async save(): Promise<void> {
    if (!this.canSave || this.runnerPlayerId == null) return;
    this.busy = true;
    this.error = '';
    try {
      this.detail = await this.api.put<PickupGameDetail>('game', {
        id: this.gameId,
        action: 'setGauntlet',
        runnerPlayerId: this.runnerPlayerId,
        challengerPlayerIds: this.challengerPlayerIds,
      });
      this.readSetup();
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not save the Gauntlet setup';
    } finally {
      this.busy = false;
    }
  }

  private async load(): Promise<void> {
    try {
      this.detail = await this.api.post<PickupGameDetail>('game', { id: this.gameId });
      this.readSetup();
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not load the Gauntlet setup';
    }
  }

  private readSetup(): void {
    this.runnerPlayerId = this.detail?.gauntlet?.runnerPlayerId ?? null;
    this.challengerPlayerIds = (this.detail?.gauntlet?.challengerPlayerIds ?? [])
      .filter((id): id is number => id != null);
  }
}
