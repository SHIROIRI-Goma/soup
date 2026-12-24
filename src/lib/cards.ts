export type Card = {
  title: string
  body: string
  created: string
  updated: string
  pinned?: boolean
}

/** コードブロック/インラインコードを除いた本文（リンク抽出用） */
function stripCode(s: string): string {
  return s.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '')
}

/** ハッシュタグに使える文字（文字・数字・結合記号・_ -）。空白と句読点でタグは終わる */
export const TAG_CHARS = '[\\p{L}\\p{N}\\p{M}_-]'
/** `#タグ` の直前に置ける文字: 行頭・空白・開き括弧・和文の句読点など（URL の #fragment や C# を拾わない） */
export const TAG_BEFORE = '(^|[\\s、。，．,.!?！？（(）)「」『』【】:：;；])'
/** 囲み形式 `#タグ#`: 空白のない和文の途中でも、語句の範囲を明示できる */
export const TAG_ENCLOSED = `#(${TAG_CHARS}+)#`

/** 本文が参照しているカード名。[[リンク]] と #タグ はどちらも同じ「リンク」として扱う */
export function extractLinks(body: string): string[] {
  const text = stripCode(body)
  const out = new Set<string>()
  for (const m of text.matchAll(/\[\[([^\]\n]+)\]\]/g)) {
    const t = m[1].split('|')[0].trim().normalize('NFC')
    if (t) out.add(t)
  }
  // 先に囲み形式 #タグ# を拾い、残りから #タグ を拾う
  const rest = text.replace(new RegExp(TAG_ENCLOSED, 'gu'), (_, t: string) => {
    out.add(t.normalize('NFC'))
    return ' '
  })
  for (const m of rest.matchAll(new RegExp(`${TAG_BEFORE}#(${TAG_CHARS}+)`, 'gmu'))) {
    out.add(m[2].normalize('NFC'))
  }
  return [...out]
}

/**
 * 本文の中の、カード名 `from` への参照（[[from]] [[from|表示名]] #from #from#）を `to` に書き換える。
 * コードブロックとインラインコードの中は触らない。`to` がタグに使えない文字を含むなら、#タグは [[to]] にする。
 */
export function renameRefs(body: string, from: string, to: string): string {
  const f = from.normalize('NFC')
  const tagSafe = new RegExp(`^${TAG_CHARS}+$`, 'u').test(to)
  const asTag = (enclosed: boolean) => (tagSafe ? (enclosed ? `#${to}#` : `#${to}`) : `[[${to}]]`)
  const fix = (text: string) => {
    let out = text.replace(/\[\[([^\]\n]+)\]\]/g, (all, inner: string) => {
      const i = inner.indexOf('|')
      const name = i < 0 ? inner : inner.slice(0, i)
      if (name.trim().normalize('NFC') !== f) return all
      return `[[${to}${i < 0 ? '' : inner.slice(i)}]]`
    })
    // 囲み形式 #タグ# を先に退避して、残りの #タグ と混ざらないようにする
    const kept: string[] = []
    out = out.replace(new RegExp(TAG_ENCLOSED, 'gu'), (all, t: string) => {
      kept.push(t.normalize('NFC') === f ? asTag(true) : all)
      return `\uE000${kept.length - 1}\uE001`
    })
    out = out.replace(new RegExp(`${TAG_BEFORE}#(${TAG_CHARS}+)`, 'gmu'), (all, pre: string, t: string) =>
      t.normalize('NFC') === f ? pre + asTag(false) : all,
    )
    return out.replace(/\uE000(\d+)\uE001/g, (_, i: string) => kept[Number(i)])
  }
  // 奇数番目がコード（フェンスとインライン）
  return body
    .split(/(```[\s\S]*?```|`[^`\n]*`)/)
    .map((seg, i) => (i % 2 ? seg : fix(seg)))
    .join('')
}

export type Graph = {
  /** カード名 → そのカードを参照しているカード。まだ存在しないカード名（タグなど）も含む */
  backlinks: Map<string, string[]>
}

export function buildGraph(cards: Card[]): Graph {
  const backlinks = new Map<string, string[]>()
  for (const c of cards) {
    for (const t of extractLinks(c.body)) {
      if (t === c.title) continue
      const list = backlinks.get(t) ?? []
      list.push(c.title)
      backlinks.set(t, list)
    }
  }
  return { backlinks }
}

export function preview(body: string, max = 140): string {
  const text = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/gm, ' ')
    .replace(/^\s*\|(.*)\|\s*$/gm, (_, row: string) => row.split('|').map(c => c.trim()).join(' · '))
    .replace(/^\s*(?:[-*+]|\d+\.)\s+\[[ xX]\]\s+/gm, '')
    .replace(/\[\[([^\]|\n]+)\|([^\]\n]+)\]\]/g, '$2')
    .replace(/\[\[([^\]\n]+)\]\]/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > max ? text.slice(0, max) + '…' : text
}

/** タイトルとして使えるか。問題があればメッセージを返す */
export function validateTitle(title: string): string | null {
  const t = title.trim()
  if (!t) return 'Enter a title'
  if (/[\\/:*?"<>|\[\]#]/.test(t)) return 'Title contains a forbidden character: \\ / : * ? " < > | [ ] #'
  if (t.startsWith('.')) return 'Title cannot start with a dot'
  if (t.length > 100) return 'Title is too long (max 100 characters)'
  return null
}

export function fmtDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`
}
