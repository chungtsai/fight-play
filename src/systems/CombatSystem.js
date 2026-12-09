import {
  COUNTER_MULTIPLIER,
  ITEM_CONFIG,
  PLAYER_CONFIG,
  getComboDamageMultiplier
} from "../config/combatConfig.js";

/**
 * Resolves 2.5D hitboxes, unified damage formula, bowling collisions,
 * and Guard / Just Guard defense rules.
 */
export class CombatSystem {
  constructor(scene, hitFeel, audio, callbacks = {}, inputManager = null) {
    this.scene = scene;
    this.hitFeel = hitFeel;
    this.audio = audio;
    this.inputManager = inputManager || scene?.game?.registry?.get("inputManager") || null;
    this.onEnemyKilled = callbacks.onEnemyKilled || (() => {});
    this.onPlayerKilled = callbacks.onPlayerKilled || (() => {});
    this.onJustGuard = callbacks.onJustGuard || (() => {});
    this.onPlayerDamaged = callbacks.onPlayerDamaged || (() => {});
  }

  computeDamage(baseDamage, options = {}) {
    const weaponMult = options.weaponMult ?? 1.0;
    const comboMult = getComboDamageMultiplier(options.comboCount ?? 0);
    const counterMult = options.isCounter ? COUNTER_MULTIPLIER : 1.0;
    const guardMult = options.guardMult ?? 1.0;

    if (guardMult === 0) return 0;
    return Math.max(1, Math.round(baseDamage * weaponMult * comboMult * counterMult * guardMult));
  }

  resolvePlayerAttack(player, enemies, props = [], now = 0) {
    if (!player.isAttackActive() || !player.currentMove) return;

    const move = player.currentMove;
    const rangeY = move.rangeY;
    const hasNunchaku = player.hasNunchaku();
    const weaponMult = hasNunchaku ? ITEM_CONFIG.nunchaku.attackMultiplier : 1.0;
    const reachBonus =
      hasNunchaku && !move.id.startsWith("nunchaku") ? ITEM_CONFIG.nunchaku.reachBonusPx : 0;

    for (const enemy of enemies) {
      if (!enemy.isAlive() || player.attackHitSet.has(enemy)) continue;

      const dy = Math.abs(enemy.y - player.y);
      const effectiveRangeY = enemy.isBoss ? rangeY + 14 : rangeY;
      if (dy > effectiveRangeY) continue;

      const dx = enemy.x - player.x;
      const effectiveRangeX = (enemy.isBoss ? move.rangeX + 18 : move.rangeX) + reachBonus;
      if (player.facing * dx < -22 || player.facing * dx > effectiveRangeX) continue;

      player.attackHitSet.add(enemy);

      const isCounter = enemy.state === "STAGGERED" || enemy.state === "TELEGRAPH";
      const comboCount = this.hitFeel.registerComboHit();
      const finalDamage = this.computeDamage(move.damage, {
        weaponMult,
        comboCount,
        isCounter,
        guardMult: 1.0
      });

      const dirX = player.facing;
      const { killed } = enemy.applyPlayerHit(finalDamage, move, dirX, now, {
        breaksArmor: Boolean(move.knockdown)
      });

      const meterGain = Math.round(
        (move.meterGain + (killed ? PLAYER_CONFIG.meterOnKill : 0)) * (player.meterGainMult || 1)
      );
      player.addMeter(meterGain);

      const hitX = (player.x + enemy.x) * 0.5;
      const hitY = enemy.y - (enemy.isBoss ? 68 : 46);
      this.hitFeel.triggerHitstop(move.hitstopMs);
      this.hitFeel.shake(move.shake.intensity, move.shake.duration);
      this.hitFeel.spawnHitSparks(hitX, hitY, dirX, move.sfxType);
      this.hitFeel.spawnFloatingText(
        enemy.x,
        enemy.y - (enemy.isBoss ? 128 : enemy.cfg?.isElite ? 108 : 88),
        isCounter ? `${finalDamage}!` : `${finalDamage}`,
        isCounter ? "counter" : move.knockdown ? "crit" : "damage"
      );

      if (move.sfxType === "finisher" || move.sfxType === "nunchakuFinisher") {
        this.hitFeel.microZoom(1.035, 160);
      }
      this.audio.playHit(move.sfxType, comboCount);
      if (player.controlMode === "human") {
        const rumblePreset =
          move.sfxType === "finisher" || move.sfxType === "nunchakuFinisher"
            ? "finisher"
            : move.sfxType === "heavy" || move.sfxType === "medium" || move.sfxType === "nunchaku"
              ? "medium"
              : "light";
        this.inputManager?.rumble(rumblePreset, player.playerIndex || 0);
      }

      if (killed) {
        this.onEnemyKilled(enemy);
      }
    }

    for (const prop of props) {
      if (!prop.isAlive() || player.attackHitSet.has(prop)) continue;
      const dy = Math.abs(prop.y - player.y);
      const dx = prop.x - player.x;
      if (dy > rangeY + 10) continue;
      if (player.facing * dx < -22 || player.facing * dx > move.rangeX + reachBonus + 14) continue;

      player.attackHitSet.add(prop);
      prop.takeHit(player.facing);
      this.hitFeel.triggerHitstop(25);
      this.hitFeel.shake(2, 65);
    }
  }

  resolvePlayerSkillHit(player, enemies, props = [], hitSpec, now) {
    if (!hitSpec || !player.isAlive()) return;

    const hasNunchaku = player.hasNunchaku();
    const isEx = hitSpec.kind === "ex";
    const isSuperFinisher = hitSpec.kind === "superFinisher";
    const isSuper = hitSpec.kind === "superFlurry" || isSuperFinisher;
    const shape = hitSpec.shape || (isEx ? "radial" : "forward");

    const weaponMult = hasNunchaku
      ? isSuper
        ? ITEM_CONFIG.nunchaku.superAttackMultiplier
        : ITEM_CONFIG.nunchaku.attackMultiplier
      : 1.0;

    if (isSuperFinisher) {
      this.hitFeel.triggerHitstop(hitSpec.hitstopMs ?? 140);
      this.hitFeel.shake(hitSpec.shake?.intensity ?? 11, hitSpec.shake?.duration ?? 280);
      this.hitFeel.microZoom(1.06, 220);
      this.audio.playHit(
        hasNunchaku ? "nunchakuFinisher" : "finisher",
        this.hitFeel.comboCount || 1
      );
      if (player.controlMode === "human") {
        this.inputManager?.rumble("finisher", player.playerIndex || 0);
      }
    }

    const inSkillBox = (target, extraX = 0, extraY = 0) => {
      const dx = target.x - player.x;
      const dy = Math.abs(target.y - player.y);
      if (dy > hitSpec.rangeY + extraY) return false;
      if (shape === "radial") {
        return Math.abs(dx) <= hitSpec.rangeX + extraX;
      }
      if (shape === "corridor") {
        return player.facing * dx >= -48 && player.facing * dx <= hitSpec.rangeX + extraX;
      }
      return player.facing * dx >= -32 && player.facing * dx <= hitSpec.rangeX + extraX;
    };

    for (const enemy of enemies) {
      if (!enemy.isAlive()) continue;
      const extraX = enemy.isBoss ? 18 : 0;
      const extraY = enemy.isBoss ? 14 : 0;
      if (!inSkillBox(enemy, extraX, extraY)) continue;

      const isCounter =
        enemy.state === "STAGGERED" ||
        enemy.state === "TELEGRAPH" ||
        (isSuper && enemy.state === "ATTACK");
      const comboCount = this.hitFeel.registerComboHit();
      const finalDamage = this.computeDamage(hitSpec.damage, {
        weaponMult,
        comboCount,
        isCounter,
        guardMult: 1.0
      });

      let dirX = player.facing;
      let skillMove;

      if (shape === "radial" && isEx) {
        dirX = enemy.x >= player.x ? 1 : -1;
        if (!hitSpec.isFinisher) {
          const pull = hitSpec.pull ?? Math.min(20, Math.abs(player.x - enemy.x) * 0.28);
          if (pull > 0) {
            enemy.x += Math.sign(player.x - enemy.x) * pull;
          }
          skillMove = {
            hitstunMs: hitSpec.hitstunMs ?? 220,
            knockbackVx: hitSpec.knockbackVx ?? 18,
            launchVz: hitSpec.launchVz ?? 55,
            knockdown: Boolean(hitSpec.knockdown),
            bowlingDamage: hitSpec.bowlingDamage ?? 0
          };
        } else {
          skillMove = {
            hitstunMs: hitSpec.hitstunMs ?? 420,
            knockbackVx: hitSpec.knockbackVx ?? 320,
            launchVz: hitSpec.launchVz ?? 220,
            knockdown: hitSpec.knockdown ?? true,
            bowlingDamage: hitSpec.bowlingDamage ?? 10
          };
        }
      } else if (isEx) {
        dirX = player.facing;
        skillMove = {
          hitstunMs: hitSpec.hitstunMs ?? (hitSpec.isFinisher ? 400 : 220),
          knockbackVx: hitSpec.knockbackVx ?? (hitSpec.isFinisher ? 290 : 28),
          launchVz: hitSpec.launchVz ?? (hitSpec.isFinisher ? 200 : 35),
          knockdown: Boolean(hitSpec.knockdown ?? hitSpec.isFinisher),
          bowlingDamage: hitSpec.bowlingDamage ?? (hitSpec.isFinisher ? 10 : 0)
        };
      } else if (isSuperFinisher) {
        dirX = shape === "radial" ? (enemy.x >= player.x ? 1 : -1) : player.facing;
        skillMove = {
          hitstunMs: hitSpec.hitstunMs ?? 520,
          knockbackVx: hitSpec.knockbackVx ?? 380,
          launchVz: hitSpec.launchVz ?? 260,
          knockdown: hitSpec.knockdown ?? true,
          bowlingDamage: hitSpec.bowlingDamage ?? 14
        };
      } else {
        dirX = shape === "radial" ? (enemy.x >= player.x ? 1 : -1) : player.facing;
        skillMove = {
          hitstunMs: hitSpec.hitstunMs ?? 260,
          knockbackVx: hitSpec.knockbackVx ?? 20,
          launchVz: hitSpec.launchVz ?? 40,
          knockdown: Boolean(hitSpec.knockdown),
          bowlingDamage: hitSpec.bowlingDamage ?? 0
        };
      }

      const { killed } = enemy.applyPlayerHit(finalDamage, skillMove, dirX, now, {
        breaksArmor: Boolean(hitSpec.breaksArmor || hitSpec.isFinisher || isSuper)
      });
      const hitX = (player.x + enemy.x) * 0.5;
      const hitY = enemy.y - (enemy.isBoss ? 68 : 46);

      if (isEx) {
        this.hitFeel.triggerHitstop(hitSpec.hitstopMs ?? (hitSpec.isFinisher ? 75 : 40));
        this.hitFeel.shake(
          hitSpec.shake?.intensity ?? (hitSpec.isFinisher ? 7 : 5),
          hitSpec.shake?.duration ?? (hitSpec.isFinisher ? 150 : 95)
        );
        this.hitFeel.spawnHitSparks(
          hitX,
          hitY,
          dirX,
          hitSpec.isFinisher
            ? hasNunchaku
              ? "nunchakuFinisher"
              : "finisher"
            : hasNunchaku
              ? "nunchaku"
              : "heavy"
        );
        this.audio.playHit(
          hitSpec.isFinisher
            ? hasNunchaku
              ? "nunchakuFinisher"
              : "finisher"
            : hasNunchaku
              ? "nunchaku"
              : "heavy",
          comboCount
        );
        if (player.controlMode === "human") {
          this.inputManager?.rumble(hitSpec.isFinisher ? "heavy" : "medium", player.playerIndex || 0);
        }
      } else if (isSuperFinisher) {
        this.hitFeel.spawnHitSparks(
          hitX,
          hitY,
          dirX,
          hasNunchaku ? "nunchakuFinisher" : "finisher"
        );
      } else {
        this.hitFeel.triggerHitstop(22);
        this.hitFeel.shake(4, 75);
        this.hitFeel.spawnHitSparks(hitX, hitY, dirX, hasNunchaku ? "nunchaku" : "heavy");
        this.audio.playHit(hasNunchaku ? "nunchaku" : "medium", comboCount);
      }

      this.hitFeel.spawnFloatingText(
        enemy.x,
        enemy.y - (enemy.isBoss ? 128 : 88),
        isCounter ? `${finalDamage}!` : `${finalDamage}`,
        hitSpec.isFinisher ? "crit" : isCounter ? "counter" : "damage"
      );

      if (killed) {
        this.onEnemyKilled(enemy);
      }
    }

    for (const prop of props) {
      if (!prop.isAlive()) continue;
      if (inSkillBox(prop, 12, 10)) {
        prop.takeHit(isEx ? (prop.x >= player.x ? 1 : -1) : player.facing);
      }
    }
  }

  resolveBowlingCollisions(enemies) {
    for (const launcher of enemies) {
      if (!launcher.active || !launcher.isLaunched) continue;
      if (Math.abs(launcher.knockbackVx) <= 140) continue;

      for (const other of enemies) {
        if (other === launcher || !other.isAlive() || launcher.bowlingHitSet.has(other)) continue;

        const dx = Math.abs(other.x - launcher.x);
        const dy = Math.abs(other.y - launcher.y);
        if (dx <= 44 && dy <= 28) {
          launcher.bowlingHitSet.add(other);
          const dirX = Math.sign(launcher.knockbackVx) || 1;
          const killed = other.applyBowlingImpact(10, dirX);
          this.hitFeel.triggerHitstop(30);
          this.hitFeel.spawnHitSparks(other.x, other.y - 44, dirX, "medium");
          this.audio.playHit("medium", this.hitFeel.comboCount || 1);
          if (killed) {
            this.onEnemyKilled(other);
          }
        }
      }
    }
  }

  resolveEnemyAttacks(enemies, playersOrPlayer, now) {
    const players = Array.isArray(playersOrPlayer) ? playersOrPlayer : [playersOrPlayer];
    const targetPlayers = players.filter((p) => p && p.isAlive() && !p.isInvulnerable(now));
    if (!targetPlayers.length) return;

    for (const enemy of enemies) {
      if (!enemy.isAlive() || enemy.state !== "ATTACK") continue;

      const isRadial =
        Boolean(enemy.currentAttackIsRadial) || enemy.currentAttackKind === "groundSlam";

      for (const player of targetPlayers) {
        if (!player.isAlive() || player.isInvulnerable(now)) continue;
        if (enemy.attackHitPlayers?.has(player)) continue;

        const dx = player.x - enemy.x;
        const dy = Math.abs(player.y - enemy.y);

        if (isRadial) {
          const rangeX = enemy.currentAttackRangeX || enemy.cfg.slamRangeX || 165;
          const rangeY = enemy.currentAttackRangeY || enemy.cfg.slamRangeY || 56;
          if (Math.abs(dx) > rangeX || dy > rangeY) continue;
        } else {
          const reachX = (enemy.currentAttackRangeX || enemy.cfg.attackRangeX) + 12;
          const reachY = (enemy.currentAttackRangeY || enemy.cfg.attackRangeY) + 8;
          if (dy > reachY || enemy.facing * dx < -18 || enemy.facing * dx > reachX) continue;
        }

        enemy.attackHitPlayers?.add(player);
        const hitDirX = isRadial ? (dx !== 0 ? Math.sign(dx) : enemy.facing) : enemy.facing;
        const isFromFront = player.facing !== enemy.facing;

        // 1. Just Guard check (blocks even heavy front attacks except unblockable red attacks)
        if (!enemy.currentAttackUnblockable && isFromFront && player.isInJustGuardWindow(now)) {
          player.triggerJustGuardSuccess(now);
          this.onJustGuard(player);
          enemy.enterStaggered(600);
          this.hitFeel.triggerHitstop(80);
          this.hitFeel.shake(5, 120);
          this.hitFeel.microZoom(1.03, 130);
          if (player.controlMode === "human") {
            this.inputManager?.rumble("parry", player.playerIndex || 0);
          }
          continue;
        }

        // 2. Normal Guard check
        if (!enemy.currentAttackUnblockable && isFromFront && player.state === "GUARD") {
          const chipDamage = this.computeDamage(enemy.currentAttackDamage, {
            guardMult: PLAYER_CONFIG.guardDamageMultiplier
          });
          player.takeChipDamage(chipDamage, enemy.currentAttackGuardCost, hitDirX);
          this.hitFeel.triggerHitstop(35);
          this.hitFeel.shake(3, 80);
          continue;
        }

        // 3. Direct Hit
        const directDamage = this.computeDamage(enemy.currentAttackDamage);
        const knockdown = Boolean(enemy.currentAttackUnblockable);
        player.takeDirectHit(directDamage, hitDirX, knockdown, now);
        this.onPlayerDamaged(directDamage, player);
        this.hitFeel.triggerHitstop(knockdown ? 85 : 45);
        this.hitFeel.shake(knockdown ? 8 : 4, knockdown ? 180 : 100);
        this.hitFeel.spawnHitSparks(player.x, player.y - 46, hitDirX, knockdown ? "heavy" : "light");
        this.audio.playHit(knockdown ? "heavy" : "light", 1);

        if (!player.isAlive()) {
          this.onPlayerKilled(player);
        }
      }
    }
  }
}
