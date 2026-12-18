import { Component, OnInit } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../../services/api.service';
import { CourseNameService } from '../../services/course-name.service';
import { PickupListItem } from '../../models/pickup';
import { ShellComponent } from '../../ui/shell.component';

@Component({
  selector: 'app-games',
  standalone: true,
  imports: [RouterLink, ShellComponent],
  templateUrl: './games.component.html',
})
export class GamesComponent implements OnInit {
  upcoming: PickupListItem[] = [];
  played: PickupListItem[] = [];
  loading = true;
  error = '';

  constructor(
    private api: ApiService,
    private router: Router,
    private courses: CourseNameService
  ) {}

  async ngOnInit(): Promise<void> {
    try {
      const result = await this.api.post<{ games: PickupListItem[] }>('games');
      const today = this.today();
      this.upcoming = result.games
        .filter(game => game.playDate >= today)
        .sort((a, b) => a.playDate.localeCompare(b.playDate) || a.id - b.id);
      this.played = result.games
        .filter(game => game.playDate < today)
        .sort((a, b) => b.playDate.localeCompare(a.playDate) || b.id - a.id);
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not load your games';
    } finally {
      this.loading = false;
    }
  }

  meta(game: PickupListItem): string {
    const players = `${game.playerCount} player${game.playerCount === 1 ? '' : 's'}`;
    return `${game.formatLabel} · ${this.courses.shortDate(game.playDate)} · ${players}`;
  }

  isToday(game: PickupListItem): boolean {
    return game.playDate === this.today();
  }

  open(game: PickupListItem): unknown[] {
    return game.host ? ['/games', game.id] : ['/games', game.id, 'board'];
  }

  create(): void {
    void this.router.navigate(['/games/new']);
  }

  private today(): string {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${now.getFullYear()}-${month}-${day}`;
  }
}
