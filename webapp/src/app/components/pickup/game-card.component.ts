import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ApiService } from '../../services/api.service';
import { PickupGameDetail, PickupScoreHole, PickupScoreLine } from '../../models/pickup';
import { ShellComponent } from '../../ui/shell.component';

interface Column {
  key: string;
  name: string;
  team: string | null;
}

@Component({
  selector: 'app-game-card',
  standalone: true,
  imports: [RouterLink, ShellComponent],
  templateUrl: './game-card.component.html',
})
export class GameCardComponent implements OnInit {
  gameId = 0;
  detail: PickupGameDetail | null = null;
  columns: Column[] = [];
  error = '';

  constructor(private route: ActivatedRoute, private api: ApiService) {}

  async ngOnInit(): Promise<void> {
    this.gameId = Number(this.route.snapshot.paramMap.get('gameId'));
    try {
      this.detail = await this.api.post<PickupGameDetail>('game', {
        id: this.gameId,
        scorecard: true,
        fullCard: true,
      });
      this.columns = this.players();
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not load the scorecard';
    }
  }

  get card() {
    return this.detail?.scorecard ?? null;
  }

  get columnsStyle(): string {
    return `44px 40px repeat(${Math.max(this.columns.length, 1)}, minmax(72px, 1fr))`;
  }

  holeNumber(hole: PickupScoreHole): number {
    return hole.displayHoleNumber || hole.sequence;
  }

  line(hole: PickupScoreHole, key: string): PickupScoreLine | null {
    return hole.lines.find(item => this.lineKey(item) === key) ?? null;
  }

  strokeDots(hole: PickupScoreHole, key: string): number[] {
    const count = this.line(hole, key)?.strokes ?? 0;
    return Array.from({ length: count > 0 ? count : 0 }, (_, index) => index);
  }

  givenMarks(hole: PickupScoreHole, key: string): string {
    const strokes = this.line(hole, key)?.strokes ?? 0;
    return strokes < 0 ? '+'.repeat(Math.abs(strokes)) : '';
  }

  showsNet(hole: PickupScoreHole, key: string): boolean {
    const line = this.line(hole, key);
    return !!line && line.gross != null && line.kept !== false && line.strokes !== 0;
  }

  discarded(hole: PickupScoreHole, key: string): boolean {
    return this.line(hole, key)?.kept === false;
  }

  gauntletNote(hole: PickupScoreHole): string {
    if (!this.card?.gauntlet) return '';
    if (hole.isPostGauntlet) return 'After';
    if (hole.gauntletResult === 'win') return 'Won';
    if (hole.gauntletResult === 'halved') return 'Tied';
    if (hole.gauntletResult === 'loss') return 'Held';
    return '';
  }

  relation(hole: PickupScoreHole, key: string): 'under' | 'over' | null {
    const gross = this.line(hole, key)?.gross;
    if (gross == null) return null;
    if (gross < hole.par) return 'under';
    if (gross > hole.par) return 'over';
    return null;
  }

  total(key: string): number | null {
    return this.sum(key, line => line.gross);
  }

  netTotal(key: string): number | null {
    const holes = this.card?.holes ?? [];
    const anyStrokes = holes.some(hole => {
      const line = this.line(hole, key);
      return !!line && line.gross != null && line.kept !== false && line.strokes !== 0;
    });
    return anyStrokes ? this.sum(key, line => line.net) : null;
  }

  private sum(key: string, value: (line: PickupScoreLine) => number | null): number | null {
    const holes = this.card?.holes ?? [];
    let sum = 0;
    let any = false;
    for (const hole of holes) {
      const line = this.line(hole, key);
      const amount = line && line.gross != null && line.kept !== false ? value(line) : null;
      if (amount == null) continue;
      sum += amount;
      any = true;
    }
    return any ? sum : null;
  }

  private players(): Column[] {
    const seen = new Map<string, Column>();
    for (const hole of this.card?.holes ?? []) {
      for (const line of hole.lines) {
        const key = this.lineKey(line);
        if (seen.has(key)) continue;
        const team = line.teamName && line.teamName !== line.displayName ? line.teamName : null;
        seen.set(key, { key, name: line.displayName, team });
      }
    }
    return [...seen.values()];
  }

  private lineKey(line: PickupScoreLine): string {
    return line.playerId != null ? `p${line.playerId}` : `t${line.teamId}`;
  }
}
