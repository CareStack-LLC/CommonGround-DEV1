/**
 * The six racing drones, built from simple shapes and good materials (no
 * model files to download). Each faces +Z; rotors spin via `spinRotors`.
 */

import * as THREE from 'three';
import type { DroneSpec } from './race-core';

export interface DroneModel {
  group: THREE.Group;
  rotors: THREE.Object3D[];
  glow: THREE.Color;
  dispose: () => void;
}

const std = (color: string, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.25, ...opts });
const glowMat = (color: string) => new THREE.MeshBasicMaterial({ color, toneMapped: false });

export function buildDrone(spec: DroneSpec): DroneModel {
  const g = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D = g) => {
    geos.push(geo);
    if (!mats.includes(mat)) mats.push(mat);
    const m = new THREE.Mesh(geo, mat);
    parent.add(m);
    return m;
  };
  const body = std(spec.body, spec.id === 'comet' ? { roughness: 0.45, metalness: 0.5, flatShading: true } : {});
  const trim = std(spec.trim, { metalness: spec.id === 'sunbird' ? 0.9 : 0.4, roughness: 0.3 });
  const glow = glowMat(spec.glow);
  const dark = std('#1F2328', { roughness: 0.6, metalness: 0.3 });

  // Body
  switch (spec.id) {
    case 'sunbird': {
      const b = add(new THREE.CapsuleGeometry(0.26, 0.7, 6, 14), body);
      b.rotation.x = Math.PI / 2;
      const cell = std('#1B2B5E', { metalness: 0.7, roughness: 0.25, emissive: '#0A1230' });
      for (const s of [-1, 1]) {
        const w = add(new THREE.BoxGeometry(0.9, 0.03, 0.42), cell);
        w.position.set(s * 0.62, 0.12, -0.05);
        w.rotation.z = s * 0.12;
        const edge = add(new THREE.BoxGeometry(0.92, 0.035, 0.04), trim);
        edge.position.set(s * 0.62, 0.13, 0.17);
        edge.rotation.z = s * 0.12;
      }
      break;
    }
    case 'leafwing': {
      const b = add(new THREE.SphereGeometry(0.42, 18, 14), body);
      b.scale.set(1, 0.62, 1.5);
      const leaf = new THREE.Shape();
      leaf.moveTo(0, 0);
      leaf.quadraticCurveTo(0.35, 0.18, 0.7, 0);
      leaf.quadraticCurveTo(0.35, -0.18, 0, 0);
      for (const s of [-1, 1]) {
        const f = add(new THREE.ShapeGeometry(leaf), std(spec.trim, { side: THREE.DoubleSide }));
        f.rotation.x = -Math.PI / 2;
        f.rotation.z = s > 0 ? -0.5 : Math.PI + 0.5;
        f.position.set(s * 0.15, 0.06, -0.4);
      }
      break;
    }
    case 'comet': {
      const b = add(new THREE.OctahedronGeometry(0.5, 0), body);
      b.scale.set(0.95, 0.42, 1.8);
      for (const s of [-1, 1]) {
        const strip = add(new THREE.BoxGeometry(0.04, 0.03, 1.2), glow);
        strip.position.set(s * 0.3, 0.12, 0);
      }
      break;
    }
    case 'coral': {
      add(new THREE.CylinderGeometry(0.5, 0.56, 0.26, 6), body);
      const top = add(new THREE.SphereGeometry(0.32, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), trim);
      top.position.y = 0.12;
      const ring = add(new THREE.TorusGeometry(0.42, 0.03, 6, 30), glow);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -0.15;
      break;
    }
    case 'voltbee': {
      for (let i = 0; i < 5; i += 1) {
        const seg = add(new THREE.CylinderGeometry(0.3 - Math.abs(i - 2) * 0.05, 0.3 - Math.abs(i - 2.5) * 0.05, 0.2, 16), i % 2 ? trim : body);
        seg.rotation.x = Math.PI / 2;
        seg.position.z = (i - 2) * 0.2;
      }
      const wing = new THREE.MeshStandardMaterial({ color: '#E8F4FF', transparent: true, opacity: 0.45, roughness: 0.1, side: THREE.DoubleSide });
      for (const s of [-1, 1]) {
        const w = add(new THREE.CircleGeometry(0.36, 20), wing);
        w.scale.set(1, 0.5, 1);
        w.rotation.set(-Math.PI / 2, 0, s * 0.4);
        w.position.set(s * 0.36, 0.22, 0.05);
      }
      break;
    }
    default: {
      // Prism: a cut-glass body with a glowing core.
      const glass = new THREE.MeshPhysicalMaterial({
        color: spec.body, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.6, iridescence: 1, iridescenceIOR: 1.6, flatShading: true,
      });
      const b = add(new THREE.IcosahedronGeometry(0.46, 0), glass);
      b.scale.set(1, 0.7, 1.5);
      add(new THREE.SphereGeometry(0.16, 12, 10), glow);
    }
  }

  // Arms, motors and rotors
  const rotors: THREE.Object3D[] = [];
  const n = spec.rotors;
  const blurMat = new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide });
  mats.push(blurMat);
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2 + (n === 4 ? Math.PI / 4 : 0);
    const r = n === 6 ? 0.85 : 0.78;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    const arm = add(new THREE.BoxGeometry(0.07, 0.05, r), spec.id === 'voltbee' ? dark : trim);
    arm.position.set(x / 2, 0, z / 2);
    arm.rotation.y = a;
    const motor = add(new THREE.CylinderGeometry(0.07, 0.08, 0.12, 10), dark);
    motor.position.set(x, 0.04, z);
    if (spec.id === 'leafwing') {
      const duct = add(new THREE.TorusGeometry(0.3, 0.035, 6, 24), std(spec.trim));
      duct.rotation.x = Math.PI / 2;
      duct.position.set(x, 0.1, z);
    }
    const rotor = new THREE.Group();
    rotor.position.set(x, 0.12, z);
    g.add(rotor);
    const blade = add(new THREE.BoxGeometry(0.52, 0.012, 0.05), dark, rotor);
    blade.rotation.y = 0.2;
    const disc = add(new THREE.CircleGeometry(0.28, 24), blurMat, rotor);
    disc.rotation.x = -Math.PI / 2;
    rotors.push(rotor);
    const led = add(new THREE.SphereGeometry(0.05, 8, 6), glow);
    led.position.set(x, -0.05, z);
  }
  // Nose and tail lights
  const nose = add(new THREE.SphereGeometry(0.07, 10, 8), glow);
  nose.position.set(0, 0, spec.id === 'comet' ? 0.92 : 0.6);
  const tail = add(new THREE.SphereGeometry(0.05, 8, 6), glowMat('#FF4D5A'));
  tail.position.set(0, 0.02, -0.6);

  return {
    group: g,
    rotors,
    glow: new THREE.Color(spec.glow),
    dispose: () => { geos.forEach((x) => x.dispose()); mats.forEach((m) => m.dispose()); },
  };
}

export function spinRotors(model: DroneModel, dt: number, speed = 1) {
  model.rotors.forEach((r, i) => { r.rotation.y += (i % 2 ? -1 : 1) * dt * 55 * speed; });
}
