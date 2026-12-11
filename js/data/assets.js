// 美术资源映射：Muv-Luv 同人素材（版权归 âge / 版权方所有，仅用于非商业同人展示）
// 路径均相对于 index.html。
const P = 'assets/';

export const ART = Object.freeze({
  mecha: Object.freeze({
    'F-4': P + 'sprites/mecha/F-4.png',
    'F-5': P + 'sprites/mecha/F-5.png',
    'F-14': P + 'sprites/mecha/F-14.png',
    'F-15': P + 'sprites/mecha/F-15.png',
    'F-16': P + 'sprites/mecha/F-16.png',
    'F-18': P + 'sprites/mecha/F-18.png',
    'F-22': P + 'sprites/mecha/F-22.png',
    'MiG-21': P + 'sprites/mecha/MIG-21.png',
    'MiG-29': P + 'sprites/mecha/MIG-29.png',
    'Su-27': P + 'sprites/mecha/SU-27.png',
    'Su-47': P + 'sprites/mecha/SU-47.png',
    'Type-77': P + 'sprites/mecha/F-4.png',
    'Type-82': P + 'sprites/mecha/TYPE-82.png',
    'Type-89': P + 'sprites/mecha/F-15.png',
    'Type-94': P + 'sprites/mecha/TYPE-94.png',
    'Type-97': P + 'sprites/mecha/TYPE-97.png',
    'Type-00': P + 'sprites/mecha/TYPE-00.png',
    'Mirage-2000': P + 'sprites/mecha/MIRAGE-2000.png',
    'EF-2000': P + 'sprites/mecha/EF-2000.png',
    'J-8': P + 'sprites/mecha/J-10.png',
    'J-10': P + 'sprites/mecha/J-10.png',
  }),
  beta: Object.freeze({
    'BETA-SOLDIER': P + 'sprites/beta/soldier.png',
    'BETA-TANK': P + 'sprites/beta/tank.png',
    'BETA-DESTROYER': P + 'sprites/beta/destroyer.png',
    'BETA-GRAPPLER': P + 'sprites/beta/grappler.png',
    'BETA-FORTRESS': P + 'sprites/beta/fortress.png',
    'BETA-LASER': P + 'sprites/beta/laser.png',
    'BETA-HEAVY-LASER': P + 'sprites/beta/heavy-laser.png',
    'BETA-BARRIER': P + 'sprites/beta/fortress.png',
    'BETA-CARRIER': P + 'sprites/beta/carrier.png',
  }),
  portraits: Object.freeze({
    F: ['akane', 'chizuru', 'haruko', 'isumi', 'kasumi', 'kei', 'marimo', 'meiya', 'miki', 'mikoto', 'sumika', 'tsukuyomi', 'yuuko', 'cui'],
    M: ['takeru', 'sagiri', 'walken'],
  }),
  scenes: Object.freeze({
    battle1: P + 'scenes/battle_field.jpg',
    battle2: P + 'scenes/battle_field2.jpg',
    hive: P + 'scenes/hive.jpg',
    space: P + 'scenes/space.jpg',
    base: P + 'scenes/base_map.jpg',
    hangar: P + 'scenes/hangar.jpg',
    tactical: P + 'scenes/tactical.jpg',
    warrior: P + 'scenes/warrior.jpg',
  }),
  icons: Object.freeze({
    un: P + 'icons/un.jpg',
    alt4: P + 'icons/alt4.jpg',
    beta: P + 'icons/beta.jpg',
    yokohama: P + 'icons/yokohama.jpg',
  }),
});

const MECHA_FALLBACK = ART.mecha['F-4'];
const BETA_FALLBACK = ART.beta['BETA-SOLDIER'];

function hashStr(s) {
  let h = 2166136261 >>> 0;
  s = String(s || '');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function mechaArt(chassisId) {
  return ART.mecha[chassisId] || MECHA_FALLBACK;
}
export function betaArt(enemyId) {
  return ART.beta[enemyId] || BETA_FALLBACK;
}
export function portraitPath(key) {
  return P + 'portraits/' + key + '.png';
}
export function pickPortrait(gender, seed) {
  const pool = (gender === 'M' ? ART.portraits.M : ART.portraits.F);
  return pool[hashStr(seed) % pool.length];
}
export function pilotPortrait(pilot) {
  if (!pilot) return portraitPath('takeru');
  const key = pilot.portrait || pickPortrait(pilot.gender, pilot.id || pilot.name);
  return portraitPath(key);
}
export function scene(name) {
  return ART.scenes[name] || ART.scenes.battle1;
}
export function icon(name) {
  return ART.icons[name] || ART.icons.un;
}
