// A shopping list typed in one box: "Milk 60, Rice 10 x 45, Oil 5 kg 700" or one item per line. The last number is the price.
export type TextItem = { name: string; qty: string; price: string }
const UNIT = 'kgs?|g|gm|gms|grams?|l|lt|ltr|ltrs|lit(?:re|er)s?|ml|pcs?|pieces?|packs?|packets?|pkts?|dozens?|dz|box(?:es)?|bottles?|bags?|inch|in|ft|feet|m|mtr|met(?:re|er)s?|w|watts?|v|a|no|nos|sets?|pairs?|rolls?|days?'
const N = '\\d+(?:\\.\\d+)?'
const PRICE = new RegExp(`^(.*?)[\\s:=–-]*(?:₹|rs\\.?|inr)?\\s*(${N})\\s*(?:/-|₹|rs\\.?|rupees?)?$`, 'i')
const TIMES = new RegExp(`^(.*?)[\\s:=–-]*\\b(${N})\\s*(${UNIT})?\\s*[x×*@]\\s*(?:₹|rs\\.?)?$`, 'i')

export function parseItems(text: string): { items: TextItem[]; problems: string[] } {
  const items: TextItem[] = [], problems: string[] = []
  // 1,200 and 1,20,000 are numbers; every other comma ends an item
  const clean = text.replace(/(^|[^\d,])(\d{1,3}(?:,\d{2,3})*,\d{3})(?![\d,])/g, (_, a, n) => a + n.replace(/,/g, ''))
  for (const raw of clean.split(/[\n,;]+/)) {
    const line = raw.trim().replace(new RegExp(`([x×*@]\\s*(?:₹|rs\\.?)?\\s*${N})\\s*=\\s*(?:₹|rs\\.?)?\\s*${N}$`, 'i'), '$1') // "10 x 45 = 450"
    if (!line) continue
    const end = PRICE.exec(line)
    if (!end) { problems.push(`“${line}”: write the price at the end.`); continue }
    const many = TIMES.exec(end[1] + ' '.repeat(/[x×*@]$/i.test(end[1]) ? 0 : 1)) ?? TIMES.exec(line.slice(0, line.lastIndexOf(end[2])).trimEnd())
    const name = (many ? many[1] + (many[3] ? ` (${many[3]})` : '') : end[1]).trim(), price = end[2]
    if (!name || !/[^\d\s.,:;=()/₹×*@+–-]/.test(name)) { problems.push(`“${line}”: write the name of the item before the price.`); continue }
    // a number inside the name that is not "5 kg" is most likely the price of another item, or a quantity
    const inside = new RegExp(`\\S\\s+${N}(?=\\s|$)(?!\\s*(?:${UNIT})\\b)`, 'i').exec(name)
    if (inside) { problems.push(/\d$/.test(name) ? `“${line}”: write a quantity like this: 10 x 45.` : `“${line}”: put a comma or a new line between two items.`); continue }
    items.push({ name, qty: many ? many[2] : '1', price })
  }
  return { items, problems }
}
export const itemsToText = (l: TextItem[]) => l.filter(i => i.name.trim() || i.price).map(i => `${i.name.trim().replace(/[,;]+/g, ' ')} ${Number(i.qty) === 1 ? '' : `${i.qty} x `}${i.price}`.trim()).join('\n')
