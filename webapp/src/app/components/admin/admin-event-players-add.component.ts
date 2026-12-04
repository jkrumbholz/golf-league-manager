import { Component, OnInit, inject } from '@angular/core';
import { Router } from '@angular/router';
import { formatHandicapIndex } from '../../models/handicap';
import { waitlistNotice } from '../../models/waitlist';
import { ShellComponent } from '../../ui/shell.component';
import { AdminEventScreen } from './admin-event-screen';

@Component({
  selector: 'app-admin-event-players-add',
  standalone: true,
  imports: [ShellComponent],
  templateUrl: './admin-event-players-add.component.html',
})
export class AdminEventPlayersAddComponent extends AdminEventScreen implements OnInit {
  private router = inject(Router);
  selected: number[] = [];
  readonly formatIndex = formatHandicapIndex;

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  get available(): Array<{ userId: number; displayName: string; handicapIndex: number }> {
    const signedUp = new Set((this.dashboard?.registrations ?? []).map(player => player.userId));
    return (this.dashboard?.leagueMembers ?? []).filter(player => !signedUp.has(player.userId));
  }

  isSelected(userId: number): boolean {
    return this.selected.includes(userId);
  }

  pickOrder(userId: number): number {
    const index = this.selected.indexOf(userId);
    return index < 0 ? 0 : index + 1;
  }

  get overflow(): number {
    const size = this.dashboard?.event.fieldSize;
    if (size == null) return 0;
    const playing = (this.dashboard?.registrations ?? []).filter(player => !player.waitlisted).length;
    const open = Math.max(0, size - playing);
    return Math.max(0, this.selected.length - open);
  }

  toggle(userId: number): void {
    this.selected = this.isSelected(userId)
      ? this.selected.filter(id => id !== userId)
      : [...this.selected, userId];
  }

  async save(): Promise<void> {
    const ids = [...this.selected];
    const names = new Map(this.available.map(player => [player.userId, player.displayName]));
    this.error = '';
    this.busy = true;
    try {
      const waiting: string[] = [];
      for (const userId of ids) {
        const result = await this.api.put<{ waitlisted: boolean; displayName: string }>('registration', {
          eventId: this.eventId,
          userId,
          addPlayer: true,
        });
        if (result.waitlisted) waiting.push(result.displayName || names.get(userId) || 'A player');
      }
      const notice = waitlistNotice([], waiting);
      await this.router.navigate(['/admin/events', this.eventId, 'players'], notice ? { state: { notice } } : undefined);
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not add those players';
    } finally {
      this.busy = false;
    }
  }
}
