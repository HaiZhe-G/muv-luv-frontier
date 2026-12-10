// 数据总入口：export const DATA = { fronts, mecha, weapons, traits, cards, events, names, enemies }
import { fronts } from './fronts.js';
import { mecha } from './mecha.js';
import { weapons } from './weapons.js';
import { traits } from './traits.js';
import { cards } from './cards.js';
import { events } from './events.js';
import { names } from './names.js';
import { enemies } from './enemies.js';

export const DATA = { fronts, mecha, weapons, traits, cards, events, names, enemies };

// 便于按需命名导入（不改变 DATA 的唯一定义）
export { fronts, mecha, weapons, traits, cards, events, names, enemies };
