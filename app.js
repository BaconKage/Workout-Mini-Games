(() => {
  // ---------- DOM ELEMENTS ----------
  const startBtn = document.getElementById("startBtn");
  const stopBtn = document.getElementById("stopBtn");
  const repCountEl = document.getElementById("repCount");
  const kneeLeftEl = document.getElementById("kneeLeft");
  const kneeRightEl = document.getElementById("kneeRight");
  const elbowLeftEl = document.getElementById("elbowLeft");
  const elbowRightEl = document.getElementById("elbowRight");
  const formStatusEl = document.getElementById("formStatus");
  const streakTextEl = document.getElementById("streakText");
  const streakFillEl = document.getElementById("streakFill");
  const cameraStatusEl = document.getElementById("cameraStatus");
  const overlayEl = document.getElementById("gameOverlay");
  const overlayTitleEl = document.getElementById("overlayTitle");
  const overlayMsgEl = document.getElementById("overlayMsg");
  const sessionDurationEl = document.getElementById("sessionDuration");
  const totalRepsEl = document.getElementById("totalReps");
  const bestStreakEl = document.getElementById("bestStreak");
  const challengeRateEl = document.getElementById("challengeRate");
  const exerciseSelectEl = document.getElementById("exerciseSelect");
  const squatGuideEl = document.querySelector('.guide-item[data-guide="squat"]');
  const curlGuideEl = document.querySelector('.guide-item[data-guide="curl"]');

  const videoEl = document.getElementById("video");
  const poseCanvasEl = document.getElementById("poseCanvas");
  const poseCtx = poseCanvasEl.getContext("2d");

  // ---------- UI HELPERS ----------
  function setOverlay(title, message, show = true) {
    overlayTitleEl.textContent = title;
    overlayMsgEl.textContent = message;
    overlayEl.classList.toggle("hidden", !show);
  }

  function setCameraStatus(message, tone = "neutral") {
    cameraStatusEl.textContent = message;
    cameraStatusEl.dataset.tone = tone;
  }

  function setFormStatus(message, tone) {
    formStatusEl.textContent = message;
    formStatusEl.className = "form-badge";
    formStatusEl.classList.add(tone || "neutral");
  }

  function formatDeg(v) {
    return Number.isFinite(v) ? `${v.toFixed(0)}°` : "--";
  }

  function updateKneeAngles(leftDeg, rightDeg) {
    kneeLeftEl.textContent = formatDeg(leftDeg);
    kneeRightEl.textContent = formatDeg(rightDeg);
  }

  function updateElbowAngles(leftDeg, rightDeg) {
    elbowLeftEl.textContent = formatDeg(leftDeg);
    elbowRightEl.textContent = formatDeg(rightDeg);
  }

  function updateRepCount(count) {
    repCountEl.textContent = String(count);
    if (totalRepsEl) totalRepsEl.textContent = String(count);
  }

  function updateStreakUI(streak, bonusDamage) {
    streakTextEl.textContent = `x${streak} (+${bonusDamage} dmg)`;
    const pct = Math.max(0, Math.min(100, (bonusDamage / 25) * 100));
    streakFillEl.style.width = `${pct}%`;
    if (bestStreakEl) bestStreakEl.textContent = `x${REPS.bestStreak}`;
  }

  function getExercisePreference() {
    if (!exerciseSelectEl) return "auto";
    return exerciseSelectEl.value || "auto";
  }

  function updateGuideMode() {
    if (!squatGuideEl || !curlGuideEl) return;
    const pref = getExercisePreference();
    squatGuideEl.classList.toggle("is-hidden", pref === "curl");
    curlGuideEl.classList.toggle("is-hidden", pref === "squat");
  }

  function formatDuration(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const min = String(Math.floor(totalSec / 60)).padStart(2, "0");
    const sec = String(totalSec % 60).padStart(2, "0");
    return `${min}:${sec}`;
  }

  function updateChallengeRate() {
    if (!challengeRateEl) return;
    const total = REPS.challengeWins + REPS.challengeLosses;
    if (!total) {
      challengeRateEl.textContent = "--";
      return;
    }
    const pct = Math.round((REPS.challengeWins / total) * 100);
    challengeRateEl.textContent = `${pct}%`;
  }

  // ---------- AUDIO (OSCILLATOR SFX) ----------
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  let audioCtx = null;

  function ensureAudio() {
    if (!audioCtx) {
      audioCtx = new AudioCtx();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
  }

  function playBeep({ freq = 440, duration = 0.12, type = "sine", gain = 0.08, sweepTo = null }) {
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const amp = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (sweepTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(80, sweepTo), now + duration);
    }

    amp.gain.setValueAtTime(gain, now);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(amp);
    amp.connect(audioCtx.destination);

    osc.start(now);
    osc.stop(now + duration);
  }

  const sfx = {
    rep() {
      playBeep({ freq: 620, sweepTo: 880, duration: 0.14, type: "triangle", gain: 0.09 });
    },
    hit() {
      playBeep({ freq: 220, sweepTo: 160, duration: 0.12, type: "sawtooth", gain: 0.08 });
    },
    kill() {
      playBeep({ freq: 520, sweepTo: 320, duration: 0.18, type: "square", gain: 0.07 });
    },
    hurt() {
      playBeep({ freq: 140, sweepTo: 90, duration: 0.2, type: "sawtooth", gain: 0.09 });
    },
    gameOver() {
      playBeep({ freq: 200, sweepTo: 110, duration: 0.4, type: "triangle", gain: 0.1 });
    },
  };

  // ---------- PHASER GAME ----------
  const GAME_STATE = {
    running: false,
  };

  let gameSceneRef = null;

  function getGameSize() {
    const gameHost = document.getElementById("game");
    const rect = gameHost.getBoundingClientRect();
    const width = Math.max(640, Math.floor(rect.width));
    const height = Math.max(360, Math.floor(rect.height));
    return { width, height };
  }

  class WorkoutScene extends Phaser.Scene {
    constructor() {
      super("WorkoutScene");
      this.heroHP = 100;
      this.maxHeroHP = 100;
      this.monsterIdCounter = 1;
      this.elapsedMs = 0;
      this.spawnTimer = 0;
      this.lastChallengeMs = -9999;
      this.bossTimerMs = 0;
      this.challenge = {
        active: false,
        type: "squat",
        goal: 0,
        count: 0,
        timeLeftMs: 0,
        isBoss: false,
        targetByType: { squat: 0, curl: 0 },
        progressByType: { squat: 0, curl: 0 },
      };
    }

    create() {
      gameSceneRef = this;
      const { width, height } = this.scale;

      // Background layers
      this.bg = this.add.rectangle(width / 2, height / 2, width, height, 0x05070f).setOrigin(0.5);
      this.addGrid(width, height);
      this.addGround(width, height);

      // Groups
      this.monsters = this.add.group();
      this.projectiles = this.add.group();

      // Hero
      this.hero = this.add.rectangle(width * 0.12, height * 0.68, 40, 72, 0x46f0ff, 1);
      this.hero.setStrokeStyle(2, 0xffffff, 0.6);
      this.heroBaseX = this.hero.x;

      // HUD
      this.hpBarBg = this.add.rectangle(20, 16, 220, 16, 0x1a2447).setOrigin(0, 0);
      this.hpBarFill = this.add.rectangle(20, 16, 220, 16, 0x39d98a).setOrigin(0, 0);
      this.hpBarStroke = this.add.rectangle(20, 16, 220, 16).setOrigin(0, 0);
      this.hpBarStroke.setStrokeStyle(2, 0x7c5cff, 0.6);
      this.hpLabel = this.add.text(24, 14, "HP 100", {
        fontFamily: "Inter, Segoe UI, Arial",
        fontSize: "12px",
        color: "#e6ecff",
      });

      this.diffLabel = this.add.text(width - 220, 12, "Difficulty 1.0x", {
        fontFamily: "Inter, Segoe UI, Arial",
        fontSize: "12px",
        color: "#94a3c7",
      });

      // Visual attack flash
      this.attackFlash = this.add.rectangle(this.hero.x + 28, this.hero.y - 10, 24, 8, 0xffffff, 0);

      // Resize handling
      this.scale.on("resize", (gameSize) => {
        this.handleResize(gameSize);
      });
    }

    addGrid(width, height) {
      const g = this.add.graphics();
      g.lineStyle(1, 0x1a2447, 0.6);
      const step = 40;
      for (let x = 0; x <= width; x += step) {
        g.lineBetween(x, 0, x, height);
      }
      for (let y = 0; y <= height; y += step) {
        g.lineBetween(0, y, width, y);
      }
      g.setAlpha(0.25);
      this.grid = g;
    }

    addGround(width, height) {
      const groundY = height * 0.8;
      const ground = this.add.rectangle(width / 2, groundY, width, height * 0.4, 0x0b1020, 1);
      ground.setOrigin(0.5, 0);
      ground.setStrokeStyle(2, 0x7c5cff, 0.18);
      this.ground = ground;
      this.groundY = groundY;
    }

    handleResize(gameSize) {
      const { width, height } = gameSize;
      this.bg.setSize(width, height);
      this.bg.setPosition(width / 2, height / 2);

      this.grid.destroy();
      this.addGrid(width, height);

      this.ground.destroy();
      this.addGround(width, height);

      this.hero.setPosition(width * 0.12, height * 0.68);
      this.heroBaseX = this.hero.x;

      this.diffLabel.setPosition(width - 220, 12);
    }

    resetGame() {
      this.heroHP = this.maxHeroHP;
      this.elapsedMs = 0;
      this.spawnTimer = 0;
      this.bossTimerMs = 0;
      this.lastChallengeMs = -9999;
      this.challenge.active = false;
      this.challenge.count = 0;
      this.challenge.progressByType = { squat: 0, curl: 0 };

      this.monsters.getChildren().forEach((m) => m.destroy());
      this.projectiles.getChildren().forEach((p) => p.destroy());

      this.updateHPBar();
      this.updateDifficultyLabel(1);
    }

    startGame() {
      GAME_STATE.running = true;
      this.resetGame();
    }

    stopGame() {
      GAME_STATE.running = false;
    }

    getDifficulty() {
      // Difficulty ramps over 2 minutes.
      const t = Math.min(1, this.elapsedMs / 120000);
      const spawnInterval = Phaser.Math.Linear(2000, 800, t);
      const hpMultiplier = Phaser.Math.Linear(1, 1.8, t);
      const speedMultiplier = Phaser.Math.Linear(1, 1.6, t);
      return { t, spawnInterval, hpMultiplier, speedMultiplier };
    }

    updateDifficultyLabel(multiplier) {
      this.diffLabel.setText(`Difficulty ${multiplier.toFixed(2)}x`);
    }

    startChallenge({ type, goal, timeLimitMs, isBoss }) {
      if (this.challenge.active) return;
      this.challenge.active = true;
      this.challenge.type = type;
      this.challenge.goal = goal;
      this.challenge.count = 0;
      this.challenge.timeLeftMs = timeLimitMs;
      this.challenge.isBoss = isBoss;
      this.challenge.targetByType = { squat: 0, curl: 0 };
      this.challenge.progressByType = { squat: 0, curl: 0 };

      if (isBoss && type === "combo") {
        this.challenge.type = "combo";
        this.challenge.targetByType = { squat: 3, curl: 3 };
        this.challenge.goal = this.challenge.targetByType.squat + this.challenge.targetByType.curl;
      }

      const title = isBoss ? "Boss Gate" : "Challenge";
      setOverlay(title, this.getChallengeMessage(), true);
      setFormStatus("Complete the challenge", "neutral");
    }

    getChallengeMessage() {
      const seconds = Math.max(0, Math.ceil(this.challenge.timeLeftMs / 1000));
      if (this.challenge.type === "combo") {
        return `Do ${this.challenge.targetByType.squat} squats + ${this.challenge.targetByType.curl} curls. ` +
          `(${this.challenge.progressByType.squat}/${this.challenge.targetByType.squat} squats, ` +
          `${this.challenge.progressByType.curl}/${this.challenge.targetByType.curl} curls) • ${seconds}s`;
      }
      const label = this.challenge.type === "squat" ? "squats" : "curls";
      return `Do ${this.challenge.goal} ${label}. (${this.challenge.count}/${this.challenge.goal}) • ${seconds}s`;
    }

    resolveChallenge(success) {
      if (!this.challenge.active) return;
      this.challenge.active = false;
      this.lastChallengeMs = this.elapsedMs;

      if (success) {
        REPS.challengeWins += 1;
        updateChallengeRate();
        this.applyChallengeReward(this.challenge.isBoss);
        setOverlay("Success!", "Gate cleared. Keep moving!", true);
        sfx.kill();
      } else {
        REPS.challengeLosses += 1;
        updateChallengeRate();
        this.heroTakeHit(this.challenge.isBoss ? 22 : 14);
        setOverlay("Missed!", "The monster struck you.", true);
      }

      setTimeout(() => {
        if (GAME_STATE.running) {
          setOverlay("", "", false);
        }
      }, 700);
    }

    applyChallengeReward(isBoss) {
      const monsters = this.monsters.getChildren();
      if (!monsters.length) return;
      const damage = isBoss ? 90 : 45;
      monsters.slice().forEach((m) => {
        if (m && m.active) {
          this.damageMonster(m, damage);
        }
      });
    }

    handleChallengeRep(repInfo) {
      if (!this.challenge.active) return;
      const { movementType } = repInfo;

      if (this.challenge.type === "combo") {
        if (movementType === "squat" && this.challenge.progressByType.squat < this.challenge.targetByType.squat) {
          this.challenge.progressByType.squat += 1;
        } else if (
          movementType === "curl" &&
          this.challenge.progressByType.curl < this.challenge.targetByType.curl
        ) {
          this.challenge.progressByType.curl += 1;
        } else {
          return;
        }

        const totalDone = this.challenge.progressByType.squat + this.challenge.progressByType.curl;
        if (totalDone >= this.challenge.goal) {
          this.resolveChallenge(true);
          return;
        }
      } else {
        if (movementType !== this.challenge.type) return;
        this.challenge.count += 1;
        if (this.challenge.count >= this.challenge.goal) {
          this.resolveChallenge(true);
          return;
        }
      }

      setOverlay(this.challenge.isBoss ? "Boss Gate" : "Challenge", this.getChallengeMessage(), true);
      sfx.rep();
    }

    spawnMonster(difficulty) {
      const { width } = this.scale;
      const isTank = Math.random() < 0.28 + difficulty.t * 0.15;

      const baseHP = isTank ? 120 : 55;
      const baseSpeed = isTank ? 42 : 64;
      const hp = Math.round(baseHP * difficulty.hpMultiplier);
      const speed = baseSpeed * difficulty.speedMultiplier;

      const y = this.groundY - 24;
      const x = width + 40;

      const color = isTank ? 0xff6b6b : 0xffd166;
      const size = isTank ? { w: 52, h: 52 } : { w: 40, h: 40 };

      const monster = this.add.rectangle(x, y, size.w, size.h, color, 1);
      monster.setStrokeStyle(2, 0xffffff, 0.55);
      monster.type = isTank ? "tank" : "basic";
      monster.hp = hp;
      monster.maxHp = hp;
      monster.speed = speed;
      monster.id = this.monsterIdCounter++;

      const hpBarBg = this.add.rectangle(x - size.w / 2, y - size.h / 2 - 10, size.w, 6, 0x1a2447, 1).setOrigin(0, 0.5);
      const hpBarFill = this.add.rectangle(x - size.w / 2, y - size.h / 2 - 10, size.w, 6, 0x46f0ff, 1).setOrigin(0, 0.5);

      monster.hpBarBg = hpBarBg;
      monster.hpBarFill = hpBarFill;

      this.monsters.add(monster);
    }

    updateMonsterHPBar(monster) {
      const pct = Phaser.Math.Clamp(monster.hp / monster.maxHp, 0, 1);
      monster.hpBarFill.width = monster.width * pct;
      monster.hpBarFill.fillColor = pct > 0.5 ? 0x46f0ff : pct > 0.25 ? 0xffd166 : 0xff4d6d;
    }

    findNearestMonster() {
      let nearest = null;
      let bestDist = Infinity;
      const heroX = this.hero.x;
      this.monsters.getChildren().forEach((m) => {
        const d = m.x - heroX;
        if (d >= 0 && d < bestDist) {
          bestDist = d;
          nearest = m;
        }
      });
      return nearest;
    }

    fireProjectile(damage, label) {
      const target = this.findNearestMonster();
      if (!target) return false;

      const proj = this.add.circle(this.hero.x + 28, this.hero.y - 12, 8, 0x7c5cff, 1);
      proj.setStrokeStyle(2, 0xffffff, 0.7);
      proj.damage = damage;
      proj.speed = 460;
      proj.targetId = target.id;
      proj.vx = 0;
      proj.vy = 0;

      const dx = target.x - proj.x;
      const dy = target.y - proj.y;
      const len = Math.max(1, Math.hypot(dx, dy));
      proj.vx = (dx / len) * proj.speed;
      proj.vy = (dy / len) * proj.speed;

      this.projectiles.add(proj);
      this.flashAttack();
      this.spawnFloatingText(this.hero.x + 70, this.hero.y - 40, label, "#46f0ff");
      sfx.rep();
      return true;
    }

    flashAttack() {
      this.attackFlash.setAlpha(0.9);
      this.tweens.add({
        targets: this.attackFlash,
        alpha: 0,
        duration: 140,
        ease: "Quad.easeOut",
      });
    }

    spawnFloatingText(x, y, text, color) {
      const t = this.add.text(x, y, text, {
        fontFamily: "Inter, Segoe UI, Arial",
        fontSize: "16px",
        fontStyle: "700",
        color,
        stroke: "#05070f",
        strokeThickness: 4,
      });
      t.setDepth(10);
      this.tweens.add({
        targets: t,
        y: y - 36,
        alpha: 0,
        duration: 800,
        ease: "Cubic.easeOut",
        onComplete: () => t.destroy(),
      });
    }

    damageMonster(monster, damage) {
      monster.hp -= damage;
      this.updateMonsterHPBar(monster);
      sfx.hit();
      if (monster.hp <= 0) {
        sfx.kill();
        this.spawnFloatingText(monster.x, monster.y - 40, "KO!", "#39d98a");
        monster.hpBarBg.destroy();
        monster.hpBarFill.destroy();
        monster.destroy();
      }
    }

    heroTakeHit(amount) {
      this.heroHP = Math.max(0, this.heroHP - amount);
      this.updateHPBar();
      sfx.hurt();
      this.tweens.add({
        targets: this.hero,
        x: this.heroBaseX - 8,
        duration: 60,
        yoyo: true,
        repeat: 2,
        ease: "Sine.easeInOut",
        onComplete: () => {
          this.hero.x = this.heroBaseX;
        },
      });

      if (this.heroHP <= 0) {
        this.onGameOver();
      }
    }

    updateHPBar() {
      const pct = Phaser.Math.Clamp(this.heroHP / this.maxHeroHP, 0, 1);
      this.hpBarFill.width = 220 * pct;
      this.hpBarFill.fillColor = pct > 0.5 ? 0x39d98a : pct > 0.25 ? 0xffd166 : 0xff4d6d;
      this.hpLabel.setText(`HP ${Math.round(this.heroHP)}`);
    }

    onGameOver() {
      GAME_STATE.running = false;
      sfx.gameOver();
      setOverlay("Game Over", "Monsters broke through. Press Start to try again.", true);
    }

    handleRep(repInfo) {
      if (!GAME_STATE.running) return;
      if (this.challenge.active) {
        this.handleChallengeRep(repInfo);
        return;
      }
      const { damage, bonusDamage, qualityLabel } = repInfo;
      const label = bonusDamage > 0 ? `+${bonusDamage} DMG` : qualityLabel;
      this.fireProjectile(damage, label);
    }

    update(time, delta) {
      if (!GAME_STATE.running) return;

      this.elapsedMs += delta;
      const difficulty = this.getDifficulty();
      this.updateDifficultyLabel(difficulty.hpMultiplier);

      if (this.challenge.active) {
        this.challenge.timeLeftMs -= delta;
        if (this.challenge.timeLeftMs <= 0) {
          this.resolveChallenge(false);
        } else {
          setOverlay(this.challenge.isBoss ? "Boss Gate" : "Challenge", this.getChallengeMessage(), true);
        }
        return;
      }

      const pref = getExercisePreference();

      this.bossTimerMs += delta;
      if (this.bossTimerMs >= 45000) {
        this.bossTimerMs = 0;
        if (pref === "auto") {
          this.startChallenge({ type: "combo", goal: 6, timeLimitMs: 16000, isBoss: true });
        } else {
          const goal = pref === "squat" ? 6 : 7;
          this.startChallenge({ type: pref, goal, timeLimitMs: 16000, isBoss: true });
        }
        return;
      }

      const nearest = this.findNearestMonster();
      if (
        nearest &&
        nearest.x - this.hero.x < 240 &&
        this.elapsedMs - this.lastChallengeMs > 8000 &&
        this.elapsedMs > 4000
      ) {
        const type = pref === "auto" ? (Math.random() < 0.5 ? "squat" : "curl") : pref;
        const goal = type === "squat" ? 4 : 5;
        this.startChallenge({ type, goal, timeLimitMs: 12000, isBoss: false });
        return;
      }

      // Spawning
      this.spawnTimer += delta;
      if (this.spawnTimer >= difficulty.spawnInterval) {
        this.spawnTimer = 0;
        this.spawnMonster(difficulty);
      }

      const heroHitX = this.hero.x + 30;

      // Monsters advance
      this.monsters.getChildren().forEach((m) => {
        m.x -= (m.speed * delta) / 1000;
        m.hpBarBg.x = m.x - m.width / 2;
        m.hpBarFill.x = m.x - m.width / 2;

        if (m.x <= heroHitX) {
          m.hpBarBg.destroy();
          m.hpBarFill.destroy();
          m.destroy();
          this.heroTakeHit(m.type === "tank" ? 16 : 10);
        }
      });

      // Projectiles advance and collide
      this.projectiles.getChildren().forEach((p) => {
        p.x += (p.vx * delta) / 1000;
        p.y += (p.vy * delta) / 1000;

        // Find target by id; fall back to nearest if gone
        let target = this.monsters.getChildren().find((m) => m.id === p.targetId);
        if (!target) {
          target = this.findNearestMonster();
          if (target) {
            const dx = target.x - p.x;
            const dy = target.y - p.y;
            const len = Math.max(1, Math.hypot(dx, dy));
            p.vx = (dx / len) * p.speed;
            p.vy = (dy / len) * p.speed;
            p.targetId = target.id;
          }
        }

        if (target) {
          const dist = Phaser.Math.Distance.Between(p.x, p.y, target.x, target.y);
          if (dist <= target.width * 0.45 + p.radius) {
            this.damageMonster(target, p.damage);
            p.destroy();
          }
        }

        // Cull off-screen projectiles
        if (p.x > this.scale.width + 100 || p.y < -100 || p.y > this.scale.height + 100) {
          p.destroy();
        }
      });
    }
  }

  // Create Phaser game sized to container.
  const initialSize = getGameSize();
  const phaserGame = new Phaser.Game({
    type: Phaser.AUTO,
    parent: "game",
    width: initialSize.width,
    height: initialSize.height,
    backgroundColor: "#05070f",
    scene: [WorkoutScene],
    scale: {
      mode: Phaser.Scale.NONE,
      width: initialSize.width,
      height: initialSize.height,
    },
    render: {
      antialias: true,
      pixelArt: false,
    },
  });

  // Resize Phaser when the host resizes.
  const resizeObserver = new ResizeObserver(() => {
    const size = getGameSize();
    phaserGame.scale.resize(size.width, size.height);
  });
  resizeObserver.observe(document.getElementById("game"));

  // ---------- MEDIAPIPE POSE + MOVEMENT DETECTION ----------
  const MIN_VISIBILITY = 0.5;

  const POSE = {
    pose: null,
    camera: null,
    running: false,
    calibrating: false,
    calibrationStartMs: 0,
    calibrationSamples: [],
    baselineHipY: null,
    lastPoseMs: 0,
    upperBodyOnly: false,
    upperBodyStartMs: 0,
  };

  const REPS = {
    count: 0,
    state: "up", // squat: "up" | "down"
    downStartMs: 0,
    downValid: false,
    curlState: "down", // curl: "down" | "up"
    curlUpStartMs: 0,
    curlUpValid: false,
    cooldownUntilMs: 0,
    lastRepMs: 0,
    streak: 0,
    bonusDamage: 0,
    bestStreak: 0,
    challengeWins: 0,
    challengeLosses: 0,
  };

  const SQUAT_RULES = {
    downAngle: 100,
    upAngle: 170,
    unevenDiff: 20,
    minDownHoldMs: 200,
    repCooldownMs: 500,
    streakWindowMs: 3000,
    depthDelta: 0.05,
  };

  // Tuned to be more forgiving for webcam curls.
  const CURL_RULES = {
    downAngle: 165,
    upAngle: 65,
    unevenDiff: 30,
    minUpHoldMs: 120,
  };

  const BASE_DAMAGE = 25;
  const MAX_BONUS = 25;

  function clampBonus(streak) {
    return Math.min(MAX_BONUS, Math.max(0, (streak - 1) * 5));
  }

  function nowMs() {
    return performance.now();
  }

  let sessionStartMs = 0;
  let sessionTimerId = null;

  function startSessionTimer() {
    sessionStartMs = nowMs();
    if (sessionTimerId) clearInterval(sessionTimerId);
    sessionTimerId = setInterval(() => {
      if (!POSE.running || !sessionDurationEl) return;
      const elapsed = nowMs() - sessionStartMs;
      sessionDurationEl.textContent = formatDuration(elapsed);
    }, 500);
  }

  function stopSessionTimer() {
    if (sessionTimerId) clearInterval(sessionTimerId);
    sessionTimerId = null;
  }

  function getLandmark(landmarks, index) {
    const lm = landmarks[index];
    if (!lm) return null;
    if (lm.visibility != null && lm.visibility < MIN_VISIBILITY) return null;
    return lm;
  }

  function angleAtJoint(a, b, c) {
    const v1x = a.x - b.x;
    const v1y = a.y - b.y;
    const v2x = c.x - b.x;
    const v2y = c.y - b.y;
    const dot = v1x * v2x + v1y * v2y;
    const m1 = Math.hypot(v1x, v1y);
    const m2 = Math.hypot(v2x, v2y);
    if (m1 < 1e-5 || m2 < 1e-5) return NaN;
    const cos = Phaser.Math.Clamp(dot / (m1 * m2), -1, 1);
    const rad = Math.acos(cos);
    return Phaser.Math.RadToDeg(rad);
  }

  function avg(a, b) {
    return (a + b) / 2;
  }

  function meanOfFinite(values) {
    const finite = values.filter((v) => Number.isFinite(v));
    if (!finite.length) return NaN;
    return finite.reduce((s, v) => s + v, 0) / finite.length;
  }

  // Decide whether the user is more likely doing curls vs squats right now.
  function getMovementIntent(kneeL, kneeR, elbowL, elbowR) {
    const kneeAvg = meanOfFinite([kneeL, kneeR]);
    const elbowAvg = meanOfFinite([elbowL, elbowR]);

    const kneeScore = Number.isFinite(kneeAvg) ? Phaser.Math.Clamp(160 - kneeAvg, 0, 70) : 0;
    const elbowScore = Number.isFinite(elbowAvg) ? Phaser.Math.Clamp(140 - elbowAvg, 0, 100) : 0;

    if (elbowScore > kneeScore + 12) return "curl";
    if (kneeScore > elbowScore + 12) return "squat";
    return "either";
  }

  function updateCalibration(hipY, ts) {
    if (!POSE.calibrating) return;
    const elapsed = ts - POSE.calibrationStartMs;
    POSE.calibrationSamples.push(hipY);

    if (elapsed >= 1000) {
      const sum = POSE.calibrationSamples.reduce((s, v) => s + v, 0);
      POSE.baselineHipY = sum / Math.max(1, POSE.calibrationSamples.length);
      POSE.upperBodyOnly = false;
      POSE.calibrating = false;
      setOverlay("Calibrated", "Baseline captured. Squat or curl to attack!", true);
      setTimeout(() => {
        if (GAME_STATE.running) {
          setOverlay("", "", false);
        }
      }, 650);
      setCameraStatus("Tracking live.", "good");
    }
  }

  function beginCalibration(ts, message) {
    if (POSE.calibrating) return;
    POSE.calibrating = true;
    POSE.calibrationStartMs = ts;
    POSE.calibrationSamples = [];
    POSE.baselineHipY = null;
    POSE.upperBodyStartMs = 0;
    setOverlay("Calibrating", message, true);
    setFormStatus("Calibrating...", "neutral");
  }

  function updateUpperBodyCalibration(ts) {
    if (!POSE.calibrating) return;
    if (!POSE.upperBodyStartMs) {
      POSE.upperBodyStartMs = ts;
    }
    if (ts - POSE.upperBodyStartMs >= 1000) {
      POSE.upperBodyOnly = true;
      POSE.baselineHipY = null;
      POSE.calibrating = false;
      setOverlay("Upper-body mode", "Curls enabled. Show full body for squats.", true);
      setTimeout(() => {
        if (GAME_STATE.running) {
          setOverlay("", "", false);
        }
      }, 900);
      setCameraStatus("Upper-body tracking.", "good");
    }
  }

  function registerRep(ts, movementLabel, movementType) {
    REPS.count += 1;
    updateRepCount(REPS.count);

    // Streak: reps within 3 seconds increase bonus damage.
    if (ts - REPS.lastRepMs <= SQUAT_RULES.streakWindowMs) {
      REPS.streak += 1;
    } else {
      REPS.streak = 1;
    }

    REPS.bestStreak = Math.max(REPS.bestStreak, REPS.streak);
    REPS.bonusDamage = clampBonus(REPS.streak);
    updateStreakUI(REPS.streak, REPS.bonusDamage);

    const damage = BASE_DAMAGE + REPS.bonusDamage;
    const qualityLabel = REPS.bonusDamage >= 20 ? "Perfect!" : movementLabel;

    REPS.lastRepMs = ts;
    REPS.cooldownUntilMs = ts + SQUAT_RULES.repCooldownMs;

    if (gameSceneRef) {
      gameSceneRef.handleRep({
        damage,
        bonusDamage: REPS.bonusDamage,
        qualityLabel,
        movementType,
      });
    }
  }

  function evaluateSquat(leftAngle, rightAngle, hipY, ts, allowFormMessage) {
    const bothAnglesValid = Number.isFinite(leftAngle) && Number.isFinite(rightAngle);
    const hasBaseline = POSE.baselineHipY != null;
    if (!bothAnglesValid || !hasBaseline) {
      return { counted: false, inRange: false };
    }

    const diff = Math.abs(leftAngle - rightAngle);
    const hipDelta = hipY - POSE.baselineHipY;

    const isDown = leftAngle < SQUAT_RULES.downAngle && rightAngle < SQUAT_RULES.downAngle;
    const isUp = leftAngle > SQUAT_RULES.upAngle && rightAngle > SQUAT_RULES.upAngle;

    const uneven = diff > SQUAT_RULES.unevenDiff;
    const deepEnough = hipDelta >= SQUAT_RULES.depthDelta;

    const inRange = isDown || REPS.state === "down" || (leftAngle < 140 && rightAngle < 140);

    // Form messaging priority for squat
    if (allowFormMessage && inRange) {
      if (isDown && uneven) {
        setFormStatus("Uneven squat", "bad");
      } else if (isDown && !deepEnough) {
        setFormStatus("Go deeper", "warn");
      } else if (isDown && deepEnough && !uneven) {
        setFormStatus("Good squat", "good");
      } else if (!isUp) {
        setFormStatus("Stand tall", "neutral");
      }
    }

    const now = ts;

    // Down state handling
    if (isDown && REPS.state === "up") {
      REPS.state = "down";
      REPS.downStartMs = now;
      REPS.downValid = deepEnough && !uneven;
    } else if (isDown && REPS.state === "down") {
      if (!deepEnough || uneven) {
        REPS.downValid = false;
      }
    }

    const heldLongEnough = now - REPS.downStartMs >= SQUAT_RULES.minDownHoldMs;
    const cooldownOver = now >= REPS.cooldownUntilMs;

    let counted = false;
    if (isUp && REPS.state === "down") {
      const canCount = REPS.downValid && heldLongEnough && cooldownOver;
      if (canCount) {
        registerRep(now, "Squat!", "squat");
        counted = true;
      }
      REPS.state = "up";
      REPS.downValid = false;
    }

    return { counted, inRange };
  }

  function evaluateCurl(leftElbowAngle, rightElbowAngle, ts, allowFormMessage) {
    const leftValid = Number.isFinite(leftElbowAngle);
    const rightValid = Number.isFinite(rightElbowAngle);
    if (!leftValid && !rightValid) {
      return { counted: false, inRange: false };
    }

    const bothValid = leftValid && rightValid;
    const effectiveAngle = bothValid ? avg(leftElbowAngle, rightElbowAngle) : leftValid ? leftElbowAngle : rightElbowAngle;

    const diff = bothValid ? Math.abs(leftElbowAngle - rightElbowAngle) : 0;
    const uneven = bothValid && diff > CURL_RULES.unevenDiff;

    const isCurlUp = effectiveAngle < CURL_RULES.upAngle;
    const isCurlDown = effectiveAngle > CURL_RULES.downAngle;

    const inRange = isCurlUp || REPS.curlState === "up" || effectiveAngle < 120;

    if (allowFormMessage && inRange) {
      if (isCurlUp && uneven) {
        setFormStatus("Uneven curl", "bad");
      } else if (isCurlUp && !uneven) {
        setFormStatus(bothValid ? "Good curl" : "Curl detected", "good");
      } else if (!isCurlDown) {
        setFormStatus("Lower arms", "neutral");
      }
    }

    const cooldownOver = ts >= REPS.cooldownUntilMs;
    const heldLongEnough = ts - REPS.curlUpStartMs >= CURL_RULES.minUpHoldMs;

    if (isCurlUp && REPS.curlState === "down") {
      REPS.curlState = "up";
      REPS.curlUpStartMs = ts;
      REPS.curlUpValid = !uneven;
    } else if (isCurlUp && REPS.curlState === "up") {
      if (uneven) {
        REPS.curlUpValid = false;
      }
    }

    let counted = false;
    if (isCurlDown && REPS.curlState === "up") {
      const canCount = REPS.curlUpValid && heldLongEnough && cooldownOver;
      if (canCount) {
        registerRep(ts, "Curl!", "curl");
        counted = true;
      }
      REPS.curlState = "down";
      REPS.curlUpValid = false;
    }

    return { counted, inRange };
  }

  function drawPose(results) {
    const { width, height } = poseCanvasEl;
    poseCtx.save();
    poseCtx.clearRect(0, 0, width, height);

    if (results.poseLandmarks) {
      poseCtx.globalAlpha = 0.9;
      drawConnectors(poseCtx, results.poseLandmarks, POSE_CONNECTIONS, {
        color: "#46f0ff",
        lineWidth: 3,
      });
      drawLandmarks(poseCtx, results.poseLandmarks, {
        color: "#7c5cff",
        fillColor: "#46f0ff",
        radius: 4,
      });
    }

    poseCtx.restore();
  }

  function handlePoseResults(results) {
    const ts = nowMs();
    POSE.lastPoseMs = ts;

    // Match canvas to video size for crisp overlay.
    const vw = videoEl.videoWidth || 640;
    const vh = videoEl.videoHeight || 480;
    if (poseCanvasEl.width !== vw || poseCanvasEl.height !== vh) {
      poseCanvasEl.width = vw;
      poseCanvasEl.height = vh;
    }

    drawPose(results);

    const landmarks = results.poseLandmarks;
    if (!landmarks) {
      updateKneeAngles(NaN, NaN);
      updateElbowAngles(NaN, NaN);
      setFormStatus("No pose", "bad");
      return;
    }

    // Legs: hips/knees/ankles (23-28)
    const lHip = getLandmark(landmarks, 23);
    const lKnee = getLandmark(landmarks, 25);
    const lAnkle = getLandmark(landmarks, 27);
    const rHip = getLandmark(landmarks, 24);
    const rKnee = getLandmark(landmarks, 26);
    const rAnkle = getLandmark(landmarks, 28);

    // Arms: shoulders/elbows/wrists (11-16)
    const lShoulder = getLandmark(landmarks, 11);
    const lElbow = getLandmark(landmarks, 13);
    const lWrist = getLandmark(landmarks, 15);
    const rShoulder = getLandmark(landmarks, 12);
    const rElbow = getLandmark(landmarks, 14);
    const rWrist = getLandmark(landmarks, 16);

    const kneeAnglesValid = lHip && lKnee && lAnkle && rHip && rKnee && rAnkle;
    const elbowAnglesValid = lShoulder && lElbow && lWrist && rShoulder && rElbow && rWrist;
    const anyUpperBody =
      (lShoulder && lElbow && lWrist) ||
      (rShoulder && rElbow && rWrist);

    const leftKneeAngle = kneeAnglesValid ? angleAtJoint(lHip, lKnee, lAnkle) : NaN;
    const rightKneeAngle = kneeAnglesValid ? angleAtJoint(rHip, rKnee, rAnkle) : NaN;
    updateKneeAngles(leftKneeAngle, rightKneeAngle);

    const leftElbowAngle = elbowAnglesValid ? angleAtJoint(lShoulder, lElbow, lWrist) : NaN;
    const rightElbowAngle = elbowAnglesValid ? angleAtJoint(rShoulder, rElbow, rWrist) : NaN;
    updateElbowAngles(leftElbowAngle, rightElbowAngle);

    if (!kneeAnglesValid && !elbowAnglesValid) {
      setFormStatus("Move into view", "warn");
      return;
    }

    const hipY = kneeAnglesValid ? avg(lHip.y, rHip.y) : null;

    const pref = getExercisePreference();
    if (hipY != null && pref !== "curl") {
      POSE.upperBodyOnly = false;
    }

    if (POSE.calibrating) {
      setFormStatus("Calibrating...", "neutral");
      if (pref === "squat") {
        if (hipY != null) {
          updateCalibration(hipY, ts);
        } else {
          setFormStatus("Show full body for squats", "warn");
          POSE.upperBodyStartMs = 0;
        }
      } else if (pref === "curl") {
        if (anyUpperBody) {
          updateUpperBodyCalibration(ts);
        } else {
          POSE.upperBodyStartMs = 0;
        }
      } else {
        if (hipY != null) {
          updateCalibration(hipY, ts);
        } else if (anyUpperBody) {
          updateUpperBodyCalibration(ts);
        } else {
          POSE.upperBodyStartMs = 0;
        }
      }
      return;
    }

    if (pref !== "curl" && hipY != null && POSE.baselineHipY == null) {
      beginCalibration(ts, "Stand tall for 1 second to calibrate squats.");
      return;
    }

    let intent =
      pref === "auto"
        ? getMovementIntent(leftKneeAngle, rightKneeAngle, leftElbowAngle, rightElbowAngle)
        : pref;

    if (POSE.upperBodyOnly && intent === "squat") {
      setFormStatus("Show full body for squats", "warn");
    }

    // When curls are dominant, evaluate curls first and suppress squat messaging.
    if (intent === "curl") {
      const curlResult = evaluateCurl(leftElbowAngle, rightElbowAngle, ts, true);
      if (curlResult.counted) return;
      if (hipY != null) {
        evaluateSquat(leftKneeAngle, rightKneeAngle, hipY, ts, false);
      }
      return;
    }

    // Default: squat-first, then curls if no squat rep counted.
    let squatContext = { counted: false, inRange: false };
    if (hipY != null && !POSE.upperBodyOnly) {
      squatContext = evaluateSquat(leftKneeAngle, rightKneeAngle, hipY, ts, true);
    } else if (intent === "squat") {
      setFormStatus("Show full body for squats", "warn");
      if (pref === "squat") {
        return;
      }
    }

    if (squatContext.counted) {
      return;
    }

    const allowCurlFormMessage = intent !== "squat" && !squatContext.inRange;
    evaluateCurl(leftElbowAngle, rightElbowAngle, ts, allowCurlFormMessage);
  }

  async function initPose() {
    if (POSE.pose) return POSE.pose;

    const pose = new Pose({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`,
    });

    pose.setOptions({
      modelComplexity: 1,
      smoothLandmarks: true,
      enableSegmentation: false,
      smoothSegmentation: false,
      minDetectionConfidence: 0.6,
      minTrackingConfidence: 0.6,
    });

    pose.onResults(handlePoseResults);
    POSE.pose = pose;
    return pose;
  }

  async function startCamera() {
    const pose = await initPose();
    setCameraStatus("Requesting camera...", "neutral");

    // Use MediaPipe Camera helper for efficient frame delivery.
    const camera = new Camera(videoEl, {
      onFrame: async () => {
        if (!POSE.running || !pose) return;
        await pose.send({ image: videoEl });
      },
      width: 640,
      height: 480,
    });

    POSE.camera = camera;

    try {
      await camera.start();
      setCameraStatus("Camera live.", "good");
      return true;
    } catch (err) {
      console.error(err);
      setCameraStatus("Camera blocked. Check permissions.", "bad");
      setOverlay(
        "Camera Error",
        "We could not access your webcam. Allow camera permissions in Chrome and try again.",
        true
      );
      return false;
    }
  }

  function stopCamera() {
    if (POSE.camera && POSE.camera.video) {
      const stream = POSE.camera.video.srcObject;
      if (stream && stream.getTracks) {
        stream.getTracks().forEach((t) => t.stop());
      }
      POSE.camera.video.srcObject = null;
    }
    POSE.camera = null;
  }

  function resetRepState() {
    REPS.count = 0;
    REPS.state = "up";
    REPS.downStartMs = 0;
    REPS.downValid = false;
    REPS.curlState = "down";
    REPS.curlUpStartMs = 0;
    REPS.curlUpValid = false;
    REPS.cooldownUntilMs = 0;
    REPS.lastRepMs = 0;
    REPS.streak = 0;
    REPS.bonusDamage = 0;
    REPS.bestStreak = 0;
    REPS.challengeWins = 0;
    REPS.challengeLosses = 0;

    updateRepCount(0);
    updateStreakUI(0, 0);
    updateKneeAngles(NaN, NaN);
    updateElbowAngles(NaN, NaN);
    setFormStatus("Stand tall", "neutral");
    if (sessionDurationEl) sessionDurationEl.textContent = "00:00";
    updateChallengeRate();
  }

  async function startExperience() {
    ensureAudio();
    startBtn.disabled = true;
    stopBtn.disabled = false;

    if (gameSceneRef) {
      gameSceneRef.startGame();
    }

    resetRepState();
    startSessionTimer();

    POSE.running = true;
    POSE.calibrating = true;
    POSE.calibrationStartMs = nowMs();
    POSE.calibrationSamples = [];
    POSE.baselineHipY = null;
    POSE.upperBodyOnly = false;
    POSE.upperBodyStartMs = 0;

    const pref = getExercisePreference();
    const message =
      pref === "squat"
        ? "Stand tall (full body) for 1 second..."
        : pref === "curl"
          ? "Hold still for 1 second. Upper body is enough."
          : "Stand tall for 1 second. Upper body works for curls.";
    setOverlay("Calibrating", message, true);

    const ok = await startCamera();
    if (!ok) {
      POSE.running = false;
      POSE.calibrating = false;
      if (gameSceneRef) gameSceneRef.stopGame();
      startBtn.disabled = false;
      stopBtn.disabled = true;
      stopSessionTimer();
    }
  }

  function stopExperience() {
    POSE.running = false;
    POSE.calibrating = false;
    stopCamera();
    stopSessionTimer();

    if (gameSceneRef) {
      gameSceneRef.stopGame();
    }

    startBtn.disabled = false;
    stopBtn.disabled = true;

    setCameraStatus("Camera stopped.", "neutral");
    setOverlay("Stopped", "Press Start to recalibrate and play.", true);
  }

  // Start / Stop button wiring
  startBtn.addEventListener("click", () => {
    startExperience().catch((err) => {
      console.error(err);
      setOverlay("Error", "Something went wrong starting the demo.", true);
      startBtn.disabled = false;
      stopBtn.disabled = true;
    });
  });

  stopBtn.addEventListener("click", () => {
    stopExperience();
  });

  if (exerciseSelectEl) {
    exerciseSelectEl.addEventListener("change", () => {
      updateGuideMode();
    });
  }

  // If the tab becomes hidden, pause camera to be a good citizen.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && POSE.running) {
      stopExperience();
    }
  });

  // Initial UI state.
  setOverlay("Ready?", "Press Start to calibrate and play.", true);
  setCameraStatus("Camera idle.", "neutral");
  updateRepCount(0);
  updateStreakUI(0, 0);
  updateKneeAngles(NaN, NaN);
  updateElbowAngles(NaN, NaN);
  setFormStatus("Stand tall", "neutral");
  if (sessionDurationEl) sessionDurationEl.textContent = "00:00";
  updateChallengeRate();
  updateGuideMode();
})();
