import Phaser from "phaser";

/**
 * Breakable street prop (wooden crate or hazard barrel) with 2 HP,
 * hit shake/splinters, and guaranteed or dynamic drop support.
 */
export class DestructibleProp extends Phaser.GameObjects.Container {
  constructor(scene, x, y, propType = "crate", options = {}) {
    super(scene, x, y);
    this.scene = scene;
    this.propType = propType;
    this.guaranteedItem = options.guaranteedItem || null;
    this.audio = options.audio || null;
    this.hitFeel = options.hitFeel || null;
    this.dropSystem = options.dropSystem || null;

    this.hp = 2;
    this.maxHp = 2;
    this.broken = false;

    scene.add.existing(this);

    this.shadow = scene.add.ellipse(0, 2, 48, 14, 0x020617, 0.55);
    this.sprite = scene.add.sprite(0, 0, "items-props", propType === "barrel" ? 3 : 2);
    this.sprite.setOrigin(0.5, 0.94);
    this.sprite.setScale(1.02);
    this.crackGfx = scene.add.graphics();
    this.add([this.shadow, this.sprite, this.crackGfx]);

    this.redraw(false);
    this.setDepth(this.y);
  }

  isAlive() {
    return this.active && !this.broken && this.hp > 0;
  }

  redraw(flashWhite = false) {
    if (flashWhite) {
      this.sprite.setTintFill(0xffffff);
    } else {
      this.sprite.clearTint();
    }

    const g = this.crackGfx;
    g.clear();
    if (!flashWhite && this.hp < this.maxHp) {
      g.lineStyle(2.5, 0x0f172a, 0.95);
      g.beginPath();
      g.moveTo(-11, -38);
      g.lineTo(-2, -24);
      g.lineTo(-8, -12);
      g.moveTo(9, -34);
      g.lineTo(2, -18);
      g.strokePath();
    }
  }

  takeHit(dirX = 1) {
    if (!this.isAlive()) return false;
    this.hp -= 1;

    this.redraw(true);
    const originX = this.x;
    this.scene.tweens.add({
      targets: this,
      x: originX + dirX * 5,
      duration: 45,
      yoyo: true,
      ease: "Quad.easeOut",
      onComplete: () => {
        if (this.active && !this.broken) {
          this.x = originX;
          this.redraw(false);
        }
      }
    });

    if (this.hp > 0) {
      this.hitFeel?.spawnHitSparks(this.x, this.y - 24, dirX, "light");
      this.audio?.playHit("light", 1);
      return false;
    }

    this.broken = true;
    this.shatter(dirX);
    return true;
  }

  shatter(dirX = 1) {
    const colorA = this.propType === "barrel" ? 0x475569 : 0xb45309;
    const colorB = this.propType === "barrel" ? 0xf59e0b : 0x78350f;

    for (let i = 0; i < 8; i += 1) {
      const piece = this.scene.add.rectangle(
        this.x + (Math.random() - 0.5) * 18,
        this.y - 18 - Math.random() * 18,
        8 + Math.random() * 5,
        5 + Math.random() * 4,
        i % 2 === 0 ? colorA : colorB
      );
      piece.setStrokeStyle(1, 0x0f172a, 0.9);
      piece.setDepth(this.y + 30);

      const vx = dirX * (45 + Math.random() * 65) + (Math.random() - 0.5) * 55;
      const vy = -35 - Math.random() * 40;
      this.scene.tweens.add({
        targets: piece,
        x: piece.x + vx,
        y: piece.y + vy + 48,
        angle: (Math.random() - 0.5) * 320,
        alpha: 0,
        duration: 340 + Math.random() * 120,
        ease: "Quad.easeOut",
        onComplete: () => piece.destroy()
      });
    }

    this.audio?.playPropBreak();
    this.dropSystem?.spawnFromProp(this.x, this.y, this.guaranteedItem);
    this.destroy();
  }
}
