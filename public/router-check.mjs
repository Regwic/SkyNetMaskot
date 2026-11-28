import {ceiling, plans, routers} from './domain.mjs';
import {openWrtRouters} from './router-specs-data.mjs';

const openWrt = new Map();
const manufacturers = new Map();
const noModel = /^(?:не знаю|не помню|модель неизвестна|модель не знаю|пропустить|нет роутера)[.!\s]*$/iu;
const modelKey = value => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const revisionKey = value => value.toLowerCase().replace(/^(?:ver(?:sion)?\.?|v)\s*:?\s*/, '').replace(/(?:\.0)+$/, '');

function index(catalog, brand, models, entry) {
  for (const model of models) {
    for (const key of [modelKey(model), modelKey(brand + model)]) {
      if (!key) continue;
      const matches = catalog.get(key) ?? new Set();
      matches.add(entry);
      catalog.set(key, matches);
    }
  }
}

const rates = {old: routers.old.wan, new: routers.new.wan};
const tpLink = model => 'https://www.tp-link.com/en/home-networking/wifi-router/' + model + '/#specifications';
for (const [brand, model, speed, source, aliases = [], id = 'unknown'] of [
  ['TP-Link', 'TL-WR841N', rates.old, tpLink('tl-wr841n'), ['WR841N'], 'old'],
  ['TP-Link', 'TL-WR841ND', 100, 'https://www.tp-link.com/uk/home-networking/wifi-router/tl-wr841nd/#specifications', ['WR841ND']],
  ['TP-Link', 'TL-WR840N', 100, tpLink('tl-wr840n'), ['WR840N']],
  ['TP-Link', 'Archer C50', 100, tpLink('archer-c50'), ['C50']],
  ['TP-Link', 'Archer C6', 1000, 'https://www.tp-link.com/uk/home-networking/wifi-router/archer-c6/#specifications', ['C6']],
  ['TP-Link', 'Archer C64', 1000, tpLink('archer-c64'), ['C64']],
  ['TP-Link', 'Archer AX23', 1000, tpLink('archer-ax23'), ['AX23']],
  ['TP-Link', 'Archer AX55', 1000, tpLink('archer-ax55'), ['AX55']],
  ['Cudy', 'WR3000', rates.new, 'https://www.cudy.com/en-eu/products/wr3000-1-0', [], 'new'],
  ['Cudy', 'WR3000E', 1000, 'https://www.cudy.com/en-us/products/wr3000e-1-0'],
  ['Cudy', 'WR3000S', 1000, 'https://www.cudy.com/products/wr3000s-1-0'],
  ['Keenetic', 'Starter', 100, 'https://keenetic.com/en/compare/routers?products=keenetic-starter%2Ckeenetic-starter-kn-1112', ['Start', 'Starter KN-1112', 'Starter KN-1121', 'KN-1112', 'KN-1121']],
  ['Keenetic', 'Speedster', 1000, 'https://keenetic.com/en/compare/routers?products=keenetic-speedster%2Ckeenetic-speedster-kn-3012', ['Speedster KN-3012', 'Speedster KN-3013', 'KN-3012', 'KN-3013']],
  ['Keenetic', 'Hopper', 1000, 'https://keenetic.com/en/compare/routers?products=keenetic-hopper%2Ckeenetic-hopper-kn-3810', ['Hopper KN-3811', 'Hopper KN-3810', 'KN-3811', 'KN-3810']],
  ['Xiaomi', 'Mi Router 4A', null, 'https://www.mi.com/global/product/mi-router-4a/', ['Router 4A', 'Mi 4A']],
  ['Xiaomi', 'Mi Router 4A 100M', 100, 'https://www.mi.com/global/product/mi-router-4a/specs/', ['Router 4A 100M', 'Mi Router 4A 100 Mbps']],
  ['Xiaomi', 'Mi Router 4A Gigabit Edition', 1000, 'https://www.mi.com/global/product/mi-router-4a-gigabit-edition/', ['Mi Router 4A Gigabit', 'Router 4A Gigabit', '4A Gigabit']]
]) {
  index(manufacturers, brand, [model, ...aliases], {brand, name: brand + ' ' + model, speed, source, id, sourceLabel: 'Характеристики производителя'});
}

for (const [brand, model, revision, speed, path] of openWrtRouters) {
  const short = model.replace(/\s+\([^()]*\)$/, '');
  const models = [model, short];
  // Some records use a compact suffix for two different model numbers.
  if (model === 'TL-WR841N/ND') models.push('TL-WR841N', 'TL-WR841ND');
  if (brand === 'TP-Link' && /^AX\d{2,3}$/i.test(model)) models.push('Archer ' + model);
  index(openWrt, brand, models, {
    brand, name: brand + ' ' + model, speed: speed || null, source: 'https://openwrt.org' + path,
    revisions: revision.replace(/\s*\(.*$/, '').split(/,\s*/).map(revisionKey),
    id: 'unknown', sourceLabel: 'Справочник OpenWrt'
  });
}

export function lookupRouter(value, legacy) {
  const input = value?.trim().slice(0, 120) || (legacy === 'old' || legacy === 'new' ? routers[legacy].name : '');
  if (!input || noModel.test(input)) return {...routers.unknown, id: 'unknown', status: 'unspecified'};
  const cleaned = input.replace(/^(?:у меня\s+)?(?:(?:роутер|модель(?: роутера)?)\s*[: ]\s*)?/iu, '')
    .replace(/\((?:EU|RU|US|UK|BR|CN|UN)\)/gi, '').replace(/[.!]+$/, '').trim();
  const revision = /\s+(?:ver(?:sion)?\.?\s*:?\s*|h\/?w\s*:?\s*|v\s*)(\d+(?:\.\d+)*|[a-z]\d+)$/i.exec(cleaned);
  const key = modelKey(revision ? cleaned.slice(0, revision.index) : cleaned);
  const official = [...(manufacturers.get(key) ?? [])];
  const records = [...(openWrt.get(key) ?? [])];
  let found = revision ? records.filter(item => item.revisions.includes(revisionKey(revision[1])))
    : official.length ? official : records;
  const unknownRevision = Boolean(revision && !found.length && (official.length || records.length));
  if (unknownRevision) found = official.length ? official : records;
  if (!found.length || new Set(found.map(item => item.brand)).size > 1) {
    return {name: input, id: 'unknown', status: 'unverified'};
  }
  const speeds = new Set(found.map(item => item.speed));
  const speed = !unknownRevision && speeds.size === 1 ? found[0].speed : null;
  const {name, id, source, sourceLabel} = found[0];
  const status = speed ? 'verified' : revision ? 'specs_missing' : 'needs_revision';
  return {name, id, source: unknownRevision && !official.length ? undefined : source, sourceLabel,
    status, wan: speed, lan: speed, enteredModel: input};
}

export function assessRouter(plan, router, availablePlanIds) {
  if (!plan) return null;
  const cableCeiling = ceiling(plan, router);
  const own = {...router, cableCeiling, verified: cableCeiling !== null};
  if (cableCeiling === null) {
    const messages = {
      unverified: 'Не нашёл «' + router.name + '» в справочниках. Проверьте название на наклейке или оставьте проверку специалисту.',
      needs_revision: 'Нашёл ' + router.name + '. Для проверки скорости портов уточните версию с наклейки (например, Ver, H/W или Gigabit Edition).',
      specs_missing: 'Нашёл ' + router.name + '. Данных о скорости портов недостаточно, совместимость проверит специалист.',
      unspecified: 'Пока модель роутера неизвестна. Совместимость с тарифом проверит специалист.'
    };
    const message = messages[router.status];
    return {own, recommendation: 'check', message};
  }
  if (cableCeiling >= plan.speed) {
    return {own, recommendation: 'keep', message: router.name + ' подходит по скорости портов для тарифа до ' + plan.speed + ' Мбит/с. Можно оставить свой роутер.'};
  }
  const cheaper = availablePlanIds.filter(id => plans[id].speed <= cableCeiling)
    .sort((a,b) => plans[b].speed - plans[a].speed || (plans[a].after ?? plans[a].price) - (plans[b].after ?? plans[b].price))[0];
  const replacement = routers.new;
  return {own, recommendation: 'replace', slowerPlanId: cheaper,
    message: router.name + ' ограничит подключение по кабелю до ' + cableCeiling + ' Мбит/с при тарифе до ' + plan.speed +
      ' Мбит/с. Для этого тарифа подойдёт ' + replacement.name + '.' +
      (cheaper ? ' Чтобы оставить свой роутер, можно выбрать тариф «' + plans[cheaper].name + '».' : '')};
}
