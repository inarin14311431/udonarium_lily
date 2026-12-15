import { ChangeDetectionStrategy, ChangeDetectorRef, Component, NgZone, OnDestroy, OnInit } from '@angular/core';

import { ObjectStore } from '@udonarium/core/synchronize-object/object-store';
import { EventSystem } from '@udonarium/core/system';
import { GameCharacter } from '@udonarium/game-character';
import { CELL, EffectShot, EffectShots, placeOf } from '@udonarium/model/effect-launch';

// 1回で消えるエフェクトの再生。置いた場所のまま、または付けたコマに付いて動く
@Component({
    selector: 'effect-shots',
    template: `
    <div class="dummy"></div>
    @for (shot of shots; track trackById($index, shot)) {
      <div class="cell is-3d" [style.transform]="transform(shot)">
        <effect-view [effectIdentifier]="shot.effectIdentifier" [size]="shot.size" [rotate]="shot.rotate" [startedAt]="shot.startedAt" [lift]="shot.lift" [world]="world(shot)"></effect-view>
      </div>
    }
    `,
    styles: [`
    :host { display: block; transform-style: preserve-3d; pointer-events: none; }
    .dummy { position: absolute; height: 1px; width: 1px; pointer-events: none; transform-style: preserve-3d; }
    .cell { position: absolute; left: 0; top: 0; width: 50px; height: 50px; transform-style: preserve-3d; pointer-events: none; }
  `],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class EffectShotsComponent implements OnInit, OnDestroy {
  get shots(): EffectShot[] { return EffectShots.shots; }

  constructor(private ngZone: NgZone, private changeDetector: ChangeDetectorRef) { }

  ngOnInit() {
    EventSystem.register(this)
      .on('EFFECT_SHOTS_CHANGED', () => this.ngZone.run(() => this.changeDetector.markForCheck()))
      .on('UPDATE_GAME_OBJECT', () => { if (this.shots.some(shot => shot.targetIdentifier)) this.changeDetector.markForCheck(); });
  }

  ngOnDestroy() {
    EventSystem.unregister(this);
  }

  trackById(index: number, shot: EffectShot) { return shot.id; }

  private place(shot: EffectShot): { x: number, y: number, z: number } {
    let target = shot.targetIdentifier ? ObjectStore.instance.get(shot.targetIdentifier) : null;
    return target instanceof GameCharacter ? placeOf(target) : { x: shot.x, y: shot.y, z: shot.z };
  }

  transform(shot: EffectShot): string {
    let place = this.place(shot);
    return `translate3d(${place.x}px, ${place.y}px, ${place.z}px)`;
  }

  world(shot: EffectShot): { x: number, y: number, z: number } {
    let place = this.place(shot);
    return { x: place.x + CELL / 2, y: place.y + CELL / 2, z: place.z };
  }
}
