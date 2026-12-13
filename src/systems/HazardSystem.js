import Phaser from "phaser";

/**
 * Boss-spawned battlefield hazards for the final mech boss:
 *  - Missiles / bombs: arc from the launcher to a telegraphed ground reticle, then explode.
 *  - Laser sweeps: a flashing lane warning followed by a full-width beam.
 *
 * Hazards are unblockable — the player must reposition or dodge-roll through them
 * (dodge i-frames work, and a well-timed roll counts as a PERFECT DODGE).
 * Explosions also hurt regular enemies, so luring grunts into the blast zone pays off.
 */
export class HazardSystem {
  constructor(scene, hitFeel, audio, callbacks = {}) {
    this.scene = scene;
    this.hitFeel = hitFeel;
    this.audio = audio;
    this.onPlayerHit = callbacks.onPlayerHit || (() => {});
    this.onPlayerDodged = callbacks.onPlayerDodged || (() => {});
    this.onEnemyHit = callbacks.onEnemyHit || (() => {});

    this.bombs = [];
    this.lasers = [];
    this.gfx = scene.add.graphics().setDepth(4); // ground reticles under fighters
    this.airGfx = scene.add.graphics().setDepth(860); // missiles & beams above everything
  }

  get activeCount() {
    return this.bombs.length + this.lasers.length;
  }

  _clampToArena(x, y) {
    const wb = this.scene.physics?.world?.bounds;
    const minX = wb ? wb.x + 24 : 80;
    const maxX = wb ? wb.x + wb.width - 24 : 3000;
    const minY = wb ? wb.y + 10 : 320;
    const maxY = wb ? wb.y + wb.height - 10 : 470;
    return {
      x: Phaser.Math.Clamp(x, minX, maxX),
      y: Phaser.Math.Clamp(y, minY, maxY)
    };
  }

  launchMissile({ fromX, fromY, targetX, targetY, flightMs = 900, radiusX = 72, radiusY = 30, damage = 20, delayMs = 0 }) {
    const target = this._clampToArena(targetX, targetY);
    this.bombs.push({
      fromX,
      fromY,
      x: target.x,
      y: target.y,
      flightMs,
      elapsedMs: -delayMs,
      radiusX,
      radiusY,
      damage
    });
  }

  spawnLaser({ originX, y, dir = 1, warnMs = 750, activeMs = 420, halfWidthY = 20, damage = 28, length = 1100 }) {
    const lane = this._clampToArena(originX, y);
    this.lasers.push({
      originX,
      y: lane.y,
      dir,
      warnMs,
      activeMs,
      halfWidthY,
      damage,
      length,
      elapsedMs: 0,
      fired: false,
      hitPlayers: new Set(),
      dodgedPlayers: new Set()
    });
    this.audio?.playLaser?.(true);
  }

  clear() {
    this.bombs = [];
    this.lasers = [];
    this.gfx.clear();
    this.airGfx.clear();
  }

  _resolveBlast(players, enemies, now, cx, cy, rx, ry, damage) {
    const inside = (tx, ty) => {
      const nx = (tx - cx) / rx;
      const ny = (ty - cy) / ry;
      return nx * nx + ny * ny <= 1;
    };

    for (const p of players) {
      if (!p || !p.isAlive() || !inside(p.x, p.y)) continue;
      if (p.isDodgeInvulnerable?.(now)) {
        this.onPlayerDodged(p, now);
        continue;
      }
      if (p.isInvulnerable(now)) continue;
      const dirX = p.x >= cx ? 1 : -1;
      this.onPlayerHit(p, damage, dirX, now, { knockdown: true, source: "explosion" });
    }

    for (const e of enemies) {
      if (!e || !e.isAlive() || e.isBoss || !inside(e.x, e.y)) continue;
      const dirX = e.x >= cx ? 1 : -1;
      this.onEnemyHit(e, Math.round(damage * 1.2), dirX);
    }
  }

  _explode(bomb, players, enemies, now) {
    const { x, y, radiusX, radiusY, damage } = bomb;
    this.hitFeel.spawnBossShockwave(x, y);
    this.hitFeel.spawnHitSparks(x, y - 26, 1, "finisher");
    this.hitFeel.spawnDustPuff(x, y, 6);
    const flash = this.scene.add.circle(x, y - 24, 40, 0xfef08a, 0.85).setDepth(y + 40);
    flash.setScale(1, 0.85);
    this.scene.tweens.add({
      targets: flash,
      scaleX: 2.4,
      scaleY: 1.8,
      alpha: 0,
      duration: 260,
      ease: "Quad.easeOut",
      onComplete: () => flash.destroy()
    });
    const fire = this.scene.add.circle(x, y - 18, 30, 0xf97316, 0.75).setDepth(y + 39);
    this.scene.tweens.add({
      targets: fire,
      scale: 2.1,
      y: y - 52,
      alpha: 0,
      duration: 420,
      ease: "Cubic.easeOut",
      onComplete: () => fire.destroy()
    });
    this.hitFeel.shake(6, 150);
    this.audio?.playExplosion?.(false);
    this._resolveBlast(players, enemies, now, x, y, radiusX, radiusY, damage);
  }

  update(delta, players, enemies, now) {
    const g = this.gfx;
    const air = this.airGfx;
    g.clear();
    air.clear();

    // --- Missiles / bombs ---
    for (let i = this.bombs.length - 1; i >= 0; i -= 1) {
      const b = this.bombs[i];
      b.elapsedMs += delta;
      if (b.elapsedMs < 0) {
        continue;
      }
      const t = Math.min(1, b.elapsedMs / b.flightMs);

      // Ground reticle: shrinking ring + filling danger ellipse
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.03);
      g.fillStyle(0xef4444, 0.12 + t * 0.22);
      g.fillEllipse(b.x, b.y, b.radiusX * 2 * t, b.radiusY * 2 * t);
      g.lineStyle(2.5, 0xef4444, 0.55 + pulse * 0.4);
      g.strokeEllipse(b.x, b.y, b.radiusX * 2, b.radiusY * 2);
      g.lineStyle(1.5, 0xfef08a, 0.7);
      g.lineBetween(b.x - 10, b.y, b.x + 10, b.y);
      g.lineBetween(b.x, b.y - 6, b.x, b.y + 6);

      // Missile body travelling on a high arc
      const mx = Phaser.Math.Linear(b.fromX, b.x, t);
      const arcH = 260;
      const my = Phaser.Math.Linear(b.fromY, b.y - 10, t) - Math.sin(t * Math.PI) * arcH;
      const nextT = Math.min(1, t + 0.02);
      const nx = Phaser.Math.Linear(b.fromX, b.x, nextT);
      const ny = Phaser.Math.Linear(b.fromY, b.y - 10, nextT) - Math.sin(nextT * Math.PI) * arcH;
      const ang = Math.atan2(ny - my, nx - mx);
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      air.fillStyle(0xfb923c, 0.85);
      air.fillCircle(mx - cos * 12, my - sin * 12, 5 + Math.random() * 2);
      air.fillStyle(0xfef08a, 0.9);
      air.fillCircle(mx - cos * 9, my - sin * 9, 3);
      air.lineStyle(6, 0xe2e8f0, 1);
      air.lineBetween(mx - cos * 8, my - sin * 8, mx + cos * 8, my + sin * 8);
      air.fillStyle(0xdc2626, 1);
      air.fillCircle(mx + cos * 8, my + sin * 8, 3.5);

      if (t >= 1) {
        this._explode(b, players, enemies, now);
        this.bombs.splice(i, 1);
      }
    }

    // --- Laser sweeps ---
    for (let i = this.lasers.length - 1; i >= 0; i -= 1) {
      const L = this.lasers[i];
      L.elapsedMs += delta;
      const x0 = L.originX;
      const x1 = L.originX + L.dir * L.length;
      const left = Math.min(x0, x1);
      const width = Math.abs(x1 - x0);

      if (L.elapsedMs < L.warnMs) {
        const blink = Math.floor(L.elapsedMs / 90) % 2 === 0;
        const charge = L.elapsedMs / L.warnMs;
        g.fillStyle(0xef4444, blink ? 0.22 : 0.1);
        g.fillRect(left, L.y - L.halfWidthY, width, L.halfWidthY * 2);
        g.lineStyle(1.5, 0xfca5a5, blink ? 0.95 : 0.5);
        g.lineBetween(left, L.y - L.halfWidthY, left + width, L.y - L.halfWidthY);
        g.lineBetween(left, L.y + L.halfWidthY, left + width, L.y + L.halfWidthY);
        air.fillStyle(0xf43f5e, 0.4 + charge * 0.5);
        air.fillCircle(x0, L.y - 70, 6 + charge * 12);
        continue;
      }

      if (!L.fired) {
        L.fired = true;
        this.audio?.playLaser?.(false);
        this.hitFeel.shake(5, 220);
      }

      const activeT = (L.elapsedMs - L.warnMs) / L.activeMs;
      const beamH = (L.halfWidthY * 2 + 10) * (1 - Math.max(0, activeT - 0.7) / 0.3);
      // Beam is drawn from the cannon height down toward the lane for a "sweeping" read
      air.fillStyle(0xf43f5e, 0.55);
      air.fillRect(left, L.y - 70 - beamH / 2, width, beamH);
      air.fillStyle(0xfef2f2, 0.9);
      air.fillRect(left, L.y - 70 - beamH / 6, width, beamH / 3);
      g.fillStyle(0xf43f5e, 0.35);
      g.fillRect(left, L.y - L.halfWidthY, width, L.halfWidthY * 2);

      for (const p of players) {
        if (!p || !p.isAlive() || L.hitPlayers.has(p) || L.dodgedPlayers.has(p)) continue;
        if (Math.abs(p.y - L.y) > L.halfWidthY + 6) continue;
        if (p.x < left || p.x > left + width) continue;
        if (p.isDodgeInvulnerable?.(now)) {
          L.dodgedPlayers.add(p);
          this.onPlayerDodged(p, now);
          continue;
        }
        if (p.isInvulnerable(now)) continue;
        L.hitPlayers.add(p);
        this.onPlayerHit(p, L.damage, L.dir, now, { knockdown: true, source: "laser" });
      }

      if (L.elapsedMs >= L.warnMs + L.activeMs) {
        this.lasers.splice(i, 1);
      }
    }
  }
}
