/**
 * Draws the people: the wall players and the keeper, posed from their physics
 * rigs (poses.ts), and the kicker, animated through the run-up (kicker.ts).
 * Milestone 5 replaced the grey-box capsules with stylized figures in kit;
 * the capsules the ball hits are unchanged.
 */
import type { Scene } from '../actors/scene';
import type { Kits } from './environment';
import { FigureBatch, newPose } from './figure';
import { type KickerPlacement, kickerPose } from './kicker';
import { type KeeperLook, keeperPose, newKeeperLook, wallPose } from './poses';

/** Shirt numbers along the wall: defenders and midfielders. */
const WALL_NUMBERS = [4, 5, 6, 8, 3, 2, 14];

export class ActorsView {
  private batch = new FigureBatch(8);
  readonly group = this.batch.group;
  private scene: Scene | null = null;
  private kits: Kits | null = null;
  private wallFigs: number[] = [];
  private keeperFig = -1;
  private kickerFig = -1;
  private look: KeeperLook = newKeeperLook();
  private pose = newPose();
  private built = false;

  /** Kits for the current setting; rebuilds the figures. */
  setKits(kits: Kits): void {
    this.kits = kits;
    this.built = false;
  }

  setShadows(on: boolean): void {
    this.batch.setShadows(on);
  }

  /** Rebuilds the figures when the game's scene changes. */
  sync(scene: Scene | null): void {
    if (scene === this.scene && this.built) return;
    this.scene = scene;
    this.built = true;
    this.look = newKeeperLook();
    const kits = this.kits;
    this.batch.clear();
    this.wallFigs = [];
    this.keeperFig = -1;
    if (!kits) return;
    this.kickerFig = this.batch.add(kits.kicker, 1, 10);
    const n = scene?.wall?.players.length ?? 0;
    for (let i = 0; i < n; i++) {
      // Vary skin and hair through the wall, the same for the same spot.
      const k = (i * 7 + Math.round(Math.abs(scene!.spot.x) * 3 + scene!.spot.z)) % kits.skins.length;
      this.wallFigs.push(
        this.batch.add({ ...kits.wall, skin: kits.skins[k]!, hair: kits.hairs[(k + i) % kits.hairs.length]! }, 1.02 + (i % 3) * 0.03, WALL_NUMBERS[i % WALL_NUMBERS.length]!),
      );
    }
    if (scene?.keeper) this.keeperFig = this.batch.add(kits.keeper, 1.05, 1);
  }

  /**
   * Poses everyone. `rigs` holds the rig points of the scene's rigs, in the
   * scene's order (wall, then keeper); `t` is the time relative to the strike.
   */
  update(rigs: ArrayLike<number>[], t: number, kicker: KickerPlacement | null): void {
    const scene = this.scene;
    let r = 0;
    if (scene?.wall) {
      const pts = rigs[r++];
      if (pts) {
        scene.wall.players.forEach((p, i) => {
          const fig = this.wallFigs[i];
          if (fig === undefined) return;
          wallPose(pts, i * 9, p, scene.spot, t, this.pose);
          this.batch.setPose(fig, this.pose);
        });
      }
    }
    if (scene?.keeper && this.keeperFig >= 0) {
      const pts = rigs[r++];
      if (pts) {
        keeperPose(pts, 0, scene.spot, t, this.look, this.pose);
        this.batch.setPose(this.keeperFig, this.pose);
      }
    }
    if (this.kickerFig >= 0) {
      this.batch.setVisible(this.kickerFig, kicker !== null);
      if (kicker) {
        kickerPose(kicker, t, this.pose);
        this.batch.setPose(this.kickerFig, this.pose);
      }
    }
  }
}
