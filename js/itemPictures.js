/* A small picture of a thing the plan names, drawn from the name.

   Saawan, 12-24, on the plan page: "we have to make it more visual rather
   than so text heavy". "Where things go" listed every shelf's contents as
   words, twice. These stand on the shelf instead, each over its own name, so
   a picture never has to be recognised to be understood and never claims to
   be the reader's own jar: it is a drawing of a jar.

   Every picture is a 64 by 64 box standing on its bottom edge. Rules run in
   order and the first match wins, so a narrower name ("frozen vegetables")
   sits above the word it contains ("vegetables"). A name no rule knows gets
   the picture of its kind (js/three/itemKinds.js, the same reading the 3D
   view uses), and a plain box when that knows nothing either. */
import { semanticItemKind } from './three/itemKinds.js';

const INK='#2f2a24';
const C={ red:'#d9604c', orange:'#eb9a4b', yellow:'#f3c94f', green:'#7fae6b', leaf:'#4f8a55', teal:'#6fb3ac', blue:'#7ba7d0', sky:'#c3dcee',
  purple:'#a78bc0', pink:'#eab0ab', brown:'#a9713f', tan:'#dfb983', cream:'#fbf1da', white:'#fffdf8', grey:'#b9bdb9', steel:'#8f9896', dark:'#59524a', amber:'#96592b' };

const P=(d,f='none')=>`<path d="${d}" fill="${f}"/>`;
const R=(x,y,w,h,r,f)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}"/>`;
const O=(x,y,r,f,ry=r)=>`<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${ry}" fill="${f}"/>`;
const at=(x,y,s,body)=>`<g transform="translate(${x} ${y}) scale(${s})">${body}</g>`;

/* Shapes that several things share, told apart by colour and label. */
const jar=(f,label=C.white)=>R(17,22,30,40,6,f)+R(19,13,26,9,2.5,C.steel)+R(17,34,30,15,0,label);
const cup=(f,lid=C.white)=>P('M17 28h30l-4 34H21z',f)+R(14,22,36,7,3,lid);
const bottle=(f,label=C.white,cap=C.dark)=>P('M27 12h10v12c0 4 7 6 7 13v21a4 4 0 0 1-4 4H24a4 4 0 0 1-4-4V37c0-7 7-9 7-13z',f)+R(26,5,12,8,2,cap)+R(20,41,24,12,0,label);
const squeeze=(f)=>P('M22 26h20l4 9v23a4 4 0 0 1-4 4H22a4 4 0 0 1-4-4V35z',f)+P('M28 26l2-13h4l2 13z',C.white)+R(18,40,28,12,0,C.white);
const slim=(f)=>P('M9 5h8v13l5 9v31a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V27l5-9z',f)+R(4,35,18,13,0,C.cream);
const soda=(f)=>P('M5 12l3-5h14l3 5v45l-3 5H8l-3-5z',f)+P('M5 13h20M5 56h20')+R(5,26,20,16,0,C.white);
const tin=(f)=>R(15,16,34,46,3,C.steel)+R(15,24,34,28,0,f)+O(32,16,17,C.grey,5);
const box=(f,label=C.white)=>R(13,8,38,54,2,f)+P('M13 17h38')+R(20,26,24,18,2,label);
const pouch=(f,label=C.white)=>P('M14 10h36l-3 8 4 40-4 4H17l-4-4 4-40z',f)+P('M17 18h30')+O(32,38,10,label);
const carton=(f=C.tan)=>R(7,24,50,38,2,f)+P('M7 24l7-10h36l7 10')+P('M27 24h10v11H27z',C.cream);
const bin=(f)=>P('M6 28h52l-5 34H11z',f)+R(4,22,56,8,3,f)+R(23,40,18,10,2,C.white);
const fold=(a,b,c)=>R(8,46,48,16,7,a)+R(10,31,44,16,7,b)+R(8,16,48,16,7,c);
const hanger='M32 14v-3a4 4 0 1 1 4-4';
const top=(f)=>P(hanger)+P('M25 14l7 4 7-4 17 9-5 12-7-3v30H20V32l-7 3-5-12z',f);
const screw=(x)=>R(x-6,14,12,7,3,C.steel)+P(`M${x-3} 21h6v35l-3 6-3-6z`,C.grey)+P(`M${x-3} 31l6 4M${x-3} 40l6 4`);

const ART={
  eggs:()=>[14,26,38,50].map(x=>O(x,33,6.5,C.cream,9)).join('')+P('M4 37h56l-4 25H8z',C.grey)+P('M20 37v8M32 37v8M44 37v8'),
  milk:()=>P('M16 26l8-14h16l8 14v36H16z',C.white)+R(23,5,18,8,1.5,C.blue)+P('M16 26h32')+P('M16 38h32v12H16z',C.blue),
  yogurt:()=>cup(C.sky,C.steel)+O(32,45,7,C.purple),
  cheese:()=>P('M5 42L42 17c9 3 15 12 16 25v20H5z',C.yellow)+P('M5 42h53')+O(20,52,4,C.orange)+O(42,53,5,C.orange)+O(38,33,3.5,C.orange),
  butter:()=>R(12,34,40,20,2,C.yellow)+P('M25 34v20M38 34v20')+R(5,54,54,8,3,C.white),
  bread:()=>P('M9 62V38C1 34 3 18 18 18h28c15 0 17 16 9 20v24z',C.tan)+P('M20 28l5 8M31 28l5 8M42 28l5 8'),
  takeout:()=>P('M9 28h46l-6 34H15z',C.white)+P('M9 28l8-10h30l8 10')+P('M18 18c0-16 28-16 28 0')+O(32,45,7,C.red),
  leftovers:()=>P('M7 32h50l-4 26a5 5 0 0 1-5 4H16a5 5 0 0 1-5-4z',C.sky)+P('M12 44c8-6 13 4 20 0s13-4 20 0l-3 14H15z',C.orange)+R(4,24,56,9,4,C.teal),
  saucecup:()=>at(2,16,.72,cup(C.red))+at(27,22,.62,cup(C.yellow)),
  hotsauce:()=>bottle(C.red,C.yellow,C.leaf),
  ketchup:()=>squeeze(C.red), mustard:()=>squeeze(C.yellow),
  creamer:()=>bottle(C.cream,C.brown,C.brown), sauce:()=>bottle(C.brown,C.cream), oil:()=>bottle(C.yellow,C.white,C.leaf),
  salsa:()=>jar(C.red), pickles:()=>jar(C.green), jam:()=>jar(C.purple), mustardjar:()=>jar(C.yellow), nutbutter:()=>jar(C.brown,C.red), jar:()=>jar(C.orange),
  beer:()=>at(4,0,1,slim(C.amber))+at(34,0,1,slim(C.amber)),
  soda:()=>at(1,0,1,soda(C.red))+at(33,0,1,soda(C.blue)),
  beercan:()=>at(1,0,1,soda(C.yellow))+at(33,0,1,soda(C.yellow)),
  seltzer:()=>at(1,0,1,soda(C.sky))+at(33,0,1,soda(C.pink)),
  water:()=>bottle(C.sky,C.blue,C.blue), wine:()=>bottle('#6b3345',C.cream,'#6b3345'), juice:()=>bottle(C.orange,C.white,C.leaf),
  shake:()=>bottle(C.white,C.brown,C.dark),
  potato:()=>O(20,50,16,'#c69a63',12)+O(46,51,14,'#b98a52',11)+O(33,35,16,'#d2a872',12)+P('M27 32h1M38 37h1M15 49h1M23 54h1M46 48h1M51 53h1'),
  carrot:()=>P('M30 26c9-5 17 2 13 11L15 61c-4 3-8 0-6-5z',C.orange)+P('M27 38l6 5M20 47l6 5')+P('M38 27c-3-8 0-15 3-22 3 6 4 10 3 16 5-6 9-8 15-8-3 7-9 14-16 18z',C.leaf),
  greens:()=>P('M32 62C8 62 3 42 11 34 5 22 19 10 27 17c4-13 20-9 20 2 12 0 15 14 7 20 5 12-6 23-22 23z',C.green)+P('M32 62V28M32 45l-11-8M32 40l11-9'),
  fruit:()=>P('M32 24c-7-7-24-5-24 14 0 15 10 25 18 24 3 0 4-1 6-1s3 1 6 1c8 1 18-9 18-24 0-19-17-21-24-14z',C.red)+P('M32 24c0-8 2-13 7-17')+P('M37 14c4-8 11-9 17-7-2 7-9 11-17 7z',C.leaf),
  onion:()=>P('M32 16c4 9 25 13 25 29 0 11-11 17-25 17S7 56 7 45c0-16 21-20 25-29z',C.pink)+P('M32 16c-6 14-8 30-3 46M32 16c6 14 8 30 3 46')+P('M32 17V5M32 10l5-6'),
  meat:()=>P('M8 38c0-15 15-23 29-20 14 2 22 12 19 24-3 13-14 13-24 16S8 55 8 38z',C.red)+P('M15 39c0-10 10-15 20-13 10 1 15 8 13 14-2 7-10 8-18 10S15 49 15 39z',C.pink)+O(27,39,5,C.cream),
  frozenmeal:()=>R(5,22,54,40,3,C.blue)+R(12,38,40,17,3,C.white)+O(32,47,11,C.orange,5)+P('M32 25v10M27.500 27.500l9 5M36.500 27.500l-9 5'),
  frozenveg:()=>pouch(C.blue)+O(28,38,4,C.green)+O(36,35,4,C.green)+O(35,43,4,C.orange),
  icecream:()=>P('M12 30h40l-5 32H17z',C.pink)+R(9,20,46,11,4,C.white)+O(32,46,8,C.white),
  ice:()=>R(8,36,24,26,4,C.sky)+R(32,38,24,24,4,C.sky)+R(20,13,24,25,4,C.white),
  snack:()=>pouch(C.orange,C.yellow), kidsnack:()=>pouch(C.teal,C.yellow), cereal:()=>box(C.yellow)+O(32,51,9,C.orange,4),
  crackers:()=>box(C.red,C.tan), pasta:()=>jar(C.yellow,C.white)+P('M23 24v9M28 24v9M33 24v9M38 24v9'),
  flour:()=>P('M13 18l5-10h28l5 10v44H13z',C.cream)+P('M13 18h38')+O(32,40,10,C.blue),
  spice:()=>at(1,17,.7,jar(C.red))+at(27,17,.7,jar(C.green)),
  coffee:()=>P('M12 24h34v28a10 10 0 0 1-10 10H22a10 10 0 0 1-10-10z',C.brown)+P('M46 30h5a8 8 0 0 1 0 18h-5')+P('M22 17c-4-5 4-6 0-12M34 17c-4-5 4-6 0-12'),
  can:()=>tin(C.red),
  plates:()=>[54,46,38,30].map(y=>P(`M4 ${y}h56c-3 6-8 8-14 8H18c-6 0-11-2-14-8z`,y%16?C.white:C.sky)).join(''),
  bowl:()=>P('M5 34h54c0 17-9 28-21 28H26C14 62 5 51 5 34z',C.teal)+P('M8 45h48'),
  glasses:()=>P('M5 22h24l-3 40H8z',C.sky)+P('M35 22h24l-3 40H38z',C.sky)+P('M6 35h22M36 35h22'),
  pot:()=>R(12,29,40,33,5,C.steel)+R(9,22,46,8,4,C.grey)+O(32,17,5,C.dark)+P('M12 38H4v7h8M52 38h8v7h-8'),
  tray:()=>R(4,42,56,20,4,C.steel)+R(10,47,44,10,2,C.grey)+P('M14 42V28h36v14',C.steel),
  utensils:()=>P('M22 38V18M42 38V18')+O(22,13,6,C.steel,8)+P('M37 6v11c0 5 10 5 10 0V6M42 6v12')+P('M15 34h34l-4 28H19z',C.cream),
  knife:()=>P('M27 40V10c0-4 11 6 11 16v14z',C.grey)+R(26,40,13,22,4,C.dark),
  wrap:()=>P('M6 38h52v24H6z',C.blue)+P('M10 38c0-18 44-18 44 0z',C.grey)+R(17,45,30,9,2,C.white),
  tubs:()=>at(0,-1,1,R(10,42,44,20,4,C.sky)+R(7,37,50,7,3,C.teal)+R(16,22,32,15,3,C.sky)+R(13,16,38,7,3,C.orange)),
  towels:()=>fold(C.teal,C.white,C.blue), blanket:()=>fold(C.purple,C.pink,C.cream), sheets:()=>fold(C.sky,C.white,C.white), clothes:()=>fold(C.blue,C.orange,C.green),
  pillow:()=>P('M8 24c14-6 34-6 48 0 5 11 5 24 0 34-14 5-34 5-48 0-5-10-5-23 0-34z',C.white)+P('M17 34c10-4 20-4 30 0'),
  paper:()=>R(12,16,40,46,3,C.white)+O(32,17,20,C.white,8)+O(32,17,6,C.tan,2.500)+P('M12 42l5 3 5-3 5 3 5-3 5 3 5-3 5 3 5-3'),
  sponge:()=>R(6,42,52,20,4,C.yellow)+R(6,34,52,11,4,C.leaf)+P('M17 53h1M29 56h1M41 52h1M50 56h1'),
  spray:()=>P('M22 26h20l6 12v20a4 4 0 0 1-4 4H20a4 4 0 0 1-4-4V38z',C.teal)+P('M26 26V9h23v8H38v9z',C.dark)+P('M26 14h-6v6')+R(16,41,32,12,0,C.white),
  detergent:()=>P('M12 24h27l13 13v21a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4z',C.orange)+R(17,10,17,14,3,C.blue)+P('M38 33l7 7v9h-7z',C.white)+O(25,43,8,C.white),
  bin:()=>bin(C.sky), basket:()=>P('M6 30h52l-6 32H12z',C.tan)+P('M8 41h48M10 52h44M22 30l2 32M42 30l-2 32')+P('M14 30c0-26 36-26 36 0'),
  box:()=>carton(), totes:()=>R(7,28,50,34,4,C.blue)+R(4,20,56,9,3,C.orange)+R(22,38,20,12,2,C.white),
  suitcase:()=>P('M24 18V7h16v11')+R(12,18,40,41,5,C.orange)+P('M22 18v41M42 18v41')+O(20,60,3,C.dark)+O(44,60,3,C.dark),
  handbag:()=>P('M20 32c0-32 24-32 24 0')+P('M9 30h46l4 28a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z',C.red)+R(26,36,12,8,3,C.yellow),
  shoes:()=>P('M4 34c8 4 13 3 18-4l18 15c9 2 19 4 19 13v2H4z',C.blue)+P('M4 55h55v7H4z',C.white)+P('M25 35l-4 5M32 40l-4 5'),
  shirt:()=>top(C.sky), jacket:()=>top(C.dark)+P('M32 18v44M25 14l7 14 7-14',C.white), kidclothes:()=>top(C.yellow),
  dress:()=>P(hanger)+P('M24 14l8 6 8-6 2 18 11 30H11l11-30z',C.pink)+P('M22 32h20'),
  pants:()=>P('M16 10h32l5 52H37l-5-34-5 34H11z',C.blue)+P('M15 18h34'),
  socks:()=>P('M16 8h17v30l14 9c7 5 3 15-6 15H29L16 48z',C.orange)+P('M16 17h17')+P('M42 47l-5 15M16 44l14 4',C.white),
  belt:()=>O(32,42,24,C.brown,20)+O(32,42,13,C.cream,10)+R(44,33,15,17,3,C.yellow),
  toolbox:()=>P('M22 28V14h20v14')+R(5,28,54,34,4,C.red)+P('M5 42h54')+R(26,37,12,10,2,C.yellow),
  hammer:()=>P('M28 24h9l2 38H26z',C.brown)+P('M10 12h34c6 0 10 4 12 10-6-3-9-2-12 3H10z',C.steel),
  drill:()=>P('M8 14h36v18H30l3 18h12v12H18l-2-30H8z',C.yellow)+P('M44 18h7v10h-7z',C.dark)+P('M51 23h10'),
  paint:()=>P('M10 22c0-22 44-22 44 0')+R(10,22,44,40,3,C.grey)+O(32,22,22,C.teal,6)+P('M17 27v14c0 4 7 4 7 0V28',C.teal),
  tape:()=>O(32,38,25,C.yellow,24)+O(32,38,11,C.cream,11)+P('M41 60h20v-9'),
  screws:()=>screw(18)+screw(44),
  battery:()=>[7,35].map(x=>R(x+6,8,10,7,2,C.steel)+R(x,14,22,48,4,C.dark)+R(x,14,22,16,4,C.orange)).join(''),
  cord:()=>O(32,38,24,C.orange,22)+O(32,38,15,C.cream,13)+P('M46 56l8 6')+R(47,8,12,12,3,C.dark)+P('M50 8V3M56 8V3M53 20c0 6-1 8-4 10'),
  lights:()=>P('M4 14c16 20 40 20 56 0')+[[11,24,C.red],[25,32,C.yellow],[40,32,C.green],[53,24,C.blue]].map(([x,y,f])=>P(`M${x-3} ${y}h6c6 8 4 19-3 21-7-2-9-13-3-21z`,f)).join(''),
  ball:()=>O(32,36,26,C.orange)+P('M32 10v52M6 36h52M14 18c10 8 10 28 0 36M50 18c-10 8-10 28 0 36'),
  garden:()=>R(27,5,10,24,5,C.leaf)+P('M32 29v7')+P('M21 36h22v10c0 8-6 13-11 16-5-3-11-8-11-16z',C.steel),
  bucket:()=>P('M12 26c0-26 40-26 40 0')+P('M9 26h46l-6 36H15z',C.blue)+P('M11 36h42'),
  game:()=>R(5,18,54,44,3,C.purple)+P('M5 50h54')+R(13,26,17,17,3,C.white)+P('M18 31h1M24 37h1')+O(44,34,7,C.yellow),
  puzzle:()=>P('M10 20h14c-5-13 17-13 12 0h16v14c13-5 13 17 0 12v16H10V46c12 4 12-16 0-12z',C.green),
  books:()=>R(8,12,14,50,2,C.red)+R(22,20,13,42,2,C.yellow)+P('M38 21l12-4 11 41-12 4z',C.blue)+P('M8 22h14M22 30h13'),
  blocks:()=>R(5,36,26,26,3,C.red)+R(33,36,26,26,3,C.blue)+R(19,10,26,26,3,C.yellow)+P('M26 30l6-14 6 14M28 26h8'),
  teddy:()=>O(18,14,7,C.brown)+O(46,14,7,C.brown)+O(32,47,18,C.brown,15)+O(32,24,17,C.tan,15)+O(32,30,7,C.cream,5)+P('M25 21h1M38 21h1M32 28v3'),
  art:()=>P('M19 34L14 10l7-5 6 5 1 24z',C.red)+P('M36 34l1-24 6-5 6 5-4 24z',C.blue)+P('M27 34V12l5-6 5 6v22z',C.yellow)+P('M12 33h40l-4 29H16z',C.white),
  papers:()=>P('M7 16h20l5 7h25v39H7z',C.tan)+P('M13 23V9h37v14',C.white)+P('M7 30h50'),
  photos:()=>R(8,12,48,50,3,C.white)+R(14,18,36,29,1,C.sky)+P('M14 47l12-15 9 10 6-6 9 11z',C.leaf)+O(41,26,4,C.yellow),
  gift:()=>R(9,32,46,30,2,C.red)+R(5,22,54,11,2,C.pink)+R(27,22,10,40,0,C.yellow)+P('M32 22C14 22 16 4 32 20 48 4 50 22 32 22z',C.yellow),
  tent:()=>P('M32 12l29 50H3z',C.orange)+P('M32 12L20 62h24z',C.dark)+P('M32 12l-5-7M32 12l5-7'),
  petfood:()=>P('M12 14l5-7h30l5 7v48H12z',C.red)+P('M12 14h40')+O(32,45,9,C.white,7)+O(21,35,3.5,C.white)+O(28,29,3.5,C.white)+O(36,29,3.5,C.white)+O(43,35,3.5,C.white),
  medicine:()=>R(16,24,32,38,4,C.orange)+R(13,12,38,12,3,C.white)+R(16,34,32,18,0,C.white)+P('M32 37v12M26 43h12'),
  firstaid:()=>P('M23 22V12h18v10')+R(6,22,52,40,5,C.white)+P('M28 30h8v8h8v8h-8v8h-8v-8h-8v-8h8z',C.red),
  makeup:()=>P('M14 32V14l12-7v25z',C.red)+R(10,32,20,30,2,C.dark)+O(47,45,12,C.pink,17)+P('M40 40c4-6 9-6 12-2'),
  skincare:()=>P('M9 12h24l-3 40H12z',C.pink)+R(13,52,16,10,2,C.white)+R(37,34,22,28,4,C.sky)+R(39,24,18,10,2,C.white),
  hairtool:()=>P('M8 10h32c19 0 19 26 0 26H8z',C.purple)+P('M8 10l-4-3v32l4-3')+P('M24 36h14l5 26H30z',C.dark)+O(39,23,6,C.white),
  iron:()=>P('M4 56c2-22 18-28 48-28l6 28z',C.blue)+P('M22 31c0-16 28-18 32-3')+P('M4 56h55v6H4z',C.steel),
  appliance:()=>P('M18 8h28l-4 30H22z',C.sky)+R(16,3,32,6,2,C.dark)+P('M18 38h28l6 24H12z',C.red)+O(32,51,5,C.white),
  helmet:()=>P('M8 46C8 6 56 6 56 46z',C.yellow)+P('M27 17v18M37 17v18')+R(3,46,58,9,4,C.orange),
};

/* Names a looser word further down reads wrongly. Each of these came from a
   real plan: a tester's "Chip bags" were drawn as handbags, "French fried
   onions" as an onion, "Honey Maid graham crackers" as a jar of jam and
   "Spice packets" as ice (it holds "ice pack"). They run first. */
const FIRST=[
  [/\bcooker\b|\bmachine\b/i,'appliance'],[/paint cans?/i,'paint'],
  [/screwdrivers?|pliers|chisels?|wrench/i,'hammer'],
  [/openers?\b|peelers?\b|graters?\b|spatulas?\b|ladles?\b|\btongs\b|whisks?\b|rolling pins?|strainers?\b|\bforks?\b|\bspoons?\b|scissors|measuring|baking tools/i,'utensils'],
  [/teacups?|teapots?|saucers?\b/i,'coffee'],[/tumblers?\b|\bcups?\b(?<!sauce cups?)(?<!noodle cups?)/i,'glasses'],
  [/fried onions?|crispy onions?|salad toppers?|(?:taco|fajita|chili|ranch) seasoning|seasoning mix|gravy mix/i,'snack'],
  [/graham|crackers?\b|cookies?\b/i,'crackers'],
  [/\bbars\b|fruit snacks?|\bcrisps\b|\bchips?\b/i,'snack'],
  [/baking (?:soda|powder)|corn ?meal|corn ?starch/i,'flour'],
  [/steamer meals?|microwave meals?/i,'frozenmeal'],
  [/syrup|\bextracts?\b/i,'sauce'],
  [/masala|curry powder|paprika|cumin|cinnamon|\bsalt\b/i,'spice'],
  [/^(?!.*(?:beer|modelo|corona|lager|\bale\b|cider|soda|\bcola\b|drink|seltzer|sparkling|water|juice|\btea\b)).*(?:canned |\((?:cans?|canned)\)|(?:crushed|diced|whole|stewed) tomato)/i,'can'],
  [/gnocchi|quinoa|couscous/i,'pasta'],
  [/hampers?\b/i,'basket'],[/chinos/i,'pants'],[/hoodies?/i,'clothes'],[/\bpolos?\b/i,'shirt'],[/trainers/i,'shoes'],
  [/floss|tooth(?:paste|brush)/i,'skincare'],[/curling|straightener/i,'hairtool'],
];
const RULES=[
  [/frozen.*(?:veg|fruit|pea|corn|berr)/i,'frozenveg'],[/ice.?cream|gelato|popsicle/i,'icecream'],[/^ice\b|\bice (?:cube|pack)/i,'ice'],[/frozen|pizza/i,'frozenmeal'],
  [/gift/i,'gift'],[/pet food|\bdog\b|cat (?:food|litter)|kibble|dental chew/i,'petfood'],
  [/sauce cup/i,'saucecup'],[/take.?out|to.?go/i,'takeout'],[/leftover|ready to eat|meal prep/i,'leftovers'],
  [/peanut|almond butter|nut butter|nutella/i,'nutbutter'],[/(?:hot|chil?li|sriracha|buffalo).*sauce|sriracha|tabasco/i,'hotsauce'],[/ketchup/i,'ketchup'],[/(?:mustard|mayo).*\bjar/i,'mustardjar'],[/mustard|mayo|squeeze|condiment/i,'mustard'],
  [/salsa|marinara|pasta sauce|tomato (?:sauce|paste)/i,'salsa'],[/pickle|pepperoncini|olives|jalape|pepper rings|relish|caper/i,'pickles'],[/jam\b|jelly|preserves|honey/i,'jam'],
  [/creamer/i,'creamer'],[/cream cheese/i,'butter'],[/cheese/i,'cheese'],[/yogurt/i,'yogurt'],[/butter\b/i,'butter'],[/\bmilk|dairy|half.and.half/i,'milk'],[/\beggs?\b/i,'eggs'],
  [/protein|shake|smoothie/i,'shake'],[/(?:beer|modelo|corona|lager|ale)\b.*\bcans?\b|\bcans? of beer/i,'beercan'],[/beer|corona|modelo|cider|\bale\b|lager/i,'beer'],[/la ?croix|seltzer|sparkling/i,'seltzer'],[/wine|champagne|liquor|vodka|whiske?y|spirits/i,'wine'],
  [/juice/i,'juice'],[/coffee|\btea\b|cocoa|mugs?\b/i,'coffee'],[/drink|soda|\bcola\b/i,'soda'],[/water bottle|bottled water|\bwater\b/i,'water'],
  [/raw meat|meat|chicken|beef|pork|\bfish\b|seafood|bacon|sausage|turkey|deli/i,'meat'],
  [/dressing/i,'sauce'],[/potato|\byams?\b/i,'potato'],[/carrot/i,'carrot'],[/onion|garlic|shallot/i,'onion'],[/leafy|lettuce|greens|salad|spinach|kale|herb|broccoli|cabbage|celery|vegetable|veggie|produce/i,'greens'],[/fruit|apple|orange|lemon|lime|berr|grape|banana|peach|avocado|tomato/i,'fruit'],
  [/\bspreads?\b/i,'jam'],[/pasta|grain|\brice\b|bean(?!ie)|lentil|dry goods|noodle|dinner ingredients/i,'pasta'],[/\bbread|bagel|tortilla|bun\b|buns\b|muffin|baked good/i,'bread'],[/breakfast|cereal|\boat|granola|pancake|waffle/i,'cereal'],[/kid.*snack/i,'kidsnack'],[/snack|chips|nuts|candy|popcorn|trail mix|jerky|packets/i,'snack'],[/cracker|cookie/i,'crackers'],
  [/canned|soup|tuna|\bcans?\b/i,'can'],[/spice|seasoning/i,'spice'],[/\boils?\b|vinegar/i,'oil'],[/sauce|dressing|syrup/i,'sauce'],
  [/baking sheet|sheet pan|\btrays?\b|baking gear/i,'tray'],[/baking|flour|sugar/i,'flour'],
  [/sharp|kni(?:fe|ves)/i,'knife'],[/plate|dishes|serving|picnic|party/i,'plates'],[/bowl/i,'bowl'],[/glasses|\bcups?\b|stemware/i,'glasses'],[/\bpots?\b|\bpans?\b|cookware|skillet/i,'pot'],
  [/utensil|cutlery|silverware|flatware|cooking tools|measuring|gadget/i,'utensils'],[/foil|wrap(?!ping)s?\b(?!.*gift)|parchment|zip/i,'wrap'],[/lids|food storage|tupperware/i,'tubs'],
  [/applianc|blender|mixer|toaster|slow cooker|air fryer|instant pot/i,'appliance'],
  [/toilet paper|paper towel|paper goods|bulk paper|tissue|napkin/i,'paper'],
  [/detergent|softener|laundry (?!basket|hamper)|specialty wash/i,'detergent'],[/sponge|brush(?!es & hair)/i,'sponge'],[/rags|towel|washcloth/i,'towels'],[/clean|spray|chemical|solvent|stain removal|bleach/i,'spray'],
  [/pillow/i,'pillow'],[/blanket|duvet|comforter|quilt/i,'blanket'],[/sheet|bedding|linen|\bsets\b/i,'sheets'],[/\biron|(?:garment|clothes) steamer|^steamer$/i,'iron'],
  [/first.?aid/i,'firstaid'],[/medicine|medication|vitamin|pills|heating pad/i,'medicine'],[/makeup|cosmetic/i,'makeup'],[/hair/i,'hairtool'],[/skincare|toiletr|lotion|shampoo|soap|daily essentials|refills/i,'skincare'],
  [/luggage|suitcase/i,'suitcase'],[/purse|handbag|^bags\b(?! of)|\b(?:gym|hand|shoulder|tote|duffel|lunch|diaper|travel|school) bags?\b|backpack/i,'handbag'],[/shoe|boot|sneaker|slipper|sandal/i,'shoes'],[/belt|scar(?:f|ves)|accessor|jewel|\bties?\b/i,'belt'],[/sock|underwear/i,'socks'],
  [/dress pants|pants|jeans|shorts|trouser/i,'pants'],[/dress-up|costume|kids?.? clothes|outgrown/i,'kidclothes'],[/dresses|skirt|gown/i,'dress'],[/coat|jacket|blazer|outerwear/i,'jacket'],[/sweater|knit|pajama|folded|workout cloth/i,'clothes'],[/shirt|blouse|\btops?\b|\btees?\b|hanging|workout|cloth/i,'shirt'],
  [/safety|helmet/i,'helmet'],[/power tool|drill|\bsaw\b/i,'drill'],[/hand tools|hammer/i,'hammer'],[/screw|fastener|nails|hardware/i,'screws'],[/tape|glue|adhesive/i,'tape'],[/batter(?:y|ies)/i,'battery'],[/cord|cable|electronic|charger/i,'cord'],
  [/office|school|craft|\bart\b|pens?\b|coloring|marker|crayon/i,'art'],[/garden|plant/i,'garden'],[/paint|varnish/i,'paint'],[/camping|tent/i,'tent'],[/sport|\bballs?\b/i,'ball'],[/tool/i,'toolbox'],[/bucket|cooler/i,'bucket'],[/lights|ornament|decor|wreath/i,'lights'],
  [/puzzle/i,'puzzle'],[/game/i,'game'],[/book/i,'books'],[/stuffed|teddy|plush/i,'teddy'],[/toy|block|small-piece/i,'blocks'],[/photo|memor/i,'photos'],[/document|paper|file|archive/i,'papers'],
  [/basket|laundry/i,'basket'],[/holiday|season|bulk|backstock|overflow|tote/i,'totes'],[/\bbins?\b|container/i,'bin'],[/\bjars?\b|canisters?\b/i,'jar'],[/bottle/i,'sauce'],
];
const BY_KIND={ bottle:'sauce', can:'can', dish:'plates', tool:'toolbox', produce:'greens', food:'snack', garment:'shirt', shoe:'shoes', linen:'towels', container:'box', 'small-item':'bin' };

/* Which picture a name gets. Exported so a test can hold the readings that
   would mislead: a wrong picture is worse than a plain box. */
export function pictureFor(name, surface){
  const text=String(name||'');
  const hit=FIRST.find(([re])=>re.test(text))||RULES.find(([re])=>re.test(text));
  return hit?hit[1]:BY_KIND[semanticItemKind(text, surface)]||'box';
}
const svg=(view, body, more='')=>`<svg class="ip" viewBox="${view}"${more} aria-hidden="true" focusable="false" stroke="${INK}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" fill="none">${body}</svg>`;
export function itemPicture(name, surface){
  return svg('0 0 64 64', ART[pictureFor(name, surface)]());
}

/* Where each drawing's top edge is, down from the top of its box, so that one
   can be stood on another without a gap. Measured from the drawings. */
const TOPS={
  3:'shirt jacket kidclothes dress cord appliance',
  4:'onion',
  5:'milk hotsauce creamer sauce oil beer water wine juice shake carrot coffee utensils garden art tent',
  6:'takeout fruit paint',
  7:'soda beercan seltzer suitcase bucket teddy petfood makeup hairtool',
  8:'cereal crackers flour handbag socks battery',
  9:'greens knife paper spray papers',
  10:'frozenveg snack kidsnack detergent pants ball puzzle blocks',
  11:'can basket',
  12:'pot hammer books photos medicine firstaid skincare',
  13:'ketchup mustard salsa pickles jam mustardjar nutbutter jar ice pasta gift',
  14:'box toolbox drill tape screws lights',
  15:'tubs',
  16:'towels blanket sheets clothes helmet',
  17:'cheese meat',
  18:'bread game iron',
  20:'icecream pillow totes',
  22:'yogurt frozenmeal glasses bin belt',
  23:'potato',
  24:'eggs leftovers',
  25:'wrap',
  26:'spice',
  28:'tray',
  30:'plates shoes',
  32:'saucecup',
  34:'butter bowl sponge',
};
const TOP=Object.fromEntries(Object.entries(TOPS).flatMap(([y,keys])=>keys.split(' ').map(k=>[k,Number(y)])));
export const topOf=key=>TOP[key];
const tall=key=>62-(TOP[key]??12);

/* Several things that stand as one: a stack from the bottom up, on a riser
   with its own thing under it, or what is in a bin. One drawing, as wide as a
   single thing (a bin half as wide again) and as tall as it needs to be.
   @param {{ names: string[], riser?: boolean, under?: string, bin?: boolean }} group */
export function groupPicture({ names, riser=false, under='', bin=false }, surface){
  if(bin){
    const inside=names.slice(0,4), step=inside.length>1?50/(inside.length-1):0;
    return svg('0 0 96 64', inside.map((n,i)=>at(inside.length>1?5+i*step*0.92:29,14,0.62,ART[pictureFor(n,surface)]())).join('')
      +`<path d="M4 32h88l-5 30H9z" fill="${C.sky}" fill-opacity=".72"/>`+R(2,26,92,8,3,C.sky)+R(36,43,24,10,2,C.white),' data-group="bin" style="aspect-ratio:96/64"');
  }
  let y=0, body='';
  if(riser){
    const low=under?pictureFor(under,surface):'', scale=low?Math.min(0.62,30/tall(low)):0;
    if(low) body+=at(32-32*scale,62-62*scale,scale,ART[low]());
    y=low?35:20;
    body+=P(`M5 ${62-y+5}V62M59 ${62-y+5}V62`)+R(2,62-y,60,5,2,C.tan);
  }
  names.forEach(n=>{ const key=pictureFor(n,surface); body+=at(0,-y,1,ART[key]()); y+=tall(key); });
  const more=Math.max(0,y+2-62);
  return svg(`0 ${-more} 64 ${64+more}`, body, ` data-group="${riser?'riser':'stack'}" style="aspect-ratio:64/${64+more}"`);
}
export const PICTURES=Object.keys(ART);
