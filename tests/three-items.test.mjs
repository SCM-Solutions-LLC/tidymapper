import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isPotato,semanticItemHeight,semanticItemKind} from '../js/three/itemKinds.js';

test('3D item classifier gives every major space recognizable objects',()=>{
  const cases=[
    ['Dress shirts','rod','garment'],['Everyday shoes','floor','shoe'],
    ['Bath towels','shelf','linen'],['Cleaning sprays','shelf','bottle'],
    ['Canned goods','shelf','can'],['Dinner plates','shelf','dish'],
    ['Hand tools','pegboard','tool'],['Fresh fruit','drawer','food'],
    ['Seasonal boxes','shelf','container'],['Batteries','drawer','tool'],
  ];
  cases.forEach(([name,surface,kind])=>assert.equal(semanticItemKind(name,surface),kind,`${name} on ${surface}`));
});

test('rod garments use human-scale drops instead of box height',()=>{
  assert.ok(semanticItemHeight('garment','m')>=18);
  assert.ok(semanticItemHeight('garment','l')>semanticItemHeight('garment','m'));
  assert.ok(semanticItemHeight('shoe','m')<semanticItemHeight('garment','m'));
});

test('drinks sold in cans are cans, a case is a box and a bottle stays a bottle', () => {
  for (const n of ['LaCroix sparkling water', 'La Croix', 'Beer cans', 'Vodka seltzer', 'Modelo Especial cans']) assert.equal(semanticItemKind(n), 'can', n);
  for (const n of ['La Croix sparkling water (box)', 'Vodka seltzer case', 'Beer 12 pack']) assert.equal(semanticItemKind(n), 'container', n);
  for (const n of ['Sparkling water bottles', 'Beer bottles', 'Root beer', 'Water']) assert.equal(semanticItemKind(n), 'bottle', n);
});

test('a potato is told apart from other round produce', () => {
  assert.ok(isPotato('Potatoes') && isPotato('Sweet potato') && isPotato('Yams'));
  assert.ok(!isPotato('Apples') && !isPotato('Tomatoes'));
});
