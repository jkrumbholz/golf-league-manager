import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService } from '../../services/api.service';
import { CourseNameService } from '../../services/course-name.service';
import { PickupGameDetail } from '../../models/pickup';
import { ShellComponent } from '../../ui/shell.component';

@Component({
  selector: 'app-game',
  standalone: true,
  imports: [RouterLink, ShellComponent],
  templateUrl: './game.component.html',
})
export class GameComponent implements OnInit {
  gameId = 0;
  detail: PickupGameDetail | null = null;
  error = '';
  busy = false;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private api: ApiService,
    public courses: CourseNameService
  ) {}

  async ngOnInit(): Promise<void> {
    this.gameId = Number(this.route.snapshot.paramMap.get('gameId'));
    await this.courses.preload();
    await this.load();
  }

  get host(): boolean {
    return this.detail?.role === 'host';
  }

  meta(): string {
    if (!this.detail) return '';
    const game = this.detail.game;
    return `${game.formatLabel} · ${this.courses.shortDate(game.playDate)} · ${game.hostName}`;
  }

  courseSummary(): string {
    if (!this.detail?.game.courseReady) return 'Not set up yet';
    const game = this.detail.game;
    const place = this.courses.name(game.facilityId);
    const setup = this.courses.configurationName(game.courseConfigurationId);
    const where = [place, setup].filter(part => part.length > 0).join(' · ');
    return where ? `${game.holeCount} holes · ${where}` : `${game.holeCount} holes loaded`;
  }

  playerSummary(): string {
    const count = this.detail?.players.length ?? 0;
    const guests = this.detail?.players.filter(player => player.guest).length ?? 0;
    const guestText = guests > 0 ? `, ${guests} guest${guests === 1 ? '' : 's'}` : '';
    return `${count} player${count === 1 ? '' : 's'}${guestText}`;
  }

  gauntletSummary(): string {
    const board = this.detail?.gauntlet;
    if (!board?.runner || board.challengers.length !== 3) return 'Set the Runner and Challenger order';
    const order = board.challengers.map(item => item.displayName).join(', ');
    return `${board.runner.displayName} vs ${order}`;
  }

  teamSummary(): string {
    const teams = this.detail?.teams.length ?? 0;
    const unassigned = this.unassignedCount();
    if (unassigned > 0) return `${teams} teams · ${unassigned} not on a team`;
    return `${teams} team${teams === 1 ? '' : 's'}`;
  }

  groupSummary(): string {
    const groups = this.detail?.groups.length ?? 0;
    if (groups === 0) return 'Not set up yet';
    return `${groups} group${groups === 1 ? '' : 's'}`;
  }

  needsGroups(): boolean {
    return (this.detail?.players.length ?? 0) > 4;
  }

  async remove(): Promise<void> {
    if (!this.detail || !window.confirm(`Delete ${this.detail.game.name}? Scores in this game will be deleted.`)) return;
    this.busy = true;
    this.error = '';
    try {
      await this.api.put('game', { id: this.gameId, action: 'delete' });
      await this.router.navigate(['/games']);
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not delete the game';
    } finally {
      this.busy = false;
    }
  }

  private unassignedCount(): number {
    const onTeam = new Set((this.detail?.teams ?? []).flatMap(team => team.members.map(member => member.playerId)));
    return (this.detail?.players ?? []).filter(player => !onTeam.has(player.playerId)).length;
  }

  private async load(): Promise<void> {
    try {
      this.detail = await this.api.post<PickupGameDetail>('game', { id: this.gameId });
      if (this.detail.game.facilityId) await this.courses.ensureConfigurations(this.detail.game.facilityId);
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not load the game';
    }
  }
}
