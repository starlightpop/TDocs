// 中英文混排字数统计（与 WPS / 番茄 / 飞书写作口径一致）：
// - 每个中日韩表意文字计 1 字
// - 连续的英文字母或数字串计 1 词
// - 同时统计不含空白的正文字符数与总字符数，便于长篇写作准确掌握字数
const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g
const LATIN_WORD_RE = /[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g

export function computeTextStats(text = '') {
  const value = String(text || '')
  if (!value) return { words: 0, chars: 0, nonSpaceChars: 0, readMinutes: 0 }
  const cjk = value.match(CJK_RE)?.length || 0
  const latin = value.match(LATIN_WORD_RE)?.length || 0
  const words = cjk + latin
  const chars = value.length
  const nonSpaceChars = value.replace(/\s+/g, '').length
  const readMinutes = words > 0 ? Math.max(1, Math.round(words / 450)) : 0
  return { words, chars, nonSpaceChars, readMinutes }
}
