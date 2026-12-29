import * as THREE from 'three';
import { CFG } from './config.js';

const GROUND_Y = 0.16;

export class Player {
  constructor(scene, models) {
    this.scene = scene;
    this.models = models;

    this.root = models.instantiate('character');
    this.j = {
      torso: models.joint(this.root, 'torso'),
      head: models.joint(this.root, 'head'),
      armL: models.joint(this.root, 'arm_l'),
      armR: models.joint(this.root, 'arm_r'),
      legL: models.joint(this.root, 'leg_l'),
      legR: models.joint(this.root, 'leg_r'),
    };
    scene.add(this.root);

    this.board = models.instantiate('hoverboard');
    this.board.position.y = 0.06;
    this.board.visible = false;
    this.root.add(this.board);

    // blob shadow fallback (used when shadows off)
    this.reset();
  }

  reset() {
    this.lane = 1;
    this.x = 0;
    this.y = GROUND_Y;
    this.vy = 0;
    this.onGround = true;
    this.rollT = 0;
    this.runPhase = 0;
    this.lean = 0;
    this.jumpBufT = 0;
    this.landT = 0;

    this.boardCount = CFG.hoverboard.start;
    this.boardT = 0;
    this.magnetT = 0;
    this.jetpackT = 0;
    this.sneakersT = 0;
    this.x2T = 0;

    this.root.position.set(0, GROUND_Y, 0);
    this.root.rotation.set(0, 0, 0);
    this.board.visible = false;
    this.root.visible = true;
  }

  get rolling() { return this.rollT > 0; }
  get height() { return this.rolling ? 0.7 : CFG.playerHeight; }

  moveLeft() { if (this.lane > 0) this.lane--; }
  moveRight() { if (this.lane < 2) this.lane++; }

  jump() {
    if (this.jetpackT > 0) return;
    if (this.onGround) {
      this.vy = this.sneakersT > 0 ? CFG.jumpVelSneakers : CFG.jumpVel;
      this.onGround = false;
      this.rollT = 0;
      return 'jump';
    }
    this.jumpBufT = 0.15; // input buffer: jump fires the frame we land
    return null;
  }

  roll() {
    if (this.onGround) {
      this.rollT = CFG.rollTime;
      return 'roll';
    }
    this.vy = Math.min(this.vy, -14); // air-dive
    return 'dive';
  }

  useBoard() {
    if (this.boardCount <= 0 || this.boardT > 0) return false;
    this.boardCount--;
    this.boardT = CFG.hoverboard.time;
    this.board.visible = true;
    return true;
  }

  // Returns 'crash' handled by caller; here we only do motion+anim.
  update(dt, speed, t) {
    // power timers
    if (this.boardT > 0) this.boardT -= dt;
    if (this.magnetT > 0) this.magnetT -= dt;
    if (this.sneakersT > 0) this.sneakersT -= dt;
    if (this.x2T > 0) this.x2T -= dt;
    if (this.boardT <= 0 && this.board.visible) this.board.visible = false;

    // jetpack flight
    if (this.jetpackT > 0) {
      this.jetpackT -= dt;
      const targetY = 4.6;
      this.y += (targetY - this.y) * Math.min(1, dt * 6);
      this.vy = 0;
      this.onGround = false;
      if (this.jetpackT <= 0) { this.vy = 0; }
    } else {
      // lateral
      const tx = CFG.laneX[this.lane];
      this.x += (tx - this.x) * (1 - Math.exp(-dt * CFG.laneSnap));
      // vertical
      if (!this.onGround) {
        this.vy += CFG.gravity * dt;
        this.y += this.vy * dt;
        if (this.y <= GROUND_Y) {
          this.y = GROUND_Y;
          this.vy = 0;
          this.onGround = true;
          this.landT = 0.12;
          if (this.jumpBufT > 0) { this.jumpBufT = 0; this.jump(); }
        }
      }
    }

    if (this.rollT > 0) this.rollT -= dt;
    if (this.jumpBufT > 0) this.jumpBufT -= dt;
    if (this.landT > 0) this.landT -= dt;

    // ---- procedural animation (targets damped for smooth blending) ----
    const j = this.j;
    if (!this._pose) this._pose = {legL:0,legR:0,armL:0,armR:0,armLz:0.12,armRz:-0.12,torso:0.14,torsoY:0.8,head:-0.1};
    const P = this._pose;
    const flying = this.jetpackT > 0;
    const boarding = this.boardT > 0;

    if (this.onGround && !this.rolling && !flying && !boarding) {
      this.runPhase += dt * (4.5 + speed * 0.55);
      const s = Math.sin(this.runPhase);
      const c = Math.cos(this.runPhase);
      P.legL = s * 0.95;
      P.legR = -s * 0.95;
      P.armL = -s * 0.85;
      P.armR = s * 0.85;
      P.armLz = 0.12;
      P.armRz = -0.12;
      P.torso = 0.14;
      P.torsoY = 0.80 + Math.abs(c) * 0.05 - (this.landT > 0 ? 0.09 : 0);
      P.head = -0.1;
    } else if (this.rolling) {
      const k = 1 - this.rollT / CFG.rollTime;
      P.torso = -k * Math.PI * 2 * 0.9 - 0.2;
      P.legL = 0.9;
      P.legR = 0.7;
      P.armL = 0.8;
      P.armR = 0.8;
      P.torsoY = 0.62;
    } else if (flying) {
      P.legL = 0.25;
      P.legR = -0.15;
      P.armL = -2.6;
      P.armR = -2.6;
      P.torso = 0.05;
      P.torsoY = 0.80;
    } else if (boarding) {
      P.legL = 0.18;
      P.legR = -0.12;
      P.armL = -0.3;
      P.armR = 0.3;
      P.armLz = 0.5;
      P.armRz = -0.5;
      P.torso = 0.1;
      P.torsoY = 0.74 + Math.sin(t * 6) * 0.02;
    } else {
      // airborne
      P.legL = -0.55;
      P.legR = 0.35;
      P.armL = -0.6;
      P.armR = -0.6;
      P.torso = 0.2;
      P.torsoY = 0.80;
    }

    const blend = 1 - Math.exp(-dt * (this.rolling ? 40 : 22));
    const damp = (obj, prop, target) => { obj[prop] += (target - obj[prop]) * blend; };
    damp(j.legL.rotation,'x',P.legL); damp(j.legR.rotation,'x',P.legR);
    damp(j.armL.rotation,'x',P.armL); damp(j.armR.rotation,'x',P.armR);
    damp(j.armL.rotation,'z',P.armLz); damp(j.armR.rotation,'z',P.armRz);
    damp(j.torso.rotation,'x',P.torso); damp(j.torso.position,'y',P.torsoY);
    damp(j.head.rotation,'x',P.head);

    // lean into lane changes
    const tx = CFG.laneX[this.lane];
    this.lean += ((tx - this.x) * 0.22 - this.lean) * (1 - Math.exp(-dt * 12));
    this.root.rotation.z = -this.lean;
    this.root.rotation.y = this.lean * 0.6;

    this.root.position.x = this.x;
    this.root.position.y = this.y;
  }
}