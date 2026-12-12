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
  traitScoreOf, RATING_GRADE_BANDS, RATING_WEIGHTS, weaponStatsForUnit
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
    id: 'u1', chassisId: opts.chassisId || 'F-4', name: '测试机体', nation: 'US', gen: 1,
    hp: 170, maxHp: 170, stats: { ...chassisStats },
    traits: opts.traits || [],
    slots: opts.slots || [],
    weaponStats: opts.weaponStats,
    status: 'ready', pilotId: opts.pilotId != null ? opts.pilotId : 'test-pilot',
    seat: 'P1', repairWeeks: 0
  };
}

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
 * 3. 评级边界 / 白板新兵 / 成型机师
 * ========================================================== */
test('评级：E<250 / D<400 / C<550 / B<700 / A<850 / S≥850 边界正确', () => {
  const cases = [
    [1, 'E'], [249, 'E'], [250, 'D'], [399, 'D'], [400, 'C'], [549, 'C'],
    [550, 'B'], [699, 'B'], [700, 'A'], [849, 'A'], [850, 'S'], [1000, 'S']
  ];
  for (const [stars, grade] of cases) assert.equal(gradeOfStars(stars), grade, `${stars} → ${grade}`);
  assert.equal(gradeOfStars(0), 'E', '0 归 E');
  assert.equal(gradeOfStars(5000), 'S', '超上限归 S');
  assert.ok(RATING_GRADE_BANDS.length >= 6);
});

test('评级：白板新兵（属性 3—6、无特性）约 100—300 星', () => {
  const rnd = lcg(20241207);
  const unit = syntheticUnit({ ACC: 1, PWR: 2, MOB: 1, RNG: 1, SNS: 1, ANT: 1 });
  const starsList = [];
  for (let i = 0; i < 200; i++) {
    const pilot = syntheticPilot(rnd, { statMin: 3, statMax: 6, personal: [], mechId: 'u1' });
    const state = { pilots: [pilot], units: [unit] };
    const r = pilotRating(pilot, state);
    assert.equal(r.traitScore, 0, '白板无特性分');
    assert.ok(r.stars >= 1 && r.stars <= 1000, '星级在 1—1000');
    assert.ok(r.stars >= 100 && r.stars <= 300, `白板新兵 ${r.stars} 星应在 100—300`);
    starsList.push(r.stars);
  }
  const mean = starsList.reduce((a, b) => a + b, 0) / starsList.length;
  assert.ok(mean >= 150 && mean <= 280, `白板均值约 100—300（实际 ${mean.toFixed(0)}）`);
});

test('评级：真实 newGame 白板新兵（清空特性）约 100—300 星', () => {
  // 与 number-dev 的 createPilot（v3 初始 3—6）+ unitStats（机师 + 机体×2 + 装备）联调
  const state = newGame(20241207);
  const stars = [];
  for (const p of state.pilots) {
    const r = pilotRating({ ...p, personal: [] }, state);
    assert.ok(r.stars >= 100 && r.stars <= 300, `真实新兵 ${p.name} ${r.stars} 星应在 100—300`);
    stars.push(r.stars);
  }
  assert.ok(stars.length >= 12, '至少 12 名新兵');
  const mean = stars.reduce((a, b) => a + b, 0) / stars.length;
  assert.ok(mean >= 150 && mean <= 290, `真实新兵均值 ${mean.toFixed(0)} 星`);
});

test('评级：成型机师（最终属性 ~19—20、三传说级特性）约 600—900 星', () => {
  const rnd = lcg(4242);
  const pilot = syntheticPilot(rnd, {
    statMin: 10, statMax: 12, general: 10, personal: ['T-152', 'T-200', 'T-151'], mechId: 'u1'
  });
  pilot.missions = 40; pilot.kills = 25; pilot.exp = 300;
  const unit = syntheticUnit({ ACC: 4, PWR: 4, MOB: 4, RNG: 3, SNS: 4, ANT: 4 }, {
    chassisId: 'F-22',
    weaponStats: { ACC: 1, PWR: 2, MOB: 1, RNG: 1, SNS: 1 }
  });
  const state = { pilots: [pilot], units: [unit] };
  const r = pilotRating(pilot, state);

  assert.ok(r.traitScore >= 90, `三传说特性评分高（实际 ${r.traitScore}）`);
  assert.ok(r.finalAvg >= 18.5 && r.finalAvg <= 20, `最终属性均值 ${r.finalAvg} 接近 19—20`);
  assert.ok(r.stars >= 600 && r.stars <= 900, `成型机师 ${r.stars} 星应在 600—900`);
  assert.ok(['A', 'S'].includes(r.grade), `成型机师等级 ${r.grade}`);
  assert.equal(r.statScore, Math.round(r.finalAvg / N_MAX * 1000));
  assert.ok(r.statPart > r.traitPart, '属性仍是主要分项');
  assert.ok(r.talentScore > 0 && r.veteranScore > 0);
});

test('评级：特性/负面特性会拉开分数；机体评级可用', () => {
  const unit = syntheticUnit({ ACC: 3, PWR: 3, MOB: 3, RNG: 3, SNS: 3, ANT: 3 });
  const base = syntheticPilot(lcg(1), { statMin: 8, statMax: 8, general: 8, personal: [] });
  const good = { ...base, personal: ['T-158'] };
  const bad = { ...base, personal: ['NG-01', 'T-122'] };
  const state = { pilots: [base], units: [unit] };
  const rBase = pilotRating(base, state);
  const rGood = pilotRating(good, state);
  const rBad = pilotRating(bad, state);
  assert.ok(rGood.traitScore > 0 && rGood.traitScore > rBase.traitScore);
  assert.ok(rBad.traitScore < 0, '负面特性 traitScore 为负');
  assert.ok(rStars(rGood) > rStars(rBase), '好特性分会提高星级');
  assert.ok(rStars(rBad) < rStars(rBase), '负面特性会降低星级');

  const ur = unitRating({ ...unit, pilotId: base.id }, { pilots: [base], units: [unit] });
  assert.equal(ur.kind, 'unit');
  assert.ok(ur.stars >= 1 && ur.stars <= 1000);
  assert.ok(typeof ur.grade === 'string' && 'EDCBAS'.includes(ur.grade));
});
function rStars(r) { return r.stars; }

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
