// tests/trait_rating.test.mjs —— 特性评分 / 新兵随机特性 / 1—1000 星评级 / 特性 tooltip
// 覆盖 SYSTEMS_V3 §4 验收：score 完整、新兵 0—3 条、约 2% 大奖、评级边界与白板/成型、tooltip 内容。
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  traits, traitById, rollStartingTraits, isStartingJackpot,
  STARTING_TRAIT_CONFIG, TRAIT_SCORE_RANGE, TRAIT_RARITIES, personalTraitPool
} from '../js/data/traits.js';
import {
  pilotRating, unitRating, gradeOfStars, finalStatsForPilot,
  traitScoreOf, RATING_GRADE_BANDS, RATING_WEIGHTS, weaponStatsForUnit,
  pilotStatsForRating, pilotStatScoreOf
} from '../js/sim/rating.js';
import {
  traitTooltipHtml, getTraitInfo, traitTipAttrs,
  attachTraitTips, enhanceTraitChips, TRAIT_TIP_ATTR, TRAIT_TIP_KIND_ATTR
} from '../js/ui/trait_tip.js';
import { DATA } from '../js/data/index.js';
import { newGame } from '../js/core/state.js';
import { STAT_KEYS, N_MAX } from '../js/core/util.js';

// 简单可复现随机数（不依赖游戏 state）
function lcg(seed) {
  let a = seed >>> 0;
  return () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    return a / 4294967296;
  };
}

function syntheticPilot(rnd, opts = {}) {
  const stats = {};
  for (const k of STAT_KEYS) stats[k] = opts.statMin != null
    ? opts.statMin + Math.floor(rnd() * (opts.statMax - opts.statMin + 1))
    : 3 + Math.floor(rnd() * 4);
  const general = {};
  for (let i = 1; i <= 9; i++) general['G' + i] = i === 7 ? Math.floor(rnd() * 2) : (opts.general != null ? opts.general : 3 + Math.floor(rnd() * 4));
  return {
    id: 'test-pilot', name: '测试卫士', nation: 'US', gender: 'M', age: 20,
    stats, general, personal: opts.personal || [], preferred: 'RANGED',
    stress: 0, fatigue: 0, injuryWeeks: 0, status: 'active',
    exp: 0, missions: 0, kills: 0, focus: ['ACC', 'PWR'],
    mechId: opts.mechId != null ? opts.mechId : 'u1', seat: 'P1',
    bornYear: 1970, note: ''
  };
}

function syntheticUnit(chassisStats, opts = {}) {
  return {
    id: opts.id || 'u1', chassisId: opts.chassisId || 'F-4', name: '测试机体', nation: 'US', gen: 1,
    hp: 170, maxHp: 170, stats: { ...chassisStats },
    traits: opts.traits || [],
    slots: opts.slots || [],
    weaponStats: opts.weaponStats,
    status: 'ready', pilotId: opts.pilotId != null ? opts.pilotId : 'test-pilot',
    seat: 'P1', repairWeeks: 0
  };
}

// 7 维全同 / 9 项通用特性全同（G7 近远偏好不计入天赋）
function uniformStats(v) { const out = {}; for (const k of STAT_KEYS) out[k] = v; return out; }
function uniformGeneral(v) {
  const out = {};
  for (let i = 1; i <= 9; i++) out['G' + i] = i === 7 ? 1 : v;
  return out;
}
// 训练至软上限的成型机师：主 12 / 副 11 / 其余 10，7 维均值 74/7 ≈ 10.57
const SOFT_CAP_STATS = Object.freeze({ ACC: 10, PWR: 10, MOB: 10, RNG: 11, SNS: 11, CMD: 12, EXE: 10 });

/* ============================================================
 * 1. 特性数据：90 条 / score / desc / 稀有度 / 机体 ID 覆盖
 * ========================================================== */
test('特性数据：≥90 条，全部有 desc 与 1—100 的 score，稀有度合理', () => {
  assert.ok(traits.length >= 90, `特性总数至少 90 条（实际 ${traits.length}，含机体特性补全）`);

  const ids = new Set();
  const byRarity = {};
  for (const t of traits) {
    assert.ok(t.id && !ids.has(t.id), `ID 唯一：${t.id}`);
    ids.add(t.id);
    assert.ok(TRAIT_RARITIES.includes(t.rarity), `${t.id} 稀有度合法：${t.rarity}`);
    assert.ok(Number.isInteger(t.score), `${t.id} score 为整数`);
    assert.ok(t.score >= 1 && t.score <= 100, `${t.id} score 1—100（实际 ${t.score}）`);
    const [lo, hi] = TRAIT_SCORE_RANGE[t.rarity] || [1, 100];
    assert.ok(t.score >= lo && t.score <= hi, `${t.id}（${t.rarity}）score ${t.score} 在 ${lo}—${hi}`);
    assert.ok(typeof t.desc === 'string' && t.desc.trim().length >= 6, `${t.id} 有 desc`);
    assert.ok(Array.isArray(t.effects) && t.effects.length > 0, `${t.id} 有效果`);
    byRarity[t.rarity] = (byRarity[t.rarity] || 0) + 1;
  }
  for (const r of TRAIT_RARITIES) assert.ok(byRarity[r] > 0, `稀有度 ${r} 有特性`);

  const avgScore = (r) => {
    const arr = traits.filter(t => t.rarity === r);
    return arr.reduce((s, t) => s + t.score, 0) / arr.length;
  };
  assert.ok(avgScore('普通') < avgScore('稀有'), '普通均分 < 稀有');
  assert.ok(avgScore('稀有') < avgScore('金'), '稀有均分 < 金');
  assert.ok(avgScore('金') < avgScore('传说'), '金均分 < 传说');
  assert.ok(avgScore('负面') < avgScore('普通'), '负面均分 < 普通');

  // 负面特性分数必须低（评分不可被负面特性抬高）
  for (const t of traits.filter(x => x.rarity === '负面')) {
    assert.ok(t.score <= 25, `${t.id} 负面 score ≤25`);
  }
  assert.ok(traitById('T-001') && traitById('T-001').name === '弹着观测');
  assert.equal(traitById('NOPE-99'), null, '未知 ID 返回 null');
});

test('特性数据：mecha 页引用的机体特性 ID 全部存在（MT-xx）', () => {
  const mecha = Array.isArray(DATA.mecha) ? DATA.mecha : [];
  assert.ok(mecha.length > 0, '有机体数据');
  const missing = [];
  for (const m of mecha) {
    for (const id of (m.traits || [])) {
      if (!traitById(id)) missing.push(`${m.id}:${id}`);
      else assert.equal(traitById(id).tag, '机体', `${id} 为机体特性`);
    }
  }
  assert.deepEqual(missing, [], `机体特性 ID 无缺失：${missing.join(', ')}`);
});

/* ============================================================
 * 2. 新兵随机特性：0—3 条 / 权重 / 约 2% 大奖
 * ========================================================== */
test('新兵随机特性：1000 次分布 0—3 条、无重复、约 2% 大奖', () => {
  const state = { rng: 20241207 };
  const pool = new Set(personalTraitPool().map(t => t.id));
  const N = 1000;
  const hist = [0, 0, 0, 0];
  const rarityDraws = {};
  let jackpots = 0;
  let total = 0;

  for (let i = 0; i < N; i++) {
    const ids = rollStartingTraits(state, { preferred: 'RANGED' });
    assert.ok(Array.isArray(ids), '返回数组');
    assert.ok(ids.length >= 0 && ids.length <= 3, `长度 0—3（实际 ${ids.length}）`);
    assert.equal(new Set(ids).size, ids.length, '无重复特性');
    for (const id of ids) assert.ok(pool.has(id), `是人物特性：${id}`);
    hist[ids.length]++;
    total += ids.length;
    if (isStartingJackpot(ids)) jackpots++;
    for (const id of ids) {
      const t = traitById(id);
      rarityDraws[t.rarity] = (rarityDraws[t.rarity] || 0) + 1;
    }
  }

  const avg = total / N;
  assert.ok(avg >= 0.7 && avg <= 1.35, `平均特性数约 1 条（实际 ${avg.toFixed(2)}）`);
  assert.ok(hist[0] >= 250 && hist[0] <= 450, `0 条约 35%（实际 ${hist[0]}）`);
  assert.ok(hist[1] >= 300 && hist[1] <= 500, `1 条约 40%（实际 ${hist[1]}）`);
  assert.ok(hist[2] >= 120 && hist[2] <= 300, `2 条约 20%（实际 ${hist[2]}）`);
  assert.ok(hist[3] >= 10 && hist[3] <= 100, `3 条约 5%（实际 ${hist[3]}）`);

  const jackpotRate = jackpots / N;
  assert.ok(jackpotRate >= 0.012 && jackpotRate <= 0.035,
    `大奖约 2%（实际 ${(jackpotRate * 100).toFixed(2)}%）`);
  assert.ok((rarityDraws['传说'] || 0) >= 3, '传说特性会出现');
  assert.ok((rarityDraws['负面'] || 0) >= 50 && (rarityDraws['负面'] || 0) <= 160,
    `负面特性约 8—10%（实际 ${rarityDraws['负面'] || 0} 条）`);
  assert.equal(STARTING_TRAIT_CONFIG.countWeights.length, 4);
  assert.ok(STARTING_TRAIT_CONFIG.jackpotRate > 0 && STARTING_TRAIT_CONFIG.jackpotRate < 0.05);
});

test('新兵随机特性：可复现、跳过已有特性、大奖包含传说或双稀有', () => {
  const a = { rng: 777 }, b = { rng: 777 };
  const rollA = rollStartingTraits(a, {});
  const rollB = rollStartingTraits(b, {});
  assert.deepEqual(rollA, rollB, '相同种子结果一致');

  // 已有特性不重复发
  const state = { rng: 999 };
  let sawSkip = false;
  for (let i = 0; i < 100; i++) {
    const ids = rollStartingTraits(state, { personal: ['T-001'] });
    assert.ok(!ids.includes('T-001'), '不会重复发放已有特性');
    if (ids.length > 0) sawSkip = true;
  }
  assert.ok(sawSkip, '仍能正常发特性');

  // 手工构造的“大奖”判定
  assert.equal(isStartingJackpot(['T-158']), true, '传说算大奖');
  assert.equal(isStartingJackpot(['T-002', 'T-007']), true, '双稀有算大奖');
  assert.equal(isStartingJackpot(['T-001']), false, '单普通不算');
  assert.equal(isStartingJackpot([]), false, '空不算');
});

/* ============================================================
 * 3. 评级边界 / 白板新兵 / 成型机师 / 机师与机体分离
 * ========================================================== */
test('评级：F<160 / E<300 / D<430 / C<560 / B<690 / A<820 / S≥820 边界正确', () => {
  const cases = [
    [1, 'F'], [159, 'F'], [160, 'E'], [299, 'E'], [300, 'D'], [429, 'D'],
    [430, 'C'], [559, 'C'], [560, 'B'], [689, 'B'], [690, 'A'], [819, 'A'],
    [820, 'S'], [1000, 'S']
  ];
  for (const [stars, grade] of cases) assert.equal(gradeOfStars(stars), grade, `${stars} → ${grade}`);
  assert.equal(gradeOfStars(0), 'F', '0 归 F');
  assert.equal(gradeOfStars(5000), 'S', '超上限归 S');
  assert.ok(RATING_GRADE_BANDS.length >= 7, '至少 7 个档位（含 F）');
  assert.equal(RATING_GRADE_BANDS[0].grade, 'S');
  assert.equal(RATING_GRADE_BANDS[RATING_GRADE_BANDS.length - 1].grade, 'F');
});

test('评级：白板新兵（属性 3—6、无特性）集中在 50—280 星、E/F，且不被机体装备抬高', () => {
  const rnd = lcg(20241207);
  const starsList = [];
  for (let i = 0; i < 200; i++) {
    const pilot = syntheticPilot(rnd, { statMin: 3, statMax: 6, personal: [], mechId: 'u1' });
    // 故意配一台高属性机体 + 好武器：pilotRating 必须完全不受影响
    const unit = syntheticUnit({ ACC: 6, PWR: 6, MOB: 6, RNG: 6, SNS: 6, ANT: 6 }, {
      weaponStats: { ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 3 }
    });
    const state = { pilots: [pilot], units: [unit] };
    const r = pilotRating(pilot, state);
    assert.equal(r.traitScore, 0, '白板无特性分');
    assert.ok(r.stars >= 1 && r.stars <= 1000, '星级在 1—1000');
    assert.ok(['E', 'F'].includes(r.grade), `白板 ${r.stars} 星应为 E/F（实际 ${r.grade}）`);
    assert.ok(r.stars >= 50 && r.stars <= 300, `白板新兵 ${r.stars} 星应在 50—300`);
    // 只有机师自身 stats（均值 3—6），不是「机师 + 机体×2 + 装备」
    assert.deepEqual(r.finalStats, pilotStatsForRating(pilot), 'finalStats 只含机师自身');
    starsList.push(r.stars);
  }
  const mean = starsList.reduce((a, b) => a + b, 0) / starsList.length;
  assert.ok(mean >= 120 && mean <= 240, `白板均值约 175（实际 ${mean.toFixed(0)}）`);
});

test('评级：真实 newGame 白板新兵（真实特性 / 清空特性）均为 E 或 F', () => {
  const means = [];
  for (const seed of [20241207, 7, 424242]) {
    const state = newGame(seed);
    const stars = [];
    for (const p of state.pilots) {
      const real = pilotRating(p, state);
      const cleared = pilotRating({ ...p, personal: [] }, state);
      for (const [label, r] of [['真实特性', real], ['清空特性', cleared]]) {
        assert.ok(r.stars >= 40 && r.stars <= 300, `${p.name}（${label}）${r.stars} 星应在 40—300`);
        assert.ok(['E', 'F'].includes(r.grade), `${p.name}（${label}）${r.grade} 应为 E/F`);
      }
      // 白板阶段特性几乎不生效：真实特性只能小幅上浮，不能把白板抬进 D
      assert.ok(real.stars - cleared.stars <= 30, `${p.name} 特性上浮 ${real.stars - cleared.stars} ≤ 30`);
      // 机师自身 7 维均值 = 清空特性后的 finalAvg（不含机体×2/武器）
      const selfAvg = STAT_KEYS.reduce((s, k) => s + (Number(p.stats[k]) || 0), 0) / STAT_KEYS.length;
      assert.ok(Math.abs(cleared.finalAvg - selfAvg) < 0.01, 'pilotRating 只用机师自身 stats');
      assert.equal(cleared.statScore, pilotStatScoreOf(p.stats), 'statScore 与机师自身属性一致');
      stars.push(cleared.stars);
    }
    assert.ok(stars.length >= 12, '至少 12 名新兵');
    means.push(stars.reduce((a, b) => a + b, 0) / stars.length);
  }
  const mean = means.reduce((a, b) => a + b, 0) / means.length;
  assert.ok(mean >= 120 && mean <= 240, `真实新兵均值 ${mean.toFixed(0)} 星应约 170`);
});

test('评级：白板 + 传说特性也只到 E/F（特性不虚高）', () => {
  const blank = pilotRating({ stats: uniformStats(4.5), general: uniformGeneral(4.5), personal: [] });
  const legend = pilotRating({ stats: uniformStats(4.5), general: uniformGeneral(4.5), personal: ['T-158'] });
  assert.ok(['E', 'F'].includes(blank.grade) && ['E', 'F'].includes(legend.grade));
  assert.ok(legend.stars < 300, `白板 + 传说 ${legend.stars} 星不得进 D`);
  assert.ok(legend.stars - blank.stars <= 30, '白板阶段特性只小幅加分');
  // 极端白板（7 维全 6、天赋全 6）+ 传说也不应被抬到 D
  const extreme = pilotRating({ stats: uniformStats(6), general: uniformGeneral(6), personal: ['T-158'] });
  assert.ok(extreme.stars < 300, `极端白板 + 传说 ${extreme.stars} 星仍应在 E 档`);
});

test('评级：成型机师（训练至软上限 + 稀有/传说特性）到 B/A/S', () => {
  const base = {
    stats: { ...SOFT_CAP_STATS }, general: uniformGeneral(6),
    missions: 60, kills: 40, exp: 500
  };
  const legend = pilotRating({ ...base, personal: ['T-152', 'T-200', 'T-151'] });
  const gold = pilotRating({ ...base, personal: ['T-024'] });
  const rare = pilotRating({ ...base, personal: ['T-002'] });
  const normal = pilotRating({ ...base, personal: ['T-001'] });
  const none = pilotRating({ ...base, personal: [] });

  assert.ok(legend.stars >= 690 && legend.stars <= 900, `成型传说 ${legend.stars} 星应 A/S（690—900）`);
  assert.ok(['A', 'S'].includes(legend.grade), `成型传说等级 ${legend.grade}`);
  assert.ok(gold.stars >= 690, '成型金特性到 A');
  assert.ok(rare.stars >= 560, '成型稀有特性到 B/A');
  assert.ok([rare, gold, legend].every(r => ['B', 'A', 'S'].includes(r.grade)), '成型 + 稀有特性在 B/A/S');
  assert.ok(normal.stars < legend.stars && none.stars < normal.stars, '特性越好星级越高');
  assert.ok(none.stars >= 430, '训练至软上限本身至少 C');
  assert.ok(legend.finalAvg >= 10 && legend.finalAvg <= 11, `成型 7 维均值 ${legend.finalAvg}≈10.57`);
  assert.equal(legend.statScore, 857, '软上限均值 10.571 → statScore 857');
  assert.equal(legend.statScore, pilotStatScoreOf(SOFT_CAP_STATS));
  assert.ok(legend.statPart > legend.traitPart, '属性仍是主要分项');
  assert.ok(legend.talentScore > 0 && legend.veteranScore > 0);
});

test('评级：满配仍封顶 1000 星（S 档）', () => {
  const max = pilotRating({
    stats: uniformStats(20), general: uniformGeneral(20),
    personal: ['T-152', 'T-200', 'T-151'], missions: 400, kills: 300, exp: 9000
  });
  assert.equal(max.stars, 1000, '满配 1000 星');
  assert.equal(max.grade, 'S');
  assert.equal(max.statScore, 1000);
  assert.equal(max.veteranScore, RATING_WEIGHTS.veteran);
});

test('评级：pilotRating 与 unitRating 分离——机体/装备只影响 unitRating', () => {
  const pilot = syntheticPilot(lcg(20241207), { statMin: 5, statMax: 5, personal: ['T-001'], mechId: 'u1' });
  const chassisWeak = { ACC: 0, PWR: 0, MOB: 0, RNG: 0, SNS: 0, ANT: 0 };
  const chassisStrong = { ACC: 6, PWR: 6, MOB: 6, RNG: 6, SNS: 6, ANT: 6 };
  const weapon = (DATA.weapons || []).find(w => w && w.stats && Number(w.stats.ACC) > 0);
  assert.ok(weapon, '有带属性加值的武器');
  const slots = [{ id: 's1', size: weapon.size, type: weapon.type, weaponId: weapon.id }];

  const weakUnit = syntheticUnit(chassisWeak, { slots: [], weaponStats: {}, traits: [], pilotId: pilot.id });
  const strongUnit = syntheticUnit(chassisStrong, { slots, traits: ['MT-32'], pilotId: pilot.id });
  const stateWeak = { pilots: [pilot], units: [weakUnit] };
  const stateStrong = { pilots: [pilot], units: [strongUnit] };

  const rPilotWeak = pilotRating(pilot, stateWeak);
  const rPilotStrong = pilotRating(pilot, stateStrong);
  assert.equal(rPilotWeak.stars, rPilotStrong.stars, 'pilotRating 不受机体/装备影响');
  assert.deepEqual(rPilotWeak.finalStats, pilotStatsForRating(pilot), 'pilotRating 的 finalStats 只有机师自身');

  const uWeak = unitRating(weakUnit, stateWeak);
  const uStrong = unitRating(strongUnit, stateStrong);
  assert.equal(uWeak.kind, 'unit');
  assert.ok(uStrong.stars > uWeak.stars, `机体/装备更强 → unitRating 更高（${uWeak.stars} → ${uStrong.stars}）`);
  assert.ok(uStrong.stars >= 1 && uStrong.stars <= 1000);
  assert.ok(typeof uStrong.grade === 'string' && 'FEDCBAS'.includes(uStrong.grade));
});

test('评级：正面 / 负面特性会拉开星级', () => {
  const base = { stats: uniformStats(8), general: uniformGeneral(8), personal: [] };
  const plain = pilotRating(base);
  const good = pilotRating({ ...base, personal: ['T-158'] });
  const bad = pilotRating({ ...base, personal: ['T-025', 'T-039'] });
  assert.ok(good.traitScore > 0 && good.stars > plain.stars, `正面特性提高星级（${plain.stars} → ${good.stars}）`);
  assert.ok(bad.traitScore < 0 && bad.stars < plain.stars, `负面特性降低星级（${plain.stars} → ${bad.stars}）`);
});

test('评级：最终属性 = 机师 + 机体×2 + 装备（CMD/EXE 用 ANT）', () => {
  const pilot = syntheticPilot(lcg(7), { statMin: 5, statMax: 5, mechId: 'u1' });
  // 用真实武器（mecha-dev 的 loadout 可能对武器属性做槽位修正，故以 weaponStatsForUnit 结果为准）
  const weapon = (DATA.weapons || []).find(w => w && w.stats && (Number(w.stats.ACC) > 0 || Number(w.stats.PWR) > 0));
  assert.ok(weapon, '有带属性加值的武器');
  const unit = syntheticUnit({ ACC: 2, PWR: 2, MOB: 1, RNG: 1, SNS: 1, ANT: 3 }, {
    slots: [{ id: 's1', size: weapon.size, type: weapon.type, weaponId: weapon.id }]
  });
  const gear = weaponStatsForUnit(unit);
  const state = { pilots: [pilot], units: [unit] };
  const final = finalStatsForPilot(state, pilot);
  assert.equal(final.ACC, 5 + 4 + (Number(gear.ACC) || 0), 'ACC = 5 + 2×2 + 装备 ACC');
  assert.equal(final.PWR, 5 + 4 + (Number(gear.PWR) || 0), 'PWR = 5 + 2×2 + 装备 PWR');
  assert.equal(final.MOB, 5 + 2 + (Number(gear.MOB) || 0), 'MOB = 5 + 1×2 + 装备 MOB');
  assert.equal(final.CMD, 5 + 6 + (Number(gear.CMD) || Number(gear.ANT) || 0), 'CMD = 机师 + 机体 ANT×2 + 装备 ANT');
  assert.equal(final.EXE, 5 + 6 + (Number(gear.EXE) || Number(gear.ANT) || 0), 'EXE = 机师 + 机体 ANT×2 + 装备 ANT');
  for (const k of STAT_KEYS) assert.ok(final[k] >= 0 && final[k] <= N_MAX, `${k} 钳 0—20`);
});

test('评级：特性评分聚合（正/负/上限/多特性递减）', () => {
  assert.equal(traitScoreOf([]), 0);
  assert.equal(traitScoreOf(null), 0);
  assert.equal(traitScoreOf(['T-152']), 93);
  assert.equal(traitScoreOf(['T-152', 'T-200', 'T-151']), 100, '合计上限 100');
  assert.equal(traitScoreOf(['T-025']), -12, '负面特性为负分');
  assert.equal(traitScoreOf(['T-152', 'T-025']), 66, '正负相加并按条数递减');
  assert.equal(traitScoreOf(['NO-SUCH']), 0, '未知 ID 忽略');
  assert.ok(RATING_WEIGHTS.stat > RATING_WEIGHTS.trait, '属性权重 > 特性权重');

  // 品质 > 数量：一条传说应高于三条普通；双稀有也应高于三条普通
  const threeCommons = traitScoreOf(['T-001', 'T-004', 'T-009']);
  const twoRares = traitScoreOf(['T-002', 'T-006']);
  assert.ok(threeCommons > 0 && threeCommons < 80, `三条普通为中等分（实际 ${threeCommons}）`);
  assert.ok(twoRares > threeCommons, '双稀有 > 三条普通');
  assert.ok(traitScoreOf(['T-152']) > threeCommons, '一条传说 > 三条普通');
});

/* ============================================================
 * 4. tooltip：名称 / 稀有度 / 评分 / 效果 / 描述
 * ========================================================== */
test('tooltip：人物特性 HTML 含名称/稀有度/评分/效果/desc', () => {
  const t = traitById('T-001');
  const html = traitTooltipHtml('T-001', 'pilot');
  assert.ok(html.includes(t.name), '含名称');
  assert.ok(html.includes('trait-tip'), '含自有类名');
  assert.ok(html.includes('人物特性'), '含类型');
  assert.ok(html.includes('普通'), '含稀有度');
  assert.ok(html.includes(`>${t.score}<`), `含评分 ${t.score}`);
  assert.ok(html.includes('特性评分'), '含评分标签');
  assert.ok(html.includes('攻击精度 +1'), '含效果');
  assert.ok(html.includes(t.desc.slice(0, 12)), '含描述');

  const info = getTraitInfo('T-152');
  assert.equal(info.known, true);
  assert.equal(info.rarityLabel, '传说');
  assert.equal(info.score, 93);
});

test('tooltip：机体特性 / 未知 ID 兜底 / 属性串', () => {
  const mecha = traitTooltipHtml('MT-32');
  assert.ok(mecha.includes('机体特性'), 'MT 自动识别为机体特性');
  assert.ok(mecha.includes('全身刃'));
  assert.ok(mecha.includes('金'));
  assert.ok(mecha.includes('84'));
  assert.ok(mecha.includes('攻击精度 +1') && mecha.includes('火力 +1'));

  const missing = traitTooltipHtml('MT-99');
  assert.ok(missing.includes('MT-99'), '兜底显示 ID');
  assert.ok(missing.includes('数据缺失'), '兜底注明数据缺失');
  assert.ok(missing.includes('trait-tip'), '兜底也是合法 tooltip');

  const attrs = traitTipAttrs('T-001', 'pilot');
  assert.ok(attrs.includes(`${TRAIT_TIP_ATTR}="T-001"`));
  assert.ok(attrs.includes(`${TRAIT_TIP_KIND_ATTR}="pilot"`));

  // 全部特性都能渲染，且含 score 与 desc
  for (const t of traits) {
    const html = traitTooltipHtml(t.id);
    assert.ok(html.includes(`>${t.score}<`), `${t.id} tooltip 含 score`);
    assert.ok(html.includes(t.desc.slice(0, 8)), `${t.id} tooltip 含 desc`);
    assert.ok(html.includes('特性评分'), `${t.id} tooltip 含评分标签`);
  }
});

test('tooltip：DOM 挂载 API 在无 DOM 环境下安全降级', () => {
  assert.equal(typeof attachTraitTips, 'function');
  assert.equal(typeof enhanceTraitChips, 'function');
  assert.equal(attachTraitTips(null), null);
  assert.equal(enhanceTraitChips(null), 0);
  assert.equal(attachTraitTips({}), null, '非元素 root 返回 null');
});
