export const TOP_CHOICES=['Sports bra','Tank top','T-shirt','Short sleeve','Long sleeve','Long sleeve + cotton long sleeve'];
export const BOTTOM_CHOICES=['Shorts','Leggings','Thermal leggings'];
const WORN_CHOICES=[...TOP_CHOICES,'Long sleeve + non-cotton long sleeve',...BOTTOM_CHOICES,
  'Wind layer','Wind / rain shell','Gloves','Buff','Warm headband','Sunscreen','Brimmed hat'];
const legacyItems=value=>[...new Set((value || '').split(',').map(item=>item.trim()).filter(Boolean))];

export function checkInOptions(run) {
  const {tier,accessories}=run.outfit;
  const selected=run.actualOutfit || run.feedback?legacyItems(run.actualOutfit):
    [tier.top,tier.bottom,tier.layer,...accessories].filter(item=>item && item!=='Long / short sleeve');
  const options=new Map();
  for(const item of [...selected,...WORN_CHOICES]) {
    const key=item.toLowerCase();
    if(!options.has(key))options.set(key,{item,checked:selected.includes(item)});
  }
  return [...options.values()];
}

export function recordedOutfit(items,previous) {
  const original=legacyItems(previous).filter((item,i,all)=>all.findIndex(other=>other.toLowerCase()===item.toLowerCase())===i);
  return previous && items.length===original.length && items.every((item,i)=>item===original[i])?previous:items.join(', ');
}

// Distinct silhouettes: sleeve cuffs, necklines and garment lengths are literal.
export function garmentKind(top) {
  if(/bra/i.test(top))return 'bra';
  if(/tank/i.test(top))return 'tank';
  if(/long/i.test(top))return 'long-sleeve';
  return 't-shirt';
}

const shapes={
  'long-sleeve':'M40 15 24 23 7 81 23 87 39 44V96H81V44L97 87 113 81 96 23 80 15H72C72 29 48 29 48 15Z',
  't-shirt':'M40 15 21 26 10 47 28 57 39 41V96H81V41L92 57 110 47 99 26 80 15H72C72 29 48 29 48 15Z',
  tank:'M42 16H50C50 40 70 40 70 16H78C78 40 80 48 85 51L81 96H39L35 51C40 48 42 40 42 16Z',
  bra:'M41 18H49L51 40C55 44 65 44 69 40L71 18H79L82 43 88 66 84 75H36L32 66 38 43Z',
  shorts:'M33 17H87L93 63 65 69 60 41 55 69 27 63Z',
  leggings:'M36 12H84L80 103H64L60 44 56 103H40Z'
};

export function garmentSvg(kind) {
  const bottom=kind==='shorts'||kind==='leggings';
  const seams=kind==='bra'?'M36 67H84':bottom?'M35 25H85M60 25V41':kind==='tank'?'M40 87H80':'M40 87H80M40 16V43M80 16V43';
  return `<svg class="${bottom?'garment-bottom':'garment-top'}" data-garment="${kind}" viewBox="0 0 120 110" fill="none" aria-hidden="true"><path d="${shapes[kind]||shapes['t-shirt']}" fill="currentColor" fill-opacity=".08" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="${seams}" stroke="currentColor" stroke-width="1.3" opacity=".4"/></svg>`;
}
