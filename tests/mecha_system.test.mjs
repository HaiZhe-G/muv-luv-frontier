// js 机体/装备系统测试（node:test，纯逻辑 + 数据契约）
// 覆盖：槽位差异 / 武器兼容 / weaponStats / weaponCards / 变体解锁与折叠 / 科技树数据 / 旧 mecha API 回归
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DATA } from '../js/data/index.js';
import { mecha, mechaBase, mechaVariants, chassisById, variantsOf as dataVariantsOf } from '../js/data/mecha.js';
import { weapons, WEAPON_CLASSES } from '../js/data/weapons.js';
import { newGame, unitStats, getUnit } from '../js/core/state.js';
import { SEATS, N_MAX } from '../js/core/util.js';
import * as Mecha from '../js/sim/mecha.js';
import * as Loadout from '../js/sim/loadout.js';
import * as TechTree from '../js/ui/tech_tree.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STAT5 = ['ACC', 'PWR', 'MOB', 'RNG', 'SNS'];
const SIZES = ['S', 'M', 'L', 'XL'];
const TYPES = ['BALLISTIC', 'ENERGY', 'MISSILE', 'MELEE', 'UTILITY', 'ARMOR', 'SPECIAL', 'ANY'];
const FAMILIES = ['ASSAULT', 'FIRE', 'SNIPE', 'GUARD', 'RECON', 'C2', 'MOB', 'SPC'];
const SPECIAL_KEYS = ['CROSSFIRE', 'JAM', 'SMOKE', 'AMBUSH', 'DECAP', 'PINCER', 'BARRAGE', 'AP',
  'DRONE', 'DATALINK', 'OVERLOAD', 'DECOY', 'SNIPEX', 'FEIGN', 'EMP', 'TERRAIN'];
const VARIANT_TAGS = ['标准', '特化', '改装'];

function hpBandOk(gen, hp) {
  const g = Number(gen) || 1;
  if (g >= 3) return hp >= 266 && hp <= 365;
  if (g >= 2) return hp >= 191 && hp <= 265;
  return hp >= 150 && hp <= 190;
}
function sig(m) { return (m.slots || []).map(s => s.size + ':' + s.type).join('|'); }
function makeUnitFromChassis(chassis) {
  const slots = chassis.slots.map(s => ({ id: s.id, size: s.size, type: s.type, weaponId: null }));
  const unit = { id: 'u-test', chassisId: chassis.id, name: chassis.name, stats: { ...chassis.stats }, slots };
  for (const row of Loadout.defaultLoadout(chassis)) {
    const slot = slots.find(s => s.id === row.slotId);
    if (slot && row.weaponId) slot.weaponId = row.weaponId;
  }
  return unit;
}

/* ============================================================
 * 1. 槽位差异（远行星号式）
 * ========================================================== */
test('槽位：21 台基础机全部重排，数量/大小/类型差异明显', () => {
  assert.equal(mechaBase.length, 21, '基础机体 21 台');
  assert.ok(mecha.length >= 21 + 42, '基础机 + 变体 >= 63');
  for (const m of mechaBase) {
    assert.ok(Array.isArray(m.slots) && m.slots.length >= 4 && m.slots.length <= 8, `${m.id} 槽位 4—8（实 ${m.slots.length}）`);
    for (const s of m.slots) {
      assert.ok(SIZES.includes(s.size), `${m.id} 槽位大小合法：${s.size}`);
      assert.ok(TYPES.includes(s.type), `${m.id} 槽位类型合法：${s.type}`);
      assert.ok(s.id, `${m.id} 槽位有 id`);
    }
  }
  // F-4 4—5 槽；重装/后期 6—8 槽
  const f4 = chassisById('F-4');
  assert.ok(f4.slots.length >= 4 && f4.slots.length <= 5, 'F-4 4—5 槽');
  const heavy = mechaBase.filter(m => m.slots.length >= 6);
  assert.ok(heavy.length >= 8, `至少 8 台 6—8 槽机（实 ${heavy.length}）`);
  const counts = new Set(mechaBase.map(m => m.slots.length));
  assert.ok(counts.size >= 5, `槽位数量档位 ≥5 种（${[...counts].join(',')}）`);
  // 槽位组合签名唯一性（差异明显）
  const sigs = new Set(mechaBase.map(sig));
  assert.ok(sigs.size >= 15, `基础机槽位组合 ≥15 种（实 ${sigs.size}）`);
  // 四档大小 / 八类类型都必须出现
  const usedSizes = new Set(mechaBase.flatMap(m => m.slots.map(s => s.size)));
  for (const s of SIZES) assert.ok(usedSizes.has(s), `槽位大小 ${s} 被使用`);
  const usedTypes = new Set(mechaBase.flatMap(m => m.slots.map(s => s.type)));
  for (const t of TYPES) assert.ok(usedTypes.has(t), `槽位类型 ${t} 被使用`);
});

test('槽位：每台机的每个槽位都有兼容武装（无死槽）', () => {
  for (const m of mecha) {
    for (const s of m.slots) {
      const fits = Loadout.compatibleWeapons(s);
      assert.ok(fits.length > 0, `${m.id} 槽位 ${s.id}（${s.size}/${s.type}）无兼容武装`);
    }
  }
});

/* ============================================================
 * 2. 武器系统
 * ========================================================== */
test('武器：8 大类各 5—10 件，字段完整、size/type 合法', () => {
  assert.ok(weapons.length >= 60, `武器总数 >= 60（实 ${weapons.length}）`);
  assert.equal(WEAPON_CLASSES.length, 8, '8 类武器');
  const byClass = new Map();
  const ids = new Set();
  for (const w of weapons) {
    assert.ok(w.id && !ids.has(w.id), `武器 ID 唯一：${w.id}`);
    ids.add(w.id);
    assert.ok(w.name && w.desc, `${w.id} 有名称/描述`);
    assert.ok(w.size && SIZES.includes(w.size), `${w.id} size 合法`);
    assert.ok(w.type && TYPES.includes(w.type), `${w.id} type 合法`);
    assert.ok(w.stats && typeof w.stats === 'object', `${w.id} 有 stats`);
    for (const [k, v] of Object.entries(w.stats)) {
      assert.ok(['ACC', 'PWR', 'MOB', 'RNG', 'SNS', 'ANT'].includes(k), `${w.id} stats 键合法：${k}`);
      assert.ok(Number.isFinite(Number(v)), `${w.id} stats.${k} 是数字`);
    }
    assert.ok(Array.isArray(w.effects), `${w.id} effects 是数组`);
    assert.ok(Array.isArray(w.cardFamilies) && w.cardFamilies.length >= 1, `${w.id} 有 cardFamilies`);
    for (const f of w.cardFamilies) assert.ok(FAMILIES.includes(f), `${w.id} 卡族合法：${f}`);
    assert.ok(w.special === null || SPECIAL_KEYS.includes(w.special), `${w.id} special 属于 battle.SPECIAL_META：${w.special}`);
    assert.ok(w.class && WEAPON_CLASSES.some(c => c.id === w.class), `${w.id} 武器大类合法：${w.class}`);
    if (!byClass.has(w.class)) byClass.set(w.class, []);
    byClass.get(w.class).push(w.id);
  }
  for (const c of WEAPON_CLASSES) {
    const list = byClass.get(c.id) || [];
    assert.ok(list.length >= 5 && list.length <= 10, `${c.label} 每类 5—10 件（实 ${list.length}）`);
  }
  // 属性加值必须能用（至少一批武器有 ACC/PWR，且有负值配重件）
  assert.ok(weapons.some(w => (w.stats.ACC || 0) > 0 || (w.stats.PWR || 0) > 0), '有正面属性武器');
  assert.ok(weapons.some(w => STAT5.some(k => (w.stats[k] || 0) < 0)), '有负属性（配重/负重）武器');
  assert.ok(weapons.some(w => w.special), '有特殊机制武器');
});

test('武器：槽位兼容 = 大小相等 + 类型匹配（ANY 双向放行）', () => {
  const ballisticM = weapons.find(w => w.size === 'M' && w.type === 'BALLISTIC');
  const energyM = weapons.find(w => w.size === 'M' && w.type === 'ENERGY');
  assert.ok(ballisticM && energyM);
  const bSlot = { id: 's', size: 'M', type: 'BALLISTIC' };
  const anySlot = { id: 's', size: 'M', type: 'ANY' };
  const lSlot = { id: 's', size: 'L', type: 'BALLISTIC' };
  assert.equal(Loadout.canEquip(bSlot, ballisticM).ok, true, '同大小/类型可装');
  assert.equal(Loadout.canEquip(bSlot, energyM).ok, false, '类型不符拒绝');
  assert.equal(Loadout.canEquip(lSlot, ballisticM).ok, false, '大小不符拒绝（S/M/L/XL 相等制）');
  assert.equal(Loadout.canEquip(anySlot, energyM).ok, true, 'ANY 槽接受任意类型');
  assert.ok(Loadout.canEquip(anySlot, ballisticM).reason === undefined, 'ANY 槽无失败原因');
  assert.deepEqual(Loadout.compatibleWeapons(lSlot).every(w => w.size === 'L'), true, 'L 槽只列 L 武器');
});

test('武器：默认标配填满绝大多数槽位，且不会自动装自毁/战役层危险件', () => {
  let total = 0, filled = 0;
  const dangerous = new Set(['自毁装置', '战役层']);
  for (const m of mecha) {
    const rows = Loadout.defaultLoadout(m);
    assert.equal(rows.length, m.slots.length, `${m.id} 标配覆盖全部槽位`);
    for (const row of rows) {
      total++;
      if (!row.weaponId) continue;
      filled++;
      const w = Loadout.weaponById(row.weaponId);
      assert.ok(w, `${m.id} 标配武器存在`);
      assert.ok(!(w.tags || []).some(t => dangerous.has(t)), `${m.id} 未默认装危险件：${w.id}`);
      assert.ok(Loadout.canEquip(m.slots.find(s => s.id === row.slotId), w).ok, `${m.id} 标配与槽位兼容`);
    }
  }
  assert.ok(filled / total >= 0.8, `标配填充率 ≥80%（${filled}/${total}）`);
});

/* ============================================================
 * 3. weaponStats（进入最终属性）
 * ========================================================== */
test('weaponStats：已挂武器加值求和并 clamp[-2,4]，空机为 0', () => {
  const empty = { id: 'u1', slots: [{ id: 's1', size: 'M', type: 'BALLISTIC', weaponId: null }] };
  assert.deepEqual(Loadout.weaponStats(empty), { ACC: 0, PWR: 0, MOB: 0, RNG: 0, SNS: 0, ANT: 0, CMD: 0, EXE: 0 });
  assert.equal(Loadout.weaponStats(null).ACC, 0);

  const f4 = chassisById('F-4');
  const unit = makeUnitFromChassis(f4);
  const st = Loadout.weaponStats(unit);
  // 手工求和 + clamp
  const raw = { ACC: 0, PWR: 0, MOB: 0, RNG: 0, SNS: 0, ANT: 0 };
  for (const s of unit.slots) {
    const w = Loadout.weaponById(s.weaponId);
    if (!w) continue;
    for (const k of [...STAT5, 'ANT']) raw[k] += Number(w.stats[k]) || 0;
  }
  for (const k of STAT5) {
    const clamp = Math.max(-2, Math.min(4, raw[k]));
    assert.equal(st[k], clamp, `${k} = clamp(${raw[k]}, -2, 4)`);
  }
  assert.ok(STAT5.some(k => st[k] !== 0), 'F-4 标配产生非零装备加值');

  // 换装会改变装备加值
  const others = Loadout.compatibleWeapons(unit.slots[0]);
  const diff = others.find(w => (w.stats.ACC || 0) !== (Loadout.weaponById(unit.slots[0].weaponId).stats.ACC || 0));
  assert.ok(diff, '存在可换的同类武器');
  const before = Loadout.weaponStats(unit).ACC;
  unit.slots[0].weaponId = diff.id;
  assert.notEqual(Loadout.weaponStats(unit).ACC, before, '换装后 ACC 加值变化');

  // 叠加超过 4 时被钳制
  const stack = {
    id: 'u2',
    slots: [
      { id: 's1', size: 'M', type: 'BALLISTIC', weaponId: 'WS-16C' },
      { id: 's2', size: 'L', type: 'BALLISTIC', weaponId: 'WS-16C-L' },
      { id: 's3', size: 'M', type: 'MISSILE', weaponId: 'ATACMS' },
      { id: 's4', size: 'L', type: 'MELEE', weaponId: 'BWS-3' },
      { id: 's5', size: 'L', type: 'ENERGY', weaponId: 'EML-99X2' }
    ]
  };
  const big = Loadout.weaponStats(stack);
  for (const k of STAT5) assert.ok(big[k] >= -2 && big[k] <= 4, `${k} 钳制在 -2—4（实 ${big[k]}）`);
});

test('weaponStats 进入 unitStats（机师 + 机体×2 + 装备，钳 0—20）', () => {
  const s = newGame(20250101);
  const chassis = chassisById('F-14');
  const unit = Mecha.createUnit(s, 'F-14', 'US');
  assert.ok(unit, '创建 F-14');
  const pilot = s.pilots[0];
  for (const p of s.pilots) {
    if (p.mechId) {
      const u = getUnit(s, p.mechId);
      if (u && u.id !== unit.id) { u.pilotId = null; p.mechId = null; }
    }
  }
  unit.pilotId = pilot.id;
  pilot.mechId = unit.id;
  const gear = Loadout.weaponStats(unit);
  const final = unitStats(s, unit);
  for (const k of STAT5) {
    const expected = Math.max(0, Math.min(N_MAX,
      (Number(pilot.stats[k]) || 0) + 2 * (Number(chassis.stats[k]) || 0) + (Number(gear[k]) || 0)));
    assert.equal(final[k], expected, `${k} = 机师 + 机体×2 + 装备`);
  }
  // CMD/EXE：机体 ANT×2 + 装备 ANT
  assert.equal(final.CMD, Math.max(0, Math.min(N_MAX,
    (Number(pilot.stats.CMD) || 0) + 2 * (Number(chassis.stats.ANT) || 0) + (Number(gear.ANT) || 0))), 'CMD 含 ANT');
});

test('loadout.js 不 import state/mecha/battle（无循环依赖）', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/sim/loadout.js'), 'utf8');
  assert.ok(!/from\s+['"][^'"]*core\/state\.js['"]/.test(src), '不 import core/state.js');
  assert.ok(!/from\s+['"][^'"]*sim\/mecha\.js['"]/.test(src), '不 import sim/mecha.js');
  assert.ok(!/from\s+['"][^'"]*sim\/battle\.js['"]/.test(src), '不 import sim/battle.js');
  assert.ok(/from\s+['"][^'"]*data\/weapons\.js['"]/.test(src), '只 import data/weapons.js');
});

/* ============================================================
 * 4. weaponCards
 * ========================================================== */
test('weaponCards：source=装备、主武器 1—2 张/件、字段与 battle 卡同构', () => {
  for (const m of ['F-4', 'F-14', 'F-22', 'Type-00', 'EF-2000']) {
    const chassis = chassisById(m);
    const unit = makeUnitFromChassis(chassis);
    const cards = Loadout.weaponCards(unit);
    assert.ok(cards.length > 0, `${m} 生成装备卡`);
    const ids = new Set();
    for (const c of cards) {
      assert.ok(c.id && !ids.has(c.id), `${m} 卡 id 唯一：${c.id}`);
      ids.add(c.id);
      assert.equal(c.source, '装备', `${m} source=装备`);
      assert.ok(c.sourceDetail, `${m} sourceDetail=武器名`);
      assert.ok(FAMILIES.includes(c.family), `${m} family 合法：${c.family}`);
      assert.ok(Array.isArray(c.tl) && c.tl.length === 2, `${m} tl 是 [lo,hi]`);
      assert.ok(Number.isInteger(c.tl[0]) && c.tl[0] >= 1 && c.tl[0] <= 10, `${m} tl.lo 合法`);
      assert.ok(c.tl[1] >= c.tl[0] && c.tl[1] <= 10, `${m} tl.hi 合法`);
      assert.ok(['ACC', 'PWR', 'MOB', 'RNG', 'SNS', 'CMD', 'EXE', 'TL'].includes(c.primary), `${m} primary 合法`);
      assert.ok(c.boost && typeof c.boost.stat === 'string' && Number.isFinite(Number(c.boost.val)), `${m} boost 合法`);
      assert.ok(c.special === null || SPECIAL_KEYS.includes(c.special), `${m} special 合法`);
      assert.ok(typeof c.desc === 'string' && c.desc.length > 0, `${m} 有 desc`);
      assert.ok(['ATK', 'DEF', 'GEN'].includes(c.side), `${m} side 合法`);
    }
    // 每件主武器 1—2 张
    const mainWeapons = unit.slots.filter(s => s.weaponId)
      .map(s => Loadout.weaponById(s.weaponId))
      .filter(w => ['BALLISTIC', 'ENERGY', 'MISSILE', 'MELEE', 'SPECIAL'].includes(w.type));
    for (const w of mainWeapons) {
      const n = cards.filter(c => c.id.startsWith(`EQ-${w.id}-`)).length;
      assert.ok(n >= 1 && n <= 2, `${m} / ${w.id} 主武器 ${n} 张（应为 1—2）`);
    }
  }
  // 只返回已挂载武器：空机无卡
  assert.deepEqual(Loadout.weaponCards({ id: 'u', slots: [{ id: 's1', size: 'M', type: 'BALLISTIC', weaponId: null }] }), []);
  // 确定性：两次调用内容一致
  const u = makeUnitFromChassis(chassisById('F-15'));
  assert.deepEqual(Loadout.weaponCards(u), Loadout.weaponCards(u), '确定性生成');
});

/* ============================================================
 * 5. 变体 / 解锁 / 折叠数据
 * ========================================================== */
test('变体：每台基础机 2—4 个，字段完整、血缘正确、HP 在代际带内', () => {
  assert.ok(mechaVariants.length >= 42 && mechaVariants.length <= 84, '变体规模合理');
  const allIds = new Set(mecha.map(m => m.id));
  assert.equal(allIds.size, mecha.length, '机体 ID 全局唯一');
  for (const b of mechaBase) {
    const vs = dataVariantsOf(b.id);
    assert.ok(vs.length >= 2 && vs.length <= 4, `${b.id} 变体 2—4 个（实 ${vs.length}）`);
    assert.equal(b.variants.length, vs.length, `${b.id} variants 字段与数据一致`);
    for (const v of vs) {
      assert.equal(v.baseId, b.id, `${v.id} baseId`);
      assert.equal(v.variantOf, b.id, `${v.id} variantOf`);
      assert.ok(VARIANT_TAGS.includes(v.variantTag), `${v.id} variantTag 合法：${v.variantTag}`);
      assert.ok(Array.isArray(v.slots) && v.slots.length >= 4, `${v.id} 有槽位`);
      assert.ok(v.stats && typeof v.stats === 'object', `${v.id} 有 stats`);
      assert.ok(Number(v.year) >= 1974 && Number(v.year) <= 2001, `${v.id} 年份在战役内`);
      assert.ok(v.techNode, `${v.id} 有 techNode`);
      assert.ok(hpBandOk(v.gen, v.hp), `${v.id} HP ${v.hp} 在 ${v.gen} 代带内`);
      for (const s of v.slots) {
        assert.ok(SIZES.includes(s.size) && TYPES.includes(s.type), `${v.id} 槽位合法`);
      }
    }
  }
  for (const b of mechaBase) {
    assert.equal(b.baseId, null, `${b.id} 基础机 baseId=null`);
    assert.equal(b.variantOf, null, `${b.id} 基础机 variantOf=null`);
    assert.equal(b.variantTag, '标准', `${b.id} 基础机 variantTag=标准`);
  }
});

test('变体：解锁按科技节点/年份，基础卡折叠展示（模型里不重复出现）', () => {
  const s = newGame(777);
  s.year = 1974;
  let model = TechTree.techTreeModel(s);
  assert.equal(model.totals.bases, 21);
  assert.equal(model.totals.variants, mechaVariants.length);
  assert.equal(model.totals.unlockedBases, 1, '1974 只有 F-4 解锁');
  assert.equal(model.totals.unlockedVariants, 0, '1974 无变体解锁');
  const f4Node = model.nations[0].rows.flatMap(r => r.nodes).find(n => n.id === 'F-4');
  assert.equal(f4Node.variants.length, 3, 'F-4 基础卡折叠 3 个变体');
  assert.ok(f4Node.variants.every(v => v.baseId === 'F-4'), '变体挂在 F-4 下');

  s.year = 1986;
  model = TechTree.techTreeModel(s);
  assert.ok(model.totals.unlockedBases >= 8, `1986 基础机解锁 ≥8（实 ${model.totals.unlockedBases}）`);
  assert.ok(model.totals.unlockedVariants >= 8, `1986 变体解锁 ≥8（实 ${model.totals.unlockedVariants}）`);

  // 2001 全部解锁
  s.year = 2001;
  s.week = 52;
  for (const m of mecha) s.tech.nodes[m.id] = { ...(s.tech.nodes[m.id] || {}), unlocked: true, progress: 100 };
  model = TechTree.techTreeModel(s);
  assert.equal(model.totals.unlockedBases, 21, '2001 全部基础机解锁');
  assert.equal(model.totals.unlockedVariants, mechaVariants.length, '2001 全部变体解锁');

  // variantUnlocked helper（用独立 state，避免上面的“全解锁”污染）
  const s2 = newGame(778);
  s2.year = 1974;
  assert.equal(Mecha.variantUnlocked(s2, 'F-4E'), false, 'F-4E 1974 未解锁');
  s2.year = 1990;
  assert.equal(Mecha.variantUnlocked(s2, 'F-4E'), true, 'F-4E 1990 已解锁');
  assert.equal(Mecha.variantUnlocked(s2, 'NO-SUCH'), false, '未知变体安全');
});

/* ============================================================
 * 6. 科技树数据/渲染
 * ========================================================== */
test('科技树：国家列 × 世代行模型完整（每台基础机恰好出现一次）', () => {
  const s = newGame(4242);
  s.year = 1995;
  const model = TechTree.techTreeModel(s);
  assert.equal(model.nations.length, 5, '5 个国家列');
  assert.deepEqual(model.nations.map(n => n.nation), ['US', 'SU', 'JP', 'EU', 'CN']);
  assert.ok(model.gens.length >= 4, '至少 4 个世代行');
  const seen = [];
  for (const n of model.nations) {
    for (const row of n.rows) {
      assert.ok(row.label, `${n.nation} ${row.gen} 有世代标签`);
      for (const node of row.nodes) {
        seen.push(node.id);
        assert.equal(node.nation, n.nation, `${node.id} 国家列正确`);
        assert.equal(node.gen, row.gen, `${node.id} 世代行正确`);
        assert.ok(Array.isArray(node.variants), `${node.id} 有折叠变体列表`);
        assert.ok(node.slots.length === chassisById(node.id).slots.length, `${node.id} 槽位数据同步`);
        assert.ok(typeof node.unlocked === 'boolean', `${node.id} 有解锁状态`);
        assert.ok(node.progress >= 0 && node.progress <= 100, `${node.id} 进度 0—100`);
      }
    }
  }
  assert.equal(seen.length, 21, '基础机恰好出现一次');
  assert.equal(new Set(seen).size, 21, '无重复基础机');
});

test('科技树：renderTechTree 输出基础卡/变体折叠/自有类名；可挂 DOM 并派发动作', () => {
  const s = newGame(555);
  s.year = 1995;
  const html = TechTree.renderTechTree(s, {});
  assert.equal(typeof html, 'string');
  assert.ok(html.includes('tt-root') && html.includes('tt-grid'), '含自有类名');
  assert.ok(html.includes('变体'), '基础卡显示变体折叠');
  for (const id of ['F-4', 'F-14', 'Type-00', 'J-10']) {
    assert.ok(html.includes(chassisById(id).name), `含基础机 ${id}`);
  }
  assert.ok(html.includes(chassisById('F-4E').name), '含折叠变体 F-4E');
  assert.ok(html.includes('data-act="buy"') || html.includes('data-act="accel"'), '含采购/加速动作');
  assert.ok(!/undefined|\[object Object\]/.test(html), '无 undefined / [object Object]');
  // 悬浮窗数据 API
  const t = TechTree.chassisTooltipData('F-15E');
  assert.ok(t && t.name === chassisById('F-15E').name);
  assert.ok(t.statLine.length > 0 && t.slots.length >= 4 && t.defaultWeapons.length > 0);
  const wt = TechTree.weaponTooltipData('WS-16A');
  assert.equal(wt.name, 'WS-16A 突击炮');
  assert.ok(wt.statLines.length > 0 && wt.cardCount >= 1 && wt.cards.length >= 1);
  assert.ok(TechTree.weaponTooltipHtml('WS-16A').includes('WS-16A'));

  // 伪 DOM：挂载 + 事件派发
  const handlers = {};
  const fakeRoot = {
    nodeType: 1,
    innerHTML: '',
    dataset: {},
    addEventListener(type, fn) { handlers[type] = fn; },
    contains() { return true }
  };
  TechTree.renderTechTree(fakeRoot, s, {});
  assert.ok(fakeRoot.innerHTML.includes('tt-root'), '写入 root.innerHTML');
  const calls = [];
  const actions = { buyMecha: id => calls.push(['buy', id]), accelerateTech: id => calls.push(['accel', id]) };
  TechTree.bindTechTree(fakeRoot, s, actions);
  assert.equal(typeof handlers.click, 'function', '绑定 click');
  handlers.click({ preventDefault() {}, stopPropagation() {}, target: { closest: () => ({ dataset: { act: 'buy', id: 'F-4' } }) } });
  handlers.click({ preventDefault() {}, stopPropagation() {}, target: { closest: () => ({ dataset: { act: 'accel', id: 'F-22' } }) } });
  assert.deepEqual(calls, [['buy', 'F-4'], ['accel', 'F-22']], '动作派发到 actions');
});

test('科技树：css/tech_tree.css 只含 tt- 自有类名，含 1440/480 断点', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css/tech_tree.css'), 'utf8');
  assert.ok(css.includes('.tt-root') && css.includes('.tt-grid') && css.includes('.tt-base'), '含核心类名');
  assert.ok(css.includes('@media (max-width: 1440px)'), '1440 断点');
  assert.ok(css.includes('@media (max-width: 520px)'), '480 目标断点（520）');
  assert.ok(!/\.ei-[a-z]/.test(css), '不覆盖别人的 ei- 类名');
  assert.ok(!/^\s*(html|body|:root)\s*\{/m.test(css), '不写全局选择器');
});

/* ============================================================
 * 7. 旧 mecha API 回归（createUnit / equipWeapon / assignSeat / autoAssign）
 * ========================================================== */
test('旧 API：createUnit 支持基础机与变体，标配槽位合法', () => {
  const s = newGame(1717);
  const unit = Mecha.createUnit(s, 'F-4', 'US');
  assert.ok(unit, 'F-4 创建成功');
  assert.equal(unit.chassisId, 'F-4');
  assert.equal(unit.slots.length, chassisById('F-4').slots.length);
  assert.ok(unit.slots.some(s2 => s2.weaponId), '有标配武装');
  for (const slot of unit.slots) {
    if (!slot.weaponId) continue;
    const w = Loadout.weaponById(slot.weaponId);
    assert.ok(w && Loadout.canEquip(slot, w).ok, `${unit.chassisId} 默认武装兼容`);
  }
  const variant = Mecha.createUnit(s, 'F-15E', 'US');
  assert.ok(variant, '变体可创建');
  assert.equal(variant.baseId, 'F-15');
  assert.equal(variant.variantTag, '特化');
  assert.ok(Mecha.unitPower(s, unit) > 0);
  assert.ok(Mecha.unitSummary(s, variant).loadout.total > 0);
});

test('旧 API：equipWeapon 兼容校验 / ANY 槽 / resetLoadout；assignSeat / autoAssign 不破坏', () => {
  const s = newGame(1718);
  const unit = Mecha.createUnit(s, 'F-15', 'US');
  const slot0 = unit.slots[0];
  const ballistic = weapons.find(w => w.size === slot0.size && w.type === 'BALLISTIC');
  const wrong = weapons.find(w => w.size === slot0.size && w.type === 'MELEE' && w.id !== slot0.weaponId);
  assert.equal(Mecha.equipWeapon(s, unit.id, slot0.id, ballistic.id).ok, true, '同型换装成功');
  const bad = Mecha.equipWeapon(s, unit.id, slot0.id, 'NOPE');
  assert.equal(bad.ok, false, '未知武器失败');
  const badSlot = Mecha.equipWeapon(s, unit.id, 'no-slot', ballistic.id);
  assert.equal(badSlot.ok, false, '未知槽位失败');
  if (wrong) assert.equal(Mecha.equipWeapon(s, unit.id, slot0.id, wrong.id).ok, false, '类型不符失败');
  assert.equal(Mecha.equipWeapon(s, unit.id, slot0.id, null).ok, true, '卸下武器成功');

  // ANY 槽：Type-00 的最后一个 M ANY 槽能装任意 M 武器
  const t00 = Mecha.createUnit(s, 'Type-00', 'JP');
  const anySlot = t00.slots.find(x => x.type === 'ANY');
  assert.ok(anySlot, 'Type-00 有 ANY 槽');
  const energyM = weapons.find(w => w.size === 'M' && w.type === 'ENERGY');
  assert.equal(Mecha.equipWeapon(s, t00.id, anySlot.id, energyM.id).ok, true, 'ANY 槽接受能量武器');
  assert.equal(Mecha.equipWeapon(s, t00.id, anySlot.id, 'WS-16C').ok, true, 'ANY 槽接受实弹武器');

  // resetLoadout 恢复标配
  const reset = Mecha.resetLoadout(s, unit.id);
  assert.equal(reset.ok, true);

  // 编成：占 P1，原 P1 回预备；autoAssign 9 席满
  const oldP1 = s.seats.P1;
  const as = Mecha.assignSeat(s, unit.id, 'P1');
  assert.equal(as.ok, true);
  assert.equal(s.seats.P1, unit.id);
  assert.ok(s.reserves.includes(oldP1) || oldP1 === unit.id, '原席位单位回预备');
  assert.equal(Mecha.assignSeat(s, unit.id, 'P99').ok, false, '非法席位拒绝');
  const auto = Mecha.autoAssign(s);
  assert.equal(auto.ok, true);
  assert.equal(SEATS.filter(k => s.seats[k]).length, 9, '9 席填满');
  for (const k of SEATS) {
    const u = s.units.find(x => x.id === s.seats[k]);
    assert.ok(u && Mecha.unitPower(s, u) > 0, `${k} 有可用单位`);
  }
});

/* ============================================================
 * 8. 联合校验：全量机体都能创建、都有装备卡
 * ========================================================== */
test('全量 82 台底盘：createUnit 全部成功且 weaponCards 可生成', () => {
  const s = newGame(9090);
  let okCount = 0;
  let cardUnits = 0;
  for (const m of mecha) {
    const u = Mecha.createUnit(s, m.id, m.nation);
    assert.ok(u, `${m.id} 可创建`);
    assert.equal(u.slots.length, m.slots.length, `${m.id} 槽位数量一致`);
    for (const slot of u.slots) {
      if (!slot.weaponId) continue;
      assert.ok(Loadout.canEquip(slot, Loadout.weaponById(slot.weaponId)).ok, `${m.id}/${slot.id} 标配兼容`);
    }
    if (Loadout.weaponCards(u).length > 0) cardUnits++;
    okCount++;
  }
  assert.equal(okCount, mecha.length, '全部底盘可创建');
  assert.equal(cardUnits, mecha.length, '全部底盘至少 1 张装备卡');
  // 不污染原有 12 台：units 数量 = 12 + 82
  assert.equal(s.units.length, 12 + mecha.length, '新机体只追加');
});
