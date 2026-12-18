import { Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { ApiService } from '../../services/api.service';
import { PickupGameDetail, PickupPlayer, PickupTeam } from '../../models/pickup';
import { ShellComponent } from '../../ui/shell.component';

interface TeamCard {
  key: string;
  teamId: number | null;
  name: string;
  members: PickupTeam['members'];
}

@Component({
  selector: 'app-game-teams',
  standalone: true,
  imports: [ShellComponent],
  templateUrl: './game-teams.component.html',
})
export class GameTeamsComponent implements OnInit {
  gameId = 0;
  detail: PickupGameDetail | null = null;
  targetIndex = 0;
  error = '';
  busy = false;

  constructor(private route: ActivatedRoute, private api: ApiService) {}

  async ngOnInit(): Promise<void> {
    this.gameId = Number(this.route.snapshot.paramMap.get('gameId'));
    await this.load();
    if (this.host && this.detail?.game.teamFormat && this.detail.players.length > 0) {
      await this.ensure();
      this.focusOpenTeam();
    }
  }

  get host(): boolean {
    return this.detail?.role === 'host';
  }

  get teamSize(): number {
    return this.detail?.game.teamSize ?? 0;
  }

  get teamsNeeded(): number {
    const players = this.detail?.players.length ?? 0;
    if (!this.teamSize || players === 0) return 0;
    return Math.ceil(players / this.teamSize);
  }

  get cards(): TeamCard[] {
    const teams = this.detail?.teams ?? [];
    const cards: TeamCard[] = teams.map((team, index) => ({
      key: `t${team.teamId}`,
      teamId: team.teamId,
      name: team.members.length > 0 ? team.name : `Team ${index + 1}`,
      members: team.members,
    }));
    while (cards.length < this.teamsNeeded) {
      const number = cards.length + 1;
      cards.push({ key: `new-${number}`, teamId: null, name: `Team ${number}`, members: [] });
    }
    return cards;
  }

  get unassigned(): PickupPlayer[] {
    const onTeam = new Set((this.detail?.teams ?? []).flatMap(team => team.members.map(member => member.playerId)));
    return (this.detail?.players ?? []).filter(player => !onTeam.has(player.playerId));
  }

  openSlots(card: TeamCard): number[] {
    const open = Math.max(0, this.teamSize - card.members.length);
    return Array.from({ length: open }, (_, index) => index);
  }

  select(index: number): void {
    if (!this.host) return;
    const card = this.cards[index];
    if (!card || card.members.length >= this.teamSize) return;
    this.targetIndex = index;
  }

  async take(playerId: number): Promise<void> {
    if (!this.host || this.busy) return;
    const card = this.cards[this.targetIndex] ?? this.cards.find(item => item.members.length < this.teamSize);
    if (!card || card.members.length >= this.teamSize) {
      this.error = 'Every team is full';
      return;
    }
    if (card.teamId == null) {
      await this.run(() => this.api.put<PickupGameDetail>('game', {
        id: this.gameId,
        action: 'createTeam',
        playerId,
      }));
    } else {
      await this.run(() => this.api.put<PickupGameDetail>('game', {
        id: this.gameId,
        action: 'addMember',
        teamId: card.teamId,
        playerId,
      }));
    }
    this.focusOpenTeam();
  }

  async drop(teamId: number, playerId: number): Promise<void> {
    const index = this.cards.findIndex(card => card.teamId === teamId);
    await this.run(() => this.api.put<PickupGameDetail>('game', {
      id: this.gameId,
      action: 'removeMember',
      teamId,
      playerId,
    }));
    this.focusOpenTeam(index >= 0 ? index : undefined);
  }

  private focusOpenTeam(preferIndex?: number): void {
    if (preferIndex != null) {
      const preferred = this.cards[preferIndex];
      if (preferred && preferred.members.length < this.teamSize) {
        this.targetIndex = preferIndex;
        return;
      }
    }
    const open = this.cards.findIndex(card => card.members.length < this.teamSize);
    this.targetIndex = open >= 0 ? open : 0;
  }

  private async ensure(): Promise<void> {
    try {
      this.detail = await this.api.put<PickupGameDetail>('game', {
        id: this.gameId,
        action: 'ensureTeams',
      }, { quiet: true });
    } catch {
      // Older APIs do not create empty teams yet. Placeholder cards still work.
    }
  }

  private async load(): Promise<void> {
    try {
      this.detail = await this.api.post<PickupGameDetail>('game', { id: this.gameId });
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not load the teams';
    }
  }

  private async run(work: () => Promise<PickupGameDetail>): Promise<void> {
    this.busy = true;
    this.error = '';
    try {
      this.detail = await work();
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not update the teams';
    } finally {
      this.busy = false;
    }
  }
}
