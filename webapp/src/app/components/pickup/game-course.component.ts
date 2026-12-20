import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ApiService } from '../../services/api.service';
import {
  DraftHole,
  DraftTee,
  Facility,
  HoleTee,
  PlatformService,
  PlayingConfiguration,
} from '../../services/platform.service';
import { PickupGameDetail } from '../../models/pickup';
import { ShellComponent } from '../../ui/shell.component';

@Component({
  selector: 'app-game-course',
  standalone: true,
  imports: [FormsModule, ShellComponent],
  templateUrl: './game-course.component.html',
})
export class GameCourseComponent implements OnInit {
  gameId = 0;
  facilities: Facility[] = [];
  configurations: PlayingConfiguration[] = [];
  facilityId: number | null = null;
  configurationId: number | null = null;
  teeId: number | null = null;
  draftTees: DraftTee[] = [];
  draftHoles: DraftHole[] = [];
  holeTees: HoleTee[] = [];
  alreadySaved = false;
  savedFacilityId: number | null = null;
  savedConfigurationId: number | null = null;
  startingHole: number | null = null;
  oceans11 = false;
  gauntlet = false;
  error = '';
  busy = false;
  private loadToken = 0;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private api: ApiService,
    private platform: PlatformService
  ) {}

  async ngOnInit(): Promise<void> {
    this.gameId = Number(this.route.snapshot.paramMap.get('gameId'));
    this.facilities = await this.platform.facilities().catch(() => []);
    try {
      const detail = await this.api.post<PickupGameDetail>('game', { id: this.gameId });
      if (detail.role !== 'host') {
        await this.router.navigate(['/games', this.gameId]);
        return;
      }
      this.facilityId = detail.game.facilityId;
      this.configurationId = detail.game.courseConfigurationId;
      this.savedFacilityId = detail.game.facilityId;
      this.savedConfigurationId = detail.game.courseConfigurationId;
      this.startingHole = detail.game.startingHole ?? null;
      this.alreadySaved = detail.game.courseReady;
      this.oceans11 = !!detail.game.oceans11;
      this.gauntlet = !!detail.game.gauntlet;
      if (this.facilityId) {
        this.configurations = await this.platform.configurations(this.facilityId).catch(() => []);
      }
      if (this.facilityId && this.configurationId) await this.loadCourse();
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not load the game';
    }
  }

  get backTo(): unknown[] {
    return ['/games', this.gameId];
  }

  async onFacilityChange(): Promise<void> {
    this.loadToken++;
    this.configurationId = null;
    this.startingHole = null;
    this.draftHoles = [];
    this.draftTees = [];
    this.holeTees = [];
    this.teeId = null;
    this.configurations = this.facilityId ? await this.platform.configurations(this.facilityId) : [];
  }

  get setupChanged(): boolean {
    return this.facilityId !== this.savedFacilityId || this.configurationId !== this.savedConfigurationId;
  }

  holeNumber(hole: DraftHole): number {
    return hole.displayHoleNumber || hole.sequence;
  }

  get needsEighteen(): boolean {
    return this.oceans11 || this.gauntlet;
  }

  async onConfigurationChange(): Promise<void> {
    this.startingHole = null;
    this.draftHoles = [];
    this.draftTees = [];
    this.holeTees = [];
    this.teeId = null;
    this.error = '';
    if (!this.facilityId || !this.configurationId) return;
    await this.loadCourse();
  }

  async loadCourse(): Promise<void> {
    if (!this.facilityId || !this.configurationId) return;
    this.error = '';
    this.busy = true;
    const token = ++this.loadToken;
    try {
      const course = await this.platform.course(this.facilityId, this.configurationId);
      if (token !== this.loadToken) return;
      this.draftTees = course.tees;
      this.draftHoles = course.holes;
      this.holeTees = course.holeTees;
      const current = this.draftHoles[0]?.platformTeeSetId;
      this.teeId = this.draftTees.some(tee => tee.platformTeeSetId === current)
        ? current
        : this.draftTees[0]?.platformTeeSetId ?? null;
      if (this.teeId != null) this.applyTee(this.teeId);
      const numbers = this.draftHoles.map(hole => this.holeNumber(hole));
      this.startingHole = this.startingHole != null && numbers.includes(this.startingHole)
        ? this.startingHole
        : numbers[0] ?? null;
    } catch (error: unknown) {
      if (token !== this.loadToken) return;
      this.error = error instanceof Error ? error.message : 'Could not load the course';
    } finally {
      if (token === this.loadToken) this.busy = false;
    }
  }

  applyTee(platformTeeSetId: number | string): void {
    const teeId = Number(platformTeeSetId);
    this.teeId = teeId;
    for (const hole of this.draftHoles) {
      hole.platformTeeSetId = teeId;
      const details = this.holeTees.find(item => item.holeId === hole.platformHoleId && item.teeSetId === teeId);
      if (!details) continue;
      hole.par = details.par ?? hole.par;
      hole.strokeIndex = details.handicapIndex;
    }
  }

  async chooseStart(hole: number | string): Promise<void> {
    this.startingHole = Number(hole);
    if (!this.alreadySaved || this.setupChanged || this.startingHole == null) return;
    this.error = '';
    this.busy = true;
    try {
      await this.api.put('game', {
        id: this.gameId,
        action: 'setStartingHole',
        startingHole: this.startingHole,
      });
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not save the starting hole';
    } finally {
      this.busy = false;
    }
  }

  async save(): Promise<void> {
    this.error = '';
    this.busy = true;
    try {
      await this.api.put('game', {
        id: this.gameId,
        action: 'saveCourse',
        facilityId: this.facilityId,
        courseConfigurationId: this.configurationId,
        teeSets: this.draftTees,
        holes: this.draftHoles,
        startingHole: this.startingHole,
      });
      await this.router.navigate(this.backTo);
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Could not save the course';
    } finally {
      this.busy = false;
    }
  }
}
