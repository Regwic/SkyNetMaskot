import directory from './data/postal-addresses.json' with { type: 'json' };
import {suggestAddresses} from '../public/domain.mjs';

function normalize(text) {
  return text.toLowerCase().replaceAll('ё', 'е')
    .replace(/[^\p{L}\p{N}/– -]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

function streetWords(text) {
  return normalize(text).split(' ').filter(word =>
    !['г','город','ул','улица','пр','пр-кт','пр-т','проспект','д','дом','спб','санкт-петербург'].includes(word)
  );
}

const entries = directory.map(([street, place, houses]) => ({
  label: place === 'Санкт-Петербург' ? street : place + ', ' + street,
  words: streetWords(street + ' ' + place),
  street: streetWords(street).join(' '),
  kind: normalize(street).split(' ')[0],
  locality: normalize(place.split(',')[0]),
  central: place === 'Санкт-Петербург',
  houses
}));

export function searchAddressDirectory(query) {
  const normalized = normalize(query);
  // A house number follows the street name. Numbers that begin a street name
  // such as «8 Марта» or «1-я Советская» remain part of the street.
  const parts = /^(.*?\p{L}) (?:дом |д )?(\d.*)$/u.exec(normalized);
  const words = streetWords(parts?.[1] ?? normalized);
  if (!words.some(word => /\p{L}{2}/u.test(word))) return {addresses: [], streets: []};

  const housePrefix = parts?.[2];
  const streetQuery = words.join(' ');
  const kind = /(?:^| )(проспект|пр-кт|пр-т|пр|улица|ул)(?: |$)/u.exec(normalized)?.[1];
  const expectedKind = kind && (kind==='улица'||kind==='ул'?'ул':'пр-кт');
  const matching = entries.filter(entry => (!expectedKind||entry.kind===expectedKind) &&
    words.every(word => entry.words.some(part => part.startsWith(word))));
  matching.sort((a,b) =>
    Number(words.includes(b.locality)) - Number(words.includes(a.locality)) ||
    Number(b.street === streetQuery) - Number(a.street === streetQuery) ||
    Number(b.street.startsWith(streetQuery)) - Number(a.street.startsWith(streetQuery)) ||
    Number(b.central) - Number(a.central) || a.street.length - b.street.length
  );

  const addresses = new Set(suggestAddresses(query));
  const streets = [];
  for (const entry of matching.slice(0,5)) {
    if (!housePrefix) streets.push(entry.label);
    for (const house of entry.houses) {
      if (addresses.size >= 5) break;
      if (!housePrefix || normalize(house).startsWith(housePrefix)) addresses.add(entry.label + ', ' + house);
    }
  }
  return {addresses: [...addresses], streets};
}
