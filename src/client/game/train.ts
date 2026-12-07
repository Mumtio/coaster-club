// A three-car train with one expressive rider per car.
import * as THREE from 'three';
import type { Rider } from '../../shared/core/types';
import type { Mood } from './reactions';
import { faceTexture, steelTexture } from './textures';
import type { TrainPath } from './track';
import type { Body } from './physics';

type Car = {
  root: THREE.Group;
  head: THREE.Group;
  face: THREE.Mesh;
  armL: THREE.Group;
  armR: THREE.Group;
  rider: Rider;
  mood: Mood;
  faces: Record<Mood, THREE.Texture>;
};


export const CAR_GAP = 0.78;

export class Train {
  group = new THREE.Group();
  cars: Car[] = [];
  private tmp = { pos: new THREE.Vector3(), tan: new THREE.Vector3(), up: new THREE.Vector3() };

  constructor(riders: Rider[]) {
    const body = new THREE.MeshStandardMaterial({ map: steelTexture('#b2402c'), color: 0xffffff, metalness: 0.45, roughness: 0.45 });
    const trim = new THREE.MeshStandardMaterial({ color: 0xd9c9a8, metalness: 0.75, roughness: 0.3 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x222020, metalness: 0.6, roughness: 0.5 });
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x3a2a22, roughness: 0.8 });
    riders.forEach((rider, i) => {
      const root = new THREE.Group();
      const shell = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.62), body);
      shell.position.y = 0.16;
      shell.castShadow = true;
      root.add(shell);
      const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.5, 12, 1, false, 0, Math.PI), body);
      nose.rotation.z = Math.PI / 2;
      nose.rotation.y = Math.PI / 2;
      nose.scale.set(1, 1, 0.5);
      nose.position.set(0, 0.16, -0.31);
      if (i === 0) root.add(nose);
      const rail = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.018, 6, 16, Math.PI), trim);
      rail.position.set(0, 0.36, -0.08);
      root.add(rail);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.22, 0.08), seatMat);
      seat.position.set(0, 0.34, 0.22);
      root.add(seat);
      for (const sx of [-0.27, 0.27])
        for (const sz of [-0.2, 0.2]) {
          const w = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 10), wheelMat);
          w.rotation.z = Math.PI / 2;
          w.position.set(sx, 0.05, sz);
          root.add(w);
        }
      if (i === 0) {
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshStandardMaterial({ color: 0xffe2a0, emissive: 0xffc060, emissiveIntensity: 1.4 }));
        lamp.position.set(0, 0.2, -0.47);
        root.add(lamp);
      }

      // Rider
      const look = rider.look;
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.26, 10), new THREE.MeshStandardMaterial({ color: look.shirt, roughness: 0.8 }));
      torso.position.set(0, 0.4, 0.08);
      torso.castShadow = true;
      root.add(torso);
      const head = new THREE.Group();
      head.position.set(0, 0.62, 0.06);
      const skinMat = new THREE.MeshStandardMaterial({ color: look.skin, roughness: 0.7 });
      const skull = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), skinMat);
      skull.castShadow = true;
      head.add(skull);
      const faces: Record<Mood, THREE.Texture> = {
        happy: faceTexture(look, 'happy'),
        neutral: faceTexture(look, 'neutral'),
        nervous: faceTexture(look, 'nervous'),
      };
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.1, 20), new THREE.MeshBasicMaterial({ map: faces.neutral, transparent: false }));
      face.position.set(0, -0.005, -0.112);
      face.rotation.y = Math.PI;
      head.add(face);
      const hairMat = new THREE.MeshStandardMaterial({ color: look.hair, roughness: 0.9 });
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.128, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
      cap.position.y = 0.01;
      cap.rotation.x = 0.35;
      head.add(cap);
      if (look.hairStyle === 'bun') {
        const bun = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), hairMat);
        bun.position.set(0, 0.11, 0.07);
        head.add(bun);
      } else if (look.hairStyle === 'curly') {
        for (let k = 0; k < 7; k++) {
          const c = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), hairMat);
          const a = (k / 7) * Math.PI * 2;
          c.position.set(Math.cos(a) * 0.1, 0.08 + Math.sin(k) * 0.02, Math.sin(a) * 0.1 + 0.02);
          head.add(c);
        }
      } else if (look.hairStyle === 'long' || look.hairStyle === 'bob') {
        const back = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.13, look.hairStyle === 'long' ? 0.24 : 0.14, 12, 1, true, -Math.PI / 2, Math.PI), hairMat);
        back.position.set(0, look.hairStyle === 'long' ? -0.07 : -0.02, 0.01);
        back.rotation.y = Math.PI;
        head.add(back);
      } else if (look.hairStyle === 'cap') {
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.015, 12, 1, false, 0, Math.PI), new THREE.MeshStandardMaterial({ color: look.shirt }));
        brim.position.set(0, 0.06, -0.1);
        brim.rotation.y = Math.PI / 2;
        head.add(brim);
        (cap.material as THREE.MeshStandardMaterial).color.set(look.shirt);
      }
      if (look.glasses) {
        const gl = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.007, 4, 12), new THREE.MeshStandardMaterial({ color: 0x1a1a1a }));
        for (const sx of [-0.045, 0.045]) {
          const g2 = gl.clone();
          g2.position.set(sx, 0.015, -0.118);
          head.add(g2);
        }
      }
      root.add(head);
      const armMat = new THREE.MeshStandardMaterial({ color: look.shirt, roughness: 0.8 });
      const handMat = skinMat;
      const mkArm = (sx: number) => {
        const pivot = new THREE.Group();
        pivot.position.set(sx * 0.13, 0.5, 0.06);
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.24, 6), armMat);
        arm.position.y = 0.12;
        pivot.add(arm);
        const hand = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), handMat);
        hand.position.y = 0.25;
        pivot.add(hand);
        pivot.rotation.x = 1.9; // resting forward on the lap bar
        root.add(pivot);
        return pivot;
      };
      const armL = mkArm(-1);
      const armR = mkArm(1);
      this.group.add(root);
      this.cars.push({ root, head, face, armL, armR, rider, mood: 'neutral', faces });
    });
  }

  setMood(i: number, mood: Mood) {
    const car = this.cars[i];
    if (!car || car.mood === mood) return;
    car.mood = mood;
    (car.face.material as THREE.MeshBasicMaterial).map = car.faces[mood];
    (car.face.material as THREE.MeshBasicMaterial).needsUpdate = true;
  }

  headWorld(i: number, out: THREE.Vector3) {
    const car = this.cars[i];
    if (!car) return out.set(0, 0, 0);
    return car.head.getWorldPosition(out);
  }

  /** Place cars along the path; s is the lead car's arc length. */
  place(path: TrainPath, s: number, t: number, speed: number) {
    this.cars.forEach((car, i) => {
      const si = s - i * CAR_GAP;
      path.sample(si, this.tmp);
      const { pos, tan, up } = this.tmp;
      const side = new THREE.Vector3().crossVectors(tan, up).normalize();
      const upO = new THREE.Vector3().crossVectors(side, tan).normalize();
      const m = new THREE.Matrix4().makeBasis(side, upO, tan.clone().negate());
      car.root.quaternion.setFromRotationMatrix(m);
      car.root.position.copy(pos).addScaledVector(upO, 0.06);
      // Tiny life: head bob and arms.
      const bob = Math.sin(t * 9 + i) * 0.01 * Math.min(speed, 4);
      car.head.position.y = 0.62 + bob;
      car.head.rotation.z = Math.sin(t * 2.3 + i * 2) * 0.08;
      const target = car.mood === 'happy' ? 0.15 + Math.sin(t * 7 + i) * 0.12 : car.mood === 'nervous' ? 1.65 : 1.9;
      car.armL.rotation.x += (target - car.armL.rotation.x) * 0.15;
      car.armR.rotation.x += (target + (car.mood === 'happy' ? 0.1 : 0) - car.armR.rotation.x) * 0.15;
    });
  }

  /** Place cars from free-flight bodies after a derailment. */
  placeBodies(bodies: Body[]) {
    this.cars.forEach((car, i) => {
      const b = bodies[i];
      if (!b) return;
      car.root.position.set(b.pos.x, b.pos.y, b.pos.z);
      car.root.quaternion.set(b.q.x, b.q.y, b.q.z, b.q.w);
      // Arms up in a crash.
      car.armL.rotation.x += (0.1 - car.armL.rotation.x) * 0.2;
      car.armR.rotation.x += (0.2 - car.armR.rotation.x) * 0.2;
    });
  }
}
