import * as THREE from 'three';

/* The shapes and colours of single things, by name.

   Every tool in the drawing used to be the same mallet: a hammer, a drill, a
   roll of tape and a spatula alike. That passes on a shelf seen from across
   the room and not when a box is opened and each thing in it is named. These
   are plain shapes, a handful of parts each, in the unit box every item is
   authored in (scene.js scales it to inches), y from -0.5 to 0.5. */

const TOOLS=[
  ['roll',/\btape\b/i],
  ['coil',/\bcords?\b|\bcables?\b|hose|\bbelts?\b/i],
  ['jar',/screws?(?!driver)|nails\b|fastener|hardware|anchors?/i],
  ['cells',/batter(?:y|ies)/i],
  ['dryer',/hair ?dryer|blow ?dryer/i],
  ['trowel',/trowel|hand fork|spade|shovel/i],
  ['power',/power tool|drill|sander|\bsaw\b/i],
  ['shears',/scissor|shears|pruner|pliers|tongs/i],
  ['blade',/knife|knives|sharp/i],
  ['driver',/screwdriver|curling/i],
  ['wrench',/wrench/i],
  ['box',/tool ?box|tool chest/i],
  ['spoon',/utensil|spatula|ladle|whisk|spoon|fork|peeler|measuring|cooking|brush|rake/i],
];
/** Which tool a name is: one of the shapes above, or a hammer. */
export function toolShape(name){
  const hit=TOOLS.find(([,re])=>re.test(String(name||'')));
  return hit?hit[0]:'hammer';
}

const HANDLE=0x5b4636, STEEL=0xb9bdbb, DARK=0x4c4f4d;
const cyl=(r1,r2,h,n=16)=>new THREE.CylinderGeometry(r1,r2,h,n);
const box=(w,h,d)=>new THREE.BoxGeometry(w,h,d);

/* [geometry, colour or null for the thing's own, position, rotation]; the
   first is the body the rest hang on. Null for a hammer, which scene.js draws. */
export function toolParts(shape){
  switch(shape){
    case 'roll': return [
      [new THREE.TorusGeometry(0.34,0.16,12,28),null,[0,0,0]],
      [cyl(0.2,0.2,0.2,24),0xe9dfcc,[0,0,0],[Math.PI/2,0,0]]];
    case 'coil': return [
      [new THREE.TorusGeometry(0.36,0.08,8,28),null,[0,0,0]],
      [new THREE.TorusGeometry(0.33,0.08,8,28),null,[0.02,0,0.16]],
      [new THREE.TorusGeometry(0.36,0.08,8,28),null,[-0.02,0,-0.16]],
      [box(0.14,0.3,0.5),DARK,[0,-0.36,0]]];
    case 'jar': return [
      [cyl(0.44,0.42,0.8,20),null,[0,-0.1,0]],
      [cyl(0.46,0.46,0.16,20),DARK,[0,0.38,0]]];
    case 'cells': return [
      [cyl(0.14,0.14,0.8,14),null,[-0.32,-0.1,0]],
      [cyl(0.14,0.14,0.8,14),null,[0,-0.1,0]],
      [cyl(0.14,0.14,0.8,14),null,[0.32,-0.1,0]],
      ...[-0.32,0,0.32].map(x=>[cyl(0.06,0.06,0.1,10),STEEL,[x,0.35,0]])];
    case 'power': return [
      [cyl(0.17,0.2,0.62,18),null,[-0.08,0.28,0],[0,0,Math.PI/2]],
      [cyl(0.05,0.09,0.24,12),STEEL,[0.36,0.28,0],[0,0,-Math.PI/2]],
      [box(0.2,0.56,0.3),DARK,[-0.16,-0.08,0]],
      [box(0.42,0.18,0.5),null,[-0.12,-0.41,0]]];
    case 'dryer': return [
      [new THREE.SphereGeometry(0.25,18,14),null,[-0.18,0.24,0]],
      [cyl(0.2,0.14,0.44,18),null,[0.1,0.24,0],[0,0,Math.PI/2]],
      [cyl(0.19,0.19,0.07,18),DARK,[0.35,0.24,0],[0,0,Math.PI/2]],
      [cyl(0.09,0.08,0.6,12),null,[-0.16,-0.2,0],[0,0,-0.14]]];
    case 'trowel': return [
      [cyl(0.08,0.07,0.36,12),HANDLE,[0,0.32,0]],
      [cyl(0.03,0.03,0.16,8),STEEL,[0,0.1,0]],
      [new THREE.ConeGeometry(0.19,0.52,4).scale(1,-1,0.28),STEEL,[0,-0.23,0]]];
    case 'shears': return [
      [box(0.09,0.62,0.12),STEEL,[-0.06,0.19,0.04],[0,0,0.16]],
      [box(0.09,0.62,0.12),STEEL,[0.06,0.19,-0.04],[0,0,-0.16]],
      [new THREE.TorusGeometry(0.15,0.05,8,18),null,[-0.18,-0.3,0]],
      [new THREE.TorusGeometry(0.15,0.05,8,18),null,[0.18,-0.3,0]]];
    case 'blade': return [
      [box(0.17,0.4,0.2),HANDLE,[0,-0.3,0]],
      [box(0.2,0.6,0.05),STEEL,[0,0.2,0]]];
    case 'driver': return [
      [cyl(0.12,0.15,0.44,12),null,[0,-0.28,0]],
      [cyl(0.04,0.04,0.56,10),STEEL,[0,0.22,0]]];
    case 'wrench': return [
      [box(0.13,0.7,0.12),STEEL,[0,-0.05,0]],
      [new THREE.TorusGeometry(0.14,0.06,8,18,Math.PI*1.45),STEEL,[0,0.36,0],[0,0,-Math.PI*0.72]],
      [new THREE.TorusGeometry(0.1,0.05,8,18),STEEL,[0,-0.42,0]]];
    case 'box': return [
      [box(1,0.62,0.9),null,[0,-0.19,0]],
      [box(1.02,0.16,0.92),DARK,[0,0.18,0]],
      [new THREE.TorusGeometry(0.17,0.04,8,18,Math.PI),DARK,[0,0.28,0]]];
    case 'spoon': return [
      [cyl(0.05,0.06,0.62,12),HANDLE,[0,-0.19,0]],
      [new THREE.SphereGeometry(0.2,16,12).scale(1,1.1,0.4),null,[0,0.28,0]]];
    default: return null;
  }
}

/* How tall each may be drawn for its width: a roll of tape stretched to the
   height of a hammer is not a roll of tape. A hammer takes any height. */
export const TOOL_ASPECT={ roll:1, coil:1.05, jar:1.25, cells:1, power:1.1, dryer:1.1, shears:2.4, box:0.75 };

/* The colour a thing is, where its name settles it. Everything else keeps the
   palette's. */
const TRUE_COLORS=[
  [/apples?|tomato|ketchup|strawberr|hot sauce/i,0xc4473a],
  [/berries|grapes/i,0x6a4f86],
  [/lemons?|mustard|bananas?|\bcorn\b/i,0xe6c14b],
  [/carrots?|oranges?|juice/i,0xe0893c],
  [/lettuce|spinach|kale|greens|herbs|broccoli|cucumber|celery|peas/i,0x6f9a54],
  [/olive oil/i,0xa9a441],
  [/soy sauce|coffee(?! creamer)|syrup|balsamic/i,0x5a3a28],
  [/milk|creamer|yogurt|vinegar|cream/i,0xf1ede2],
  [/honey/i,0xd99a2b],
  [/water/i,0x9fc7d8],
];
export function trueColor(name){
  const hit=TRUE_COLORS.find(([re])=>re.test(String(name||'')));
  return hit?hit[1]:null;
}

/** Whether a name is a bag, which is drawn with a handle. */
export const isBag=name=>/\bbags?\b|purse|handbag|clutch|luggage|suitcase|backpack|duffel/i.test(String(name||''));
