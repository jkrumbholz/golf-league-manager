import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ApiService } from '../../services/api.service';
import { CourseNameService } from '../../services/course-name.service';
import { PICKUP_FORMATS, formatOption } from '../../models/formats';
import { PickupGameDetail } from '../../models/pickup';
import { ShellComponent } from '../../ui/shell.component';

@Component({
  selector: 'app-game-form',
  standalone: true,
  imports: [FormsModule, ShellComponent],
  templateUrl: './game-form.component.html',
})
export class GameFormComponent implements OnInit {
  readonly formats = PICKUP_FORMATS;
  gameId = 0;
  name = '';
  format = 'stroke_play';
  playDate = '';
  teamSize = 2;
  handicapAllowance = 100;
  scored = false;
  fieldErrors: Record<string, string> = {};
  error = '';
  saving = false;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private api: ApiService,
    private courses: CourseNameService
  ) {}

  async ngOnInit(): Promise<void> {
    this.gameId = Number(this.route.snapshot.paramMap.get('gameId')) || 0;
    this.playDate = this.today();
    if (!this.gameId) {
      this.name = `${this.courses.shortDate(this.playDate)} Game`;
      return;
    }
    try {
      const detail = await this.api.post<PickupGameDetail>('game', { id: this.gameId });
      if (detail.role !== 'host') {
        await this.router.navigate(['/games', this.gameId]);
        return;
      }
      this.name = detail.game.name;
      this.format = detail.game.format;
      this.playDate = detail.game.playDate;
      this.teamSize = detail.game.teamSize;
      this.handicapAllowance = detail.game.handicapAllowance;
      this.scored = detail.game.scored;
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not load the game';
    }
  }

  get backTo(): unknown[] {
    return this.gameId ? ['/games', this.gameId] : ['/games'];
  }

  get title(): string {
    return this.gameId ? 'Edit game' : 'New game';
  }

  get selectedFormat() {
    return formatOption(this.format);
  }

  async save(): Promise<void> {
    this.fieldErrors = {};
    this.error = '';
    if (!this.name.trim()) this.fieldErrors['name'] = 'Give the game a name';
    if (!this.playDate) this.fieldErrors['playDate'] = 'Pick a date';
    if (Object.keys(this.fieldErrors).length > 0) return;

    this.saving = true;
    try {
      const body = {
        id: this.gameId || undefined,
        name: this.name,
        format: this.format,
        playDate: this.playDate,
        teamSize: this.selectedFormat.teamSize ?? Number(this.teamSize),
        handicapAllowance: this.format === 'best_ball_match' ? 100 : Number(this.handicapAllowance),
      };
      if (this.gameId) {
        await this.api.put('game', body);
        await this.router.navigate(['/games', this.gameId]);
      } else {
        const created = await this.api.put<{ id: number }>('game', body);
        await this.router.navigate(['/games', created.id]);
      }
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not save the game';
    } finally {
      this.saving = false;
    }
  }

  private today(): string {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${now.getFullYear()}-${month}-${day}`;
  }
}
