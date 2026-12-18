import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ApiService } from '../../services/api.service';
import { formatHandicapIndex, parseHandicapIndex } from '../../models/handicap';
import { PickupFavorite, PickupGameDetail, PickupLeagueGroup } from '../../models/pickup';
import { ShellComponent } from '../../ui/shell.component';
import { FaceComponent } from '../../ui/face.component';

type PlayerTab = 'favorites' | 'players' | 'guest';

@Component({
  selector: 'app-game-players',
  standalone: true,
  imports: [FormsModule, ShellComponent, FaceComponent],
  templateUrl: './game-players.component.html',
})
export class GamePlayersComponent implements OnInit {
  gameId = 0;
  detail: PickupGameDetail | null = null;
  tab: PlayerTab = 'players';
  leagues: PickupLeagueGroup[] = [];
  firstName = '';
  lastName = '';
  handicap = '0';
  error = '';
  busy = false;
  readonly handicapText = formatHandicapIndex;

  constructor(private route: ActivatedRoute, private router: Router, private api: ApiService) {}

  async ngOnInit(): Promise<void> {
    this.gameId = Number(this.route.snapshot.paramMap.get('gameId'));
    await this.load();
    if (!this.host) return;
    if (this.favoritesToAdd.length > 0) this.tab = 'favorites';
    await this.loadLeagues();
  }

  get host(): boolean {
    return this.detail?.role === 'host';
  }

  get favorites(): PickupFavorite[] {
    return this.detail?.favorites ?? [];
  }

  get favoritesToAdd(): PickupFavorite[] {
    return this.favorites.filter(favorite => !this.inGame(favorite.userId));
  }

  async addAllFavorites(): Promise<void> {
    await this.run(() => this.api.put<PickupGameDetail>('game', {
      id: this.gameId,
      action: 'addFavorites',
    }));
  }

  async markFavorite(userId: number, on: boolean): Promise<void> {
    await this.run(() => this.api.put<PickupGameDetail>('game', {
      id: this.gameId,
      action: 'setFavorite',
      userId,
      favorite: on,
    }));
  }

  async addUser(userId: number): Promise<void> {
    await this.run(() => this.api.put<PickupGameDetail>('game', {
      id: this.gameId,
      action: 'addPlayer',
      userId,
    }));
  }

  async addGuest(): Promise<void> {
    const handicapIndex = parseHandicapIndex(this.handicap);
    if (!this.firstName.trim() || !this.lastName.trim()) {
      this.error = 'First name and last name are required';
      return;
    }
    if (handicapIndex == null) {
      this.error = 'Enter a handicap from 0 to 54, or a plus index up to +10';
      return;
    }
    const saved = await this.run(() => this.api.put<PickupGameDetail>('game', {
      id: this.gameId,
      action: 'addGuest',
      firstName: this.firstName,
      lastName: this.lastName,
      handicapIndex,
    }));
    if (saved) {
      this.firstName = '';
      this.lastName = '';
      this.handicap = '0';
    }
  }

  async remove(playerId: number, name: string): Promise<void> {
    if (!window.confirm(`Remove ${name}? Scores for them in this game will be deleted.`)) return;
    await this.run(() => this.api.put<PickupGameDetail>('game', {
      id: this.gameId,
      action: 'removePlayer',
      playerId,
    }));
  }

  async leave(): Promise<void> {
    if (!window.confirm('Leave this game?')) return;
    this.busy = true;
    this.error = '';
    try {
      await this.api.put('game', { id: this.gameId, action: 'leave' });
      await this.router.navigate(['/games']);
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not leave the game';
    } finally {
      this.busy = false;
    }
  }

  isMe(playerId: number): boolean {
    return this.detail?.myPlayerId === playerId;
  }

  isFavorite(userId: number | null): boolean {
    return userId != null && this.favorites.some(favorite => favorite.userId === userId);
  }

  inGame(userId: number): boolean {
    return this.detail?.players.some(player => player.userId === userId) ?? false;
  }

  private async load(): Promise<void> {
    try {
      this.detail = await this.api.post<PickupGameDetail>('game', { id: this.gameId });
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not load the players';
    }
  }

  private async loadLeagues(): Promise<void> {
    try {
      const result = await this.api.put<{ leagues?: PickupLeagueGroup[] }>('game', {
        id: this.gameId,
        action: 'leaguePlayers',
      }, { quiet: true });
      this.leagues = result.leagues ?? [];
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not load your leagues';
    }
  }

  private async run(work: () => Promise<PickupGameDetail>): Promise<boolean> {
    this.busy = true;
    this.error = '';
    try {
      this.detail = await work();
      return true;
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not update the players';
      return false;
    } finally {
      this.busy = false;
    }
  }
}
