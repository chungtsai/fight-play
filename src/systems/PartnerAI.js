import { ARENA, ITEM_CONFIG } from "../config/combatConfig.js";

const HEAL_TYPES = new Set(["smallBaozi", "baozi", "bento"]);

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function emptyJustPressed() {
  return {
    punch: false,
    kick: false,
    guard: false,
    dodge: false,
    ex: false,
    super: false,
    dash: false,
    dashLeft: false,
    dashRight: false,
    left: false,
    right: false,
    up: false,
    down: false,
    confirm: false,
    pause: false,
    restart: false,
  };
}

/**
 * Autonomous 2P CPU partner AI producing InputManager-compatible control states.
 * Supports formation following, smart flanking, combo chaining, EX/Super usage,
 * telegraph defensive guards/dodges, and item pickup.
 */
export class PartnerAI {
  constructor(scene) {
    this.scene = scene;
    this.decisionTimerMs = 0;
    this.decisionIntervalMs = 110;

    this.desiredMoveX = 0;
    this.desiredMoveY = 0;
    this.guardHeld = false;
    this.comboStep = 0;
    this.lastDashAt = -Infinity;
    this.lastAttackAt = -Infinity;
    this.pendingAction = null;
    this.avoidSideY = 1;
    this.lastDodgeAt = -Infinity;
  }

  _findHazardThreat(selfPlayer) {
    const hazards = this.scene?.hazards;
    if (!hazards) return null;
    for (const b of hazards.bombs) {
      if (b.elapsedMs < b.flightMs * 0.35) continue;
      const nx = (selfPlayer.x - b.x) / (b.radiusX + 14);
      const ny = (selfPlayer.y - b.y) / (b.radiusY + 10);
      if (nx * nx + ny * ny <= 1) return { x: b.x, y: b.y, imminent: b.elapsedMs > b.flightMs * 0.8 };
    }
    for (const L of hazards.lasers) {
      if (Math.abs(selfPlayer.y - L.y) <= L.halfWidthY + 14) {
        return { x: selfPlayer.x, y: L.y, imminent: L.elapsedMs > L.warnMs * 0.75, laser: true };
      }
    }
    return null;
  }

  _findPrimaryHuman(players, selfPlayer) {
    if (!Array.isArray(players)) return null;
    return players.find((p) => p && p !== selfPlayer && p.isAlive()) || null;
  }

  _countNearbyEnemies(enemies, selfPlayer, rangeX = 240, rangeY = 85) {
    let count = 0;
    for (const enemy of enemies) {
      if (!enemy || !enemy.active || !enemy.isAlive()) continue;
      if (Math.abs(enemy.x - selfPlayer.x) <= rangeX && Math.abs(enemy.y - selfPlayer.y) <= rangeY) {
        count += 1;
      }
    }
    return count;
  }

  _findThreateningTelegraph(enemies, selfPlayer) {
    let closestThreat = null;
    let closestDist = Infinity;
    for (const enemy of enemies) {
      if (!enemy || !enemy.active || !enemy.isAlive()) continue;
      if (enemy.state !== "TELEGRAPH") continue;
      const dx = Math.abs(enemy.x - selfPlayer.x);
      const dy = Math.abs(enemy.y - selfPlayer.y);
      if (enemy.currentAttackNoMelee) continue;
      if (enemy.currentAttackKind === "rush" && enemy.rush) {
        const ahead = Math.sign(selfPlayer.x - enemy.x) === enemy.rush.dir;
        if (ahead && dx <= enemy.rush.distance + 30 && dy <= 30) {
          const dist = dx * 0.5 + dy;
          if (dist < closestDist) {
            closestDist = dist;
            closestThreat = enemy;
          }
        }
        continue;
      }
      const reachX = (enemy.currentAttackRangeX || enemy.cfg?.attackRangeX || 90) + 26;
      const reachY = (enemy.currentAttackRangeY || enemy.cfg?.attackRangeY || 32) + 18;
      if (dx <= reachX && dy <= reachY) {
        const dist = dx + dy * 1.5;
        if (dist < closestDist) {
          closestDist = dist;
          closestThreat = enemy;
        }
      }
    }
    return closestThreat;
  }

  _findDesiredItem(items, selfPlayer, humanPlayer) {
    if (!Array.isArray(items) || !items.length) return null;
    const hpRatio = selfPlayer.health / Math.max(1, selfPlayer.maxHealth);
    const humanHpRatio = humanPlayer
      ? humanPlayer.health / Math.max(1, humanPlayer.maxHealth)
      : 1;

    let bestItem = null;
    let bestScore = -Infinity;

    for (const item of items) {
      if (!item || item.ageMs < 240) continue;
      const dist = Math.hypot(item.x - selfPlayer.x, (item.y - selfPlayer.y) * 1.4);
      if (dist > 340) continue;

      if (HEAL_TYPES.has(item.type)) {
        if (selfPlayer.health >= selfPlayer.maxHealth) continue;
        // Defer healing items to P1 if P1 is noticeably lower on HP and nearby
        if (
          humanPlayer &&
          humanHpRatio < hpRatio - 0.15 &&
          Math.hypot(item.x - humanPlayer.x, item.y - humanPlayer.y) < 220
        ) {
          continue;
        }
        if (hpRatio < 0.62) {
          const score = (1 - hpRatio) * 320 - dist;
          if (score > bestScore) {
            bestScore = score;
            bestItem = item;
          }
        }
      } else if (item.type === "nunchaku") {
        if (selfPlayer.hasNunchaku()) continue;
        if (
          humanPlayer &&
          !humanPlayer.hasNunchaku() &&
          Math.hypot(item.x - humanPlayer.x, item.y - humanPlayer.y) < 120
        ) {
          continue;
        }
        const score = 200 - dist;
        if (score > bestScore) {
          bestScore = score;
          bestItem = item;
        }
      } else if (["staminaDrink", "shield", "speedShoes", "firecracker", "coinBag"].includes(item.type)) {
        if (humanPlayer && Math.hypot(item.x - humanPlayer.x, item.y - humanPlayer.y) < 140) continue;
        const score = 120 - dist;
        if (score > bestScore) {
          bestScore = score;
          bestItem = item;
        }
      } else if (item.type === "energyDrink") {
        if (selfPlayer.meter >= selfPlayer.maxMeter) continue;
        const score = 140 - dist;
        if (score > bestScore) {
          bestScore = score;
          bestItem = item;
        }
      }
    }
    return bestItem;
  }

  _selectTargetEnemy(enemies, selfPlayer, humanPlayer) {
    let best = null;
    let bestScore = Infinity;

    for (const enemy of enemies) {
      if (!enemy || !enemy.active || !enemy.isAlive()) continue;
      const distSelf = Math.hypot(enemy.x - selfPlayer.x, (enemy.y - selfPlayer.y) * 1.4);
      let score = distSelf;
      // Slightly prefer enemies not already hugged by P1 so the pair splits crowd pressure
      if (humanPlayer) {
        const distHuman = Math.hypot(enemy.x - humanPlayer.x, enemy.y - humanPlayer.y);
        if (distHuman < 64 && !enemy.isBoss) {
          score += 95;
        }
      }
      if (enemy.isBoss || enemy.isMidBoss) {
        score -= 45;
      }
      if (score < bestScore) {
        bestScore = score;
        best = enemy;
      }
    }
    return best;
  }

  update(delta, now, selfPlayer, context = {}) {
    const justPressed = emptyJustPressed();

    if (!selfPlayer || !selfPlayer.isAlive()) {
      this.desiredMoveX = 0;
      this.desiredMoveY = 0;
      this.guardHeld = false;
      return { moveX: 0, moveY: 0, guardHeld: false, justPressed };
    }

    const players = context.players || [];
    const enemies = context.enemies || [];
    const items = context.items || [];
    const bounds = context.arenaBounds || this.scene?.arenaBounds || ARENA;
    const humanPlayer = this._findPrimaryHuman(players, selfPlayer);

    // Continue active combo chains smoothly between decision ticks
    if (
      selfPlayer.state === "ATTACK" &&
      selfPlayer.attackHitSet?.size > 0 &&
      selfPlayer.currentMove?.next
    ) {
      const nextMap = selfPlayer.currentMove.next;
      if (nextMap.punch && this.comboStep < 3) {
        justPressed.punch = true;
        this.comboStep += 1;
      } else if (nextMap.kick) {
        justPressed.kick = true;
        this.comboStep = 0;
      } else if (nextMap.punch) {
        justPressed.punch = true;
        this.comboStep += 1;
      }
    }

    this.decisionTimerMs -= delta;
    if (this.decisionTimerMs > 0) {
      if (this.pendingAction) {
        justPressed[this.pendingAction] = true;
        this.pendingAction = null;
      }
      return {
        moveX: this.desiredMoveX,
        moveY: this.desiredMoveY,
        guardHeld: this.guardHeld,
        justPressed,
      };
    }

    this.decisionTimerMs = 95 + Math.random() * 50;
    this.guardHeld = false;

    const canAct = selfPlayer.state === "IDLE" || selfPlayer.state === "WALK" || selfPlayer.state === "GUARD";
    const dodgeAffordable = selfPlayer.stamina >= 24 || selfPlayer.hasInfiniteStamina?.();

    // 0. Boss hazards (missile reticles / laser lanes): roll or walk out
    const hazard = this._findHazardThreat(selfPlayer);
    if (hazard) {
      const escY = hazard.laser
        ? selfPlayer.y < (bounds.top + bounds.bottom) / 2 ? 1 : -1
        : selfPlayer.y < hazard.y ? -1 : 1;
      const escX = hazard.laser ? 0 : selfPlayer.x < hazard.x ? -1 : 1;
      this.desiredMoveX = escX * 0.8;
      this.desiredMoveY = escY;
      if (hazard.imminent && canAct && dodgeAffordable && now - this.lastDodgeAt > 700) {
        this.lastDodgeAt = now;
        justPressed.dodge = true;
      }
      return { moveX: this.desiredMoveX, moveY: this.desiredMoveY, guardHeld: false, justPressed };
    }

    // 1. Check immediate telegraph threats
    const threat = this._findThreateningTelegraph(enemies, selfPlayer);
    if (threat) {
      const isRadialOrUnblockable =
        Boolean(threat.currentAttackUnblockable) || Boolean(threat.currentAttackIsRadial);
      if (!isRadialOrUnblockable && selfPlayer.guardGauge > 28) {
        // Face threat and guard (often triggers Just Guard!)
        this.desiredMoveX = 0;
        this.desiredMoveY = 0;
        this.guardHeld = true;
        return { moveX: 0, moveY: 0, guardHeld: true, justPressed };
      }
      // Sidestep vertically / dash out of red unblockable or radial ground slam
      const escapeDirY =
        selfPlayer.y <= bounds.top + 34
          ? 1
          : selfPlayer.y >= bounds.bottom - 34
            ? -1
            : selfPlayer.y < threat.y
              ? -1
              : 1;
      const escapeDirX = selfPlayer.x < threat.x ? -1 : 1;
      this.desiredMoveX = escapeDirX * 0.7;
      this.desiredMoveY = escapeDirY * 0.95;
      if (canAct && dodgeAffordable && threat.stateTimerMs < 260 && now - this.lastDodgeAt > 800) {
        this.lastDodgeAt = now;
        justPressed.dodge = true;
      }
      return {
        moveX: this.desiredMoveX,
        moveY: this.desiredMoveY,
        guardHeld: false,
        justPressed,
      };
    }

    // 1b. Out of breath: back off and let stamina recover instead of mashing
    if (
      !selfPlayer.hasInfiniteStamina?.() &&
      (selfPlayer.state === "EXHAUSTED" || selfPlayer.stamina < 22)
    ) {
      const nearest = this._selectTargetEnemy(enemies, selfPlayer, humanPlayer);
      if (nearest && Math.abs(nearest.x - selfPlayer.x) < 200) {
        this.desiredMoveX = selfPlayer.x < nearest.x ? -0.75 : 0.75;
        this.desiredMoveY = selfPlayer.y < nearest.y ? -0.5 : 0.5;
      } else {
        this.desiredMoveX = 0;
        this.desiredMoveY = 0;
      }
      return { moveX: this.desiredMoveX, moveY: this.desiredMoveY, guardHeld: false, justPressed };
    }

    // 2. Check item pickup priority
    const targetItem = this._findDesiredItem(items, selfPlayer, humanPlayer);
    if (targetItem) {
      const dx = targetItem.x - selfPlayer.x;
      const dy = targetItem.y - selfPlayer.y;
      const mag = Math.hypot(dx, dy) || 1;
      this.desiredMoveX = clamp(dx / mag, -1, 1);
      this.desiredMoveY = clamp(dy / mag, -1, 1);
      return {
        moveX: this.desiredMoveX,
        moveY: this.desiredMoveY,
        guardHeld: false,
        justPressed,
      };
    }

    // 3. Combat target selection
    const target = this._selectTargetEnemy(enemies, selfPlayer, humanPlayer);
    if (!target) {
      this.comboStep = 0;
      if (humanPlayer) {
        const goalX = clamp(
          humanPlayer.x - humanPlayer.facing * 68,
          bounds.left + 36,
          bounds.right - 36
        );
        const goalY = clamp(
          humanPlayer.y + (humanPlayer.y > (bounds.top + bounds.bottom) * 0.5 ? -26 : 26),
          bounds.top + 14,
          bounds.bottom - 14
        );
        const dx = goalX - selfPlayer.x;
        const dy = goalY - selfPlayer.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 28) {
          this.desiredMoveX = Math.abs(dx) > 12 ? clamp(dx / dist, -1, 1) : 0;
          this.desiredMoveY = Math.abs(dy) > 10 ? clamp(dy / dist, -1, 1) : 0;
          if (Math.abs(dx) > 220 && now - this.lastDashAt > 900) {
            this.lastDashAt = now;
            justPressed.dash = true;
          }
        } else {
          this.desiredMoveX = 0;
          this.desiredMoveY = 0;
        }
      } else {
        this.desiredMoveX = 0;
        this.desiredMoveY = 0;
      }
      return {
        moveX: this.desiredMoveX,
        moveY: this.desiredMoveY,
        guardHeld: false,
        justPressed,
      };
    }

    // 4. Engage selected enemy
    const starterPunchId = selfPlayer.hasNunchaku()
      ? selfPlayer.charConfig?.starterMoves?.nunchaku || "nunchaku1"
      : selfPlayer.charConfig?.starterMoves?.punch || "punch1";
    const starterPunch = selfPlayer.charConfig?.moves?.[starterPunchId];
    const idealRangeX = Math.max(66, (starterPunch?.rangeX || 74) - 8);
    const idealRangeY = Math.max(22, (starterPunch?.rangeY || 26) - 4);

    // Flank opposite side of Boss/Elites relative to P1
    let desiredSide = selfPlayer.x < target.x ? -1 : 1;
    if (humanPlayer && (target.isBoss || target.cfg?.isElite)) {
      desiredSide = humanPlayer.x < target.x ? 1 : -1;
    }

    const goalX = clamp(target.x + desiredSide * (idealRangeX * 0.8), bounds.left + 32, bounds.right - 32);
    const goalY = clamp(target.y, bounds.top + 12, bounds.bottom - 12);

    const dxToEnemy = target.x - selfPlayer.x;
    const dyToEnemy = target.y - selfPlayer.y;
    const absDx = Math.abs(dxToEnemy);
    const absDy = Math.abs(dyToEnemy);

    const superCfg = selfPlayer.charConfig?.superArt;
    const exCfg = selfPlayer.charConfig?.exSkill;
    const nearbyCount = this._countNearbyEnemies(enemies, selfPlayer, 210, 75);

    // 4a. Trigger Super Art if ready and impactful
    if (
      superCfg &&
      selfPlayer.meter >= superCfg.cost &&
      absDx <= (superCfg.rangeX || 240) * 0.85 &&
      absDy <= (superCfg.rangeY || 70) &&
      (target.isBoss || target.isMidBoss || nearbyCount >= 3)
    ) {
      this.desiredMoveX = 0;
      this.desiredMoveY = 0;
      justPressed.super = true;
      return { moveX: 0, moveY: 0, guardHeld: false, justPressed };
    }

    // 4b. Trigger EX Skill if ready and outnumbered or vs Boss/low HP
    const hpRatio = selfPlayer.health / Math.max(1, selfPlayer.maxHealth);
    if (
      exCfg &&
      selfPlayer.meter >= exCfg.cost &&
      absDx <= Math.max(130, (exCfg.rangeX || 120) * 0.85) &&
      absDy <= (exCfg.rangeY || 48) &&
      (nearbyCount >= 2 || target.isBoss || target.isMidBoss || hpRatio < 0.45)
    ) {
      this.desiredMoveX = 0;
      this.desiredMoveY = 0;
      justPressed.ex = true;
      return { moveX: 0, moveY: 0, guardHeld: false, justPressed };
    }

    // 4c. Close gap or attack
    if (absDx <= idealRangeX + (target.isBoss ? 18 : 6) && absDy <= idealRangeY) {
      // Face target before attacking
      if (Math.sign(dxToEnemy) !== 0 && Math.sign(dxToEnemy) !== selfPlayer.facing) {
        this.desiredMoveX = Math.sign(dxToEnemy) * 0.35;
        this.desiredMoveY = 0;
      } else {
        this.desiredMoveX = 0;
        this.desiredMoveY = 0;
        if (now - this.lastAttackAt >= 150) {
          this.lastAttackAt = now;
          this.comboStep = 1;
          if (Math.random() < 0.24) {
            justPressed.kick = true;
          } else {
            justPressed.punch = true;
          }
        }
      }
    } else {
      const moveDx = goalX - selfPlayer.x;
      const moveDy = goalY - selfPlayer.y;
      const dist = Math.hypot(moveDx, moveDy) || 1;
      this.desiredMoveX = Math.abs(moveDx) > 8 ? clamp(moveDx / dist, -1, 1) : 0;
      this.desiredMoveY = Math.abs(moveDy) > 6 ? clamp(moveDy / dist, -1, 1) : 0;

      if (absDx > 165 && absDy < 34 && now - this.lastDashAt > 1200) {
        this.lastDashAt = now;
        justPressed.dash = true;
        if (absDx < 220 && Math.random() < 0.55) {
          this.pendingAction = Math.random() < 0.5 ? "punch" : "kick";
        }
      }
    }

    return {
      moveX: this.desiredMoveX,
      moveY: this.desiredMoveY,
      guardHeld: this.guardHeld,
      justPressed,
    };
  }
}
