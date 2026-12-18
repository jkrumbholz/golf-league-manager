import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { ApiService } from '../../services/api.service';
import { PickupGameDetail, PickupGroup, PickupPlayer, PickupTeam } from '../../models/pickup';
import { ShellComponent } from '../../ui/shell.component';

@Component({
  selector: 'app-game-groups',
  standalone: true,
  imports: [FormsModule, ShellComponent],
  templateUrl: './game-groups.component.html',
})
export class GameGroupsComponent implements OnInit {
  gameId = 0;
  detail: PickupGameDetail | null = null;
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

  get teamFormat(): boolean {
    return !!this.detail?.game.teamFormat;
  }

  get startHoles(): number[] {
    return this.detail?.game.holes ?? [];
  }

  availablePlayers(): PickupPlayer[] {
    const seated = new Set(
      (this.detail?.groups ?? []).flatMap(group => group.members.flatMap(member => member.playerId == null ? [] : [member.playerId]))
    );
    return (this.detail?.players ?? []).filter(player => !seated.has(player.playerId));
  }

  availableTeams(): PickupTeam[] {
    const seated = new Set(
      (this.detail?.groups ?? []).flatMap(group => group.members.flatMap(member => member.teamId == null ? [] : [member.teamId]))
    );
    return (this.detail?.teams ?? []).filter(team => team.members.length > 0 && !seated.has(team.teamId));
  }

  async create(): Promise<void> {
    await this.run(() => this.api.put<PickupGameDetail>('game', { id: this.gameId, action: 'createGroup' }));
  }

  async saveGroup(group: PickupGroup): Promise<void> {
    await this.run(() => this.api.put<PickupGameDetail>('game', {
      id: this.gameId,
      action: 'setGroup',
      groupId: group.groupId,
      teeTime: group.teeTime,
      startingHole: group.startingHole,
    }));
  }

  async addPlayer(groupId: number, playerId: number | string): Promise<void> {
    const id = Number(playerId);
    if (!id) return;
    await this.run(() => this.api.put<PickupGameDetail>('game', {
      id: this.gameId,
      action: 'addToGroup',
      groupId,
      playerId: id,
    }));
  }

  async addTeam(groupId: number, teamId: number | string): Promise<void> {
    const id = Number(teamId);
    if (!id) return;
    await this.run(() => this.api.put<PickupGameDetail>('game', {
      id: this.gameId,
      action: 'addToGroup',
      groupId,
      teamId: id,
    }));
  }

  async removeMember(group: PickupGroup, playerId: number | null, teamId: number | null): Promise<void> {
    await this.run(() => this.api.put<PickupGameDetail>('game', {
      id: this.gameId,
      action: 'removeFromGroup',
      groupId: group.groupId,
      playerId,
      teamId,
    }));
  }

  async removeGroup(groupId: number): Promise<void> {
    if (!window.confirm('Delete this group?')) return;
    await this.run(() => this.api.put<PickupGameDetail>('game', {
      id: this.gameId,
      action: 'deleteGroup',
      groupId,
    }));
  }

  private async load(): Promise<void> {
    try {
      this.detail = await this.api.post<PickupGameDetail>('game', { id: this.gameId });
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not load the groups';
    }
  }

  private async run(work: () => Promise<PickupGameDetail>): Promise<void> {
    this.busy = true;
    this.error = '';
    try {
      this.detail = await work();
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not update the groups';
    } finally {
      this.busy = false;
    }
  }
}
