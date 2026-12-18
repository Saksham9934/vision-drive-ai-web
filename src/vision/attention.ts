// Driver attention: head pose + gaze, blink tolerant, 2 s trigger, quick clear (port of AttentionMonitor).
import type { FaceInfo } from './types.ts';

export class AttentionMonitor {
  triggerS: number;
  yawLim: number;
  pitchLim: number;
  gazeLim: number;
  closedLim: number;
  lostGrace: number;
  awayT = 0;
  clearT = 0;
  closedT = 0;
  lostT = 0;
  warning = false;
  status = 'NO FACE';

  constructor(triggerS = 2, yawLim = 28, pitchLim = 24, gazeLim = 0.2, closedLim = 1.2, lostGrace = 0.4) {
    this.triggerS = triggerS;
    this.yawLim = yawLim;
    this.pitchLim = pitchLim;
    this.gazeLim = gazeLim;
    this.closedLim = closedLim;
    this.lostGrace = lostGrace;
  }

  reset(): void {
    this.awayT = this.clearT = this.closedT = this.lostT = 0;
    this.warning = false;
    this.status = 'NO FACE';
  }

  update(face: FaceInfo | null, dt: number, yaw0 = 0, pitch0 = 0, gaze0 = 0.5): boolean {
    let away: boolean;
    if (!face || !face.present) {
      this.lostT += dt;
      away = this.lostT > this.lostGrace;
      if (away) this.status = 'FACE LOST';
    } else {
      this.lostT = 0;
      const dy = Math.abs(face.yaw - yaw0);
      const dp = Math.abs(face.pitch - pitch0);
      const headAway = dy > this.yawLim || dp > this.pitchLim;
      this.closedT = face.blink ? this.closedT + dt : 0;
      const closedLong = this.closedT > this.closedLim;
      const gazeAway = !face.blink && Math.abs(face.gazeX - gaze0) > this.gazeLim;
      away = headAway || closedLong || gazeAway;
      this.status = closedLong ? 'EYES CLOSED' : headAway ? 'HEAD TURNED' : gazeAway ? 'LOOKING ASIDE' : face.blink ? 'BLINK' : 'ON ROAD';
    }
    if (away) {
      this.awayT += dt;
      this.clearT = 0;
    } else {
      this.clearT += dt;
      if (this.clearT > 0.15) this.awayT = 0;
    }
    this.warning = this.awayT >= this.triggerS;
    return this.warning;
  }
}
