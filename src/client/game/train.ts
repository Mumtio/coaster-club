// A three-car train with one expressive rider per car.
import * as THREE from 'three';
import type { Rider } from '../../shared/core/types';
import type { Mood } from './reactions';
import { faceTexture } from './textures';
import { buildCar } from './carModel';
import type { TrainPath } from './track';
import type { Body } from '../../shared/core/physics';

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
    riders.forEach((rider, i) => {
      const root = buildCar(i, i === 0);

      // Rider
      const look = rider.look;
      // Adult proportions: a seated body about three heads tall, shoulders
      // wider than the hips, a neck, and legs tucked under the dash.
      const shirtMat = new THREE.MeshStandardMaterial({ color: look.shirt, roughness: 0.82 });
      const skinMat = new THREE.MeshStandardMaterial({ color: look.skin, roughness: 0.62 });
      const legMat = new THREE.MeshStandardMaterial({ color: 0x2f3a4a, roughness: 0.85 });
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.13, 6, 14).scale(1.3, 1, 0.78), shirtMat);
      torso.position.set(0, 0.41, 0.1);
      torso.rotation.x = 0.12;
      torso.castShadow = true;
      root.add(torso);
      const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.16, 4, 10).rotateZ(Math.PI / 2), shirtMat);
      shoulders.position.set(0, 0.5, 0.11);
      shoulders.castShadow = true;
      root.add(shoulders);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 0.07, 10), skinMat);
      neck.position.set(0, 0.565, 0.09);
      neck.name = 'neck';
      root.add(neck);
      for (const sx of [-0.055, 0.055]) {
        const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.14, 4, 8).rotateX(Math.PI / 2), legMat);
        thigh.position.set(sx, 0.31, -0.02);
        root.add(thigh);
      }
      const head = new THREE.Group();
      head.position.set(0, 0.635, 0.07);
      head.scale.set(0.74, 0.8, 0.76);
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
      } else if (look.hairStyle === 'afro') {
        const fro = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 2), hairMat);
        fro.position.set(0, 0.06, 0.03);
        fro.scale.set(1, 0.85, 1);
        head.add(fro);
        cap.visible = false;
      } else if (look.hairStyle === 'beanie') {
        const knit = new THREE.MeshStandardMaterial({ color: look.shirt, roughness: 0.95 });
        cap.material = knit;
        cap.scale.set(1.06, 1.1, 1.06);
        const pom = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), new THREE.MeshStandardMaterial({ color: 0xf5efe3, roughness: 1 }));
        pom.position.set(0, 0.14, 0.03);
        head.add(pom);
      } else if (look.hairStyle === 'mohawk') {
        const crest = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.09, 0.2), hairMat);
        crest.position.set(0, 0.13, 0.02);
        head.add(crest);
        cap.visible = false;
      } else if (look.hairStyle === 'braids') {
        for (const sx of [-0.1, 0.1]) {
          const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.18, 4, 8), hairMat);
          b.position.set(sx, -0.12, 0.05);
          head.add(b);
        }
      } else if (look.hairStyle === 'bald') {
        cap.visible = false;
      }
      if (look.beard) {
        const beard = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 8, 0, Math.PI * 2, Math.PI * 0.55, Math.PI * 0.4), hairMat);
        beard.position.set(0, 0.0, -0.015);
        head.add(beard);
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
      const armMat = shirtMat;
      const handMat = skinMat;
      const mkArm = (sx: number) => {
        const pivot = new THREE.Group();
        pivot.position.set(sx * 0.15, 0.5, 0.1);
        const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.2, 4, 8), armMat);
        arm.position.y = 0.12;
        arm.castShadow = true;
        pivot.add(arm);
        const hand = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8).scale(0.9, 1.2, 0.7), handMat);
        hand.position.y = 0.255;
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
      car.head.position.y = 0.635 + bob;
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
