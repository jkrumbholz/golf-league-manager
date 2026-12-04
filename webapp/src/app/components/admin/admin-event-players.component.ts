import { Component, OnInit, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Registration } from '../../models/dashboard';
import { waitlistNotice } from '../../models/waitlist';
import { formatHandicapIndex } from '../../models/handicap';
import { ShellComponent } from '../../ui/shell.component';
import { AdminEventScreen } from './admin-event-screen';
import { HandicapImportComponent } from './handicap-import.component';

@Component({
  selector: 'app-admin-event-players',
  standalone: true,
  imports: [ShellComponent, HandicapImportComponent],
  templateUrl: './admin-event-players.component.html',
})
export class AdminEventPlayersComponent extends AdminEventScreen implements OnInit {
  private router = inject(Router);

  notice = '';
  setupLink = '';
  setupName = '';
  copied = false;
  readonly formatIndex = formatHandicapIndex;

  async ngOnInit(): Promise<void> {
    const arrived = history.state?.notice;
    if (typeof arrived === 'string' && arrived) this.notice = arrived;
    await this.load();
    if (this.dashboard && this.dashboard.role !== 'organizer' && this.dashboard.role !== 'collector') {
      await this.router.navigate(['/events', this.eventId]);
    }
  }

  get paymentsOnly(): boolean {
    return this.dashboard?.role === 'collector';
  }

  staleIndex(player: Registration): boolean {
    return player.profileHandicapIndex != null && player.profileHandicapIndex !== player.handicapIndex;
  }

  async afterImport(): Promise<void> {
    try {
      await this.reload();
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not refresh players';
    }
  }

  async refreshIndexes(): Promise<void> {
    await this.run(async () => {
      const result = await this.api.put<{ updated: number; locked: number }>('registration', {
        eventId: this.eventId,
        refreshHandicaps: true,
      });
      const updated = `${result.updated} updated`;
      this.notice = result.locked > 0
        ? `${updated}. ${result.locked} already posted a score and kept this event's index.`
        : result.updated > 0
          ? `${updated}.`
          : 'Indexes already match profiles.';
    });
  }

  async togglePaid(player: Registration): Promise<void> {
    await this.run(() => this.api.put('registration', {
      eventId: this.eventId,
      userId: player.userId,
      paid: !player.paid,
    }));
  }

  async toggleCtp(player: Registration): Promise<void> {
    await this.run(() => this.api.put('registration', {
      eventId: this.eventId,
      userId: player.userId,
      ctpPaid: !player.ctpPaid,
    }));
  }

  async toggleLongDrive(player: Registration): Promise<void> {
    await this.run(() => this.api.put('registration', {
      eventId: this.eventId,
      userId: player.userId,
      longDrivePaid: !player.longDrivePaid,
    }));
  }

  add(): void {
    void this.router.navigate(['/admin/events', this.eventId, 'players', 'add']);
  }

  sections(): Array<{ label: string; players: Registration[] }> {
    const players = [...(this.dashboard?.registrations ?? [])].sort(
      (a, b) => (a.signupOrder ?? 0) - (b.signupOrder ?? 0)
    );
    const field = players.filter(player => !player.waitlisted);
    const waiting = players.filter(player => player.waitlisted);
    const size = this.dashboard?.event.fieldSize;
    if (size == null && waiting.length === 0) return [{ label: '', players: field }];
    const sections: Array<{ label: string; players: Registration[] }> = [];
    if (field.length > 0) {
      const count = size == null ? `${field.length}` : `${field.length} of ${size}`;
      sections.push({ label: `Field · ${count}`, players: field });
    }
    if (waiting.length > 0) sections.push({ label: `Waitlist · ${waiting.length}`, players: waiting });
    return sections;
  }

  isGuest(player: Registration): boolean {
    return !(this.dashboard?.leagueMembers ?? []).some(member => member.userId === player.userId);
  }

  async remove(player: Registration): Promise<void> {
    if (!window.confirm(`Take ${player.displayName} off this event? Their account stays. Scores posted for them on this event are removed.`)) return;
    let promoted = '';
    await this.run(async () => {
      const result = await this.api.put<{ promoted: { displayName: string } | null }>('group', {
        action: 'dropPlayer',
        eventId: this.eventId,
        userId: player.userId,
      });
      promoted = result.promoted?.displayName ?? '';
    });
    if (promoted) this.notice = waitlistNotice([promoted], []);
  }

  async addToLeague(player: Registration): Promise<void> {
    const leagueId = this.dashboard?.event.leagueId;
    if (!leagueId) return;
    await this.run(async () => {
      const result = await this.api.put<{ token: string | null }>('league', {
        action: 'addToLeague',
        leagueId,
        userId: player.userId,
      });
      this.setupName = player.displayName;
      this.copied = false;
      this.setupLink = result.token ? `${location.origin}/welcome/${result.token}` : '';
      if (this.setupLink) {
        try {
          await navigator.clipboard.writeText(this.setupLink);
          this.copied = true;
        } catch {
          this.copied = false;
        }
      }
    });
  }
}
