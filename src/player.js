import * as THREE from 'three';
import { CFG } from './config.js?v=4';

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
    this._mememanLook(models);

    this.board = models.instantiate('hoverboard');
    this.board.position.y = 0.06;
    this.board.visible = false;
    this.root.add(this.board);

    // blob shadow fallback (used when shadows off)
    this.reset();
  }

  // Meme Man look: bald pale head (cap/hood hidden), coin.png face on the
  // skull front (-z), chest emblem, sky-blue cape with emblem on the back.
  _mememanLook(models) {
    for (const n of ['cap', 'capBrim', 'capPatch', 'hood', 'eye_l', 'eye_r', 'nose']) {
      const o = models.joint(this.root, n);
      if (o) o.visible = false;
    }
    const tex = new THREE.TextureLoader().load('assets/coin.png?v=4');
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const face = new THREE.Mesh(
      new THREE.CircleGeometry(0.152, 32),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
    face.position.set(0, 0.135, -0.156);
    face.rotation.y = Math.PI;
    face.scale.set(1, 1.12, 1);
    this.j.head.add(face);
    const badge = new THREE.Mesh(
      new THREE.CircleGeometry(0.085, 24),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
    badge.position.set(0, 0.30, -0.158);
    badge.rotation.y = Math.PI;
    this.j.torso.add(badge);
    // cape: canvas texture, sky gradient + diamond emblem
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const g = cv.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#7fd4ff'); grad.addColorStop(1, '#1b6fd1');
    g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#eaf7ff'; g.lineWidth = 10;
    g.beginPath(); g.moveTo(128, 52); g.lineTo(196, 116); g.lineTo(128, 196); g.lineTo(60, 116); g.closePath(); g.stroke();
    g.fillStyle = '#39e75f';
    g.beginPath(); g.ellipse(128, 102, 34, 16, 0, 0, 7); g.fill();
    g.beginPath(); g.ellipse(128, 140, 34, 16, 0, 0, 7); g.fill();
    const capeTex = new THREE.CanvasTexture(cv);
    capeTex.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.PlaneGeometry(0.54, 0.88, 8, 10);
    this.cape = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({
      map: capeTex, side: THREE.DoubleSide }));
    this.cape.position.set(0, 0.06, 0.19);
    this.cape.rotation.x = 0.16;
    this.cape.castShadow = true;
    this._capeBase = geo.attributes.position.array.slice();
    this.j.torso.add(this.cape);
  }

  _animateCape(t, speed) {
    if (!this.cape) return;
    const pos = this.cape.geometry.attributes.position;
    const base = this._capeBase;
    const amp = 0.02 + Math.min(0.05, speed * 0.002);
    for (let i = 0; i < pos.count; i++) {
      const x = base[i * 3], y = base[i * 3 + 1];
      const hang = 0.44 - y; // 0 at shoulders, ~0.88 at hem
      pos.array[i * 3 + 2] = Math.sin(t * 9 - hang * 7 + x * 3) * amp * hang
        + hang * hang * 0.35; // billow backwards (+z)
    }
    pos.needsUpdate = true;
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
    this.laneFromX = 0;
    this.laneT = 1; // 0..1 progress of 0.12s lane tween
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

  moveLeft() { if (this.lane > 0) { this.lane--; this.laneFromX = this.x; this.laneT = 0; } }
  moveRight() { if (this.lane < 2) { this.lane++; this.laneFromX = this.x; this.laneT = 0; } }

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
      // lateral: fast smooth 0.12s ease-out tween (v7 feel), no sway
      const tx = CFG.laneX[this.lane];
      if (this.laneT < 1) {
        this.laneT = Math.min(1, this.laneT + dt / 0.12);
        const e = 1 - Math.pow(1 - this.laneT, 3);
        this.x = this.laneFromX + (tx - this.laneFromX) * e;
      } else this.x = tx;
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
      this.runPhase += dt * (5.0 + speed * 0.5); // stride synced to speed
      const s = Math.sin(this.runPhase);
      const c = Math.cos(this.runPhase);
      P.legL = s * 0.95;
      P.legR = -s * 0.95;
      P.armL = -s * 0.85;
      P.armR = s * 0.85;
      P.armLz = 0.12;
      P.armRz = -0.12;
      P.torso = 0.08; // upright facing forward, no sway
      P.torsoY = 0.80 + Math.abs(c) * 0.05 - (this.landT > 0 ? 0.09 : 0);
      P.head = -0.1;
    } else if (this.rolling) {
      // quick tuck, no spin (v7)
      P.torso = 0.95;
      P.legL = 1.15;
      P.legR = 0.95;
      P.armL = 0.9;
      P.armR = 0.9;
      P.head = 0.35;
      P.torsoY = 0.58;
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
      // airborne: pose follows parabola (rise tuck -> apex -> fall)
      const vyN = Math.max(-1, Math.min(1, this.vy / CFG.jumpVel));
      P.legL = -0.35 - vyN * 0.35;
      P.legR = 0.45 - vyN * 0.2;
      P.armL = -0.9 + vyN * 0.4;
      P.armR = -0.9 + vyN * 0.4;
      P.torso = 0.12 - vyN * 0.06;
      P.torsoY = 0.80;
    }

    const blend = 1 - Math.exp(-dt * (this.rolling ? 40 : 22));
    const damp = (obj, prop, target) => { obj[prop] += (target - obj[prop]) * blend; };
    damp(j.legL.rotation,'x',P.legL); damp(j.legR.rotation,'x',P.legR);
    damp(j.armL.rotation,'x',P.armL); damp(j.armR.rotation,'x',P.armR);
    damp(j.armL.rotation,'z',P.armLz); damp(j.armR.rotation,'z',P.armRz);
    damp(j.torso.rotation,'x',P.torso); damp(j.torso.position,'y',P.torsoY);
    damp(j.head.rotation,'x',P.head);

    // tiny lean only during lane change (max ~0.08 rad), quickly settles upright
    const tx = CFG.laneX[this.lane];
    const leanTarget = Math.max(-0.08, Math.min(0.08, (tx - this.x) * 0.06));
    this.lean += (leanTarget - this.lean) * (1 - Math.exp(-dt * 18));
    this.root.rotation.z = -this.lean;
    this.root.rotation.y = 0; // always facing forward, no left-right sway

    this._animateCape(t, speed);
    this.root.position.x = this.x;
    this.root.position.y = this.y;
  }
}