import { getJson } from './http'
import type { NewsItem } from '../shared/types'

// Same feed the official launcher uses.
const FEED = 'https://launchercontent.mojang.com/v2/news.json'
const BASE = 'https://launchercontent.mojang.com'

let cache: { at: number; items: NewsItem[] } | null = null

export async function news(): Promise<NewsItem[]> {
  if (cache && Date.now() - cache.at < 15 * 60_000) return cache.items
  const j = await getJson<{ entries: Record<string, any>[] }>(FEED) // eslint-disable-line @typescript-eslint/no-explicit-any
  const items: NewsItem[] = j.entries
    .filter((e) => !e.newsType || e.newsType.includes('Java'))
    .map((e) => ({
      id: e.id, title: e.title, tag: e.tag, category: e.category, date: e.date, text: e.text,
      imageUrl: e.newsPageImage?.url ? BASE + e.newsPageImage.url : e.playPageImage?.url ? BASE + e.playPageImage.url : undefined,
      url: e.readMoreLink
    }))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 12)
  cache = { at: Date.now(), items }
  return items
}
