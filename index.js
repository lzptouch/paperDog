/**
 * paperDog — DeepSeek Harness 论文追踪插件（Host half）。
 *
 * 功能：多维度追踪画像（关键词/作者/领域/时间范围）× 多论文源（arXiv、
 * OpenAlex）一次性拉取入库；本地 Markdown + JSONL 论文库；每日速递通过
 * DSH schedule 服务投递；Agent 工具与 /paperrec 命令；设置页见 client.js。
 */

import { isAbsolute, join, resolve } from 'node:path'
import { normalizeConfig } from './src/config.js'
import { createArxivAdapter } from './src/adapters/arxiv.js'
import { createOpenAlexAdapter } from './src/adapters/openalex.js'
import { PaperStore } from './src/store.js'
import { Tracker } from './src/tracker.js'
import { syncDigestSchedule } from './src/digest.js'
import { registerTools } from './src/tools.js'
import { registerCommands } from './src/commands.js'
import { createApiRoute, createFetchRoute } from './src/api.js'

export { Config } from './src/config-schema.js'

export const inject = ['tools', 'commands', 'configEditor', 'timer']

export function apply(ctx, config) {
  const { config: normalized, warnings } = normalizeConfig(config)
  for (const w of warnings) ctx.logger?.warn?.(`[paperdog] ${w}`)

  // Config edits restart the plugin (configEditor writes the profile row), so
  // the captured value is refreshed on each activation; the mutable holder
  // also covers pre-restart reads from the settings UI.
  let live = normalized
  const getConfig = () => live

  const resolveDir = (dir) => (isAbsolute(dir) ? dir : resolve(baseDir(), dir))
  let workspaceBase = process.cwd()
  const baseDir = () => workspaceBase

  const store = new PaperStore(resolveDir(live.storageDir))
  const adapters = [
    createArxivAdapter({ requestIntervalMs: live.fetch.requestIntervalMs }),
    createOpenAlexAdapter({}),
  ]
  const tracker = new Tracker({ store, adapters, requestIntervalMs: live.fetch.requestIntervalMs })

  /** Persist a full config draft through the config editor (restarts us). */
  const saveConfig = async (draft) => {
    const merged = { ...live, ...draft }
    const { config: next } = normalizeConfig(merged)
    live = next
    const entry = ctx.fiber?.entry
    const editor = ctx.get?.('configEditor')
    if (entry === undefined || editor === undefined) {
      throw new Error('Configuration cannot be saved in this profile')
    }
    await editor.edit(entry, (current) => {
      const raw = { ...(current ?? {}) }
      if (draft.storageDir !== undefined) raw.storageDir = next.storageDir
      if (draft.interests !== undefined) raw.interests = next.interests
      if (draft.dailyDigest !== undefined) raw.dailyDigest = next.dailyDigest
      if (draft.fetch !== undefined) raw.fetch = next.fetch
      return raw
    })
    await syncSchedule()
    return next
  }

  const runFetch = async ({ interestId, maxResults } = {}) => {
    const cfg = getConfig()
    if (interestId) {
      const interest = cfg.interests.find(i => i.id === interestId)
      if (!interest) throw new Error(`未知画像 "${interestId}"`)
      return tracker.fetchInterest(interest, {
        maxResults: Math.min(Number(maxResults) || cfg.fetch.batchSize, 200),
        maxPerRun: cfg.fetch.maxPerRun,
      })
    }
    return tracker.runAll(cfg)
  }

  // --- Registrations (each tied to this plugin's lifetime) -----------------

  for (const dispose of registerTools(ctx, { tracker, getConfig, saveConfig })) {
    ctx.effect(dispose)
  }
  ctx.effect(registerCommands(ctx, { tracker, getConfig }))

  ctx.inject(['workingDirectory'], ({ workingDirectory }) => {
    if (typeof workingDirectory.defaultDirectory === 'string') {
      workspaceBase = workingDirectory.defaultDirectory
      // Re-point the store if the base changed before first use.
      store.dir = resolveDir(live.storageDir)
      store.indexPath = join(store.dir, 'index.jsonl')
      store.stateDir = join(store.dir, 'state')
      store.libraryDir = join(store.dir, 'library')
      store.seenPath = join(store.stateDir, 'seen.json')
      store.lastRunPath = join(store.stateDir, 'lastRun.json')
    }
  })

  ctx.inject(['webServer'], ({ webServer }) => {
    ctx.effect(() => webServer.register(createApiRoute({ getConfig, saveConfig, runFetch })))
    ctx.effect(() => webServer.register(createFetchRoute({ runFetch })))
  })

  // Optional services: the plugin stays useful without them.
  let scheduleService
  ctx.inject(['schedule'], ({ schedule }) => { scheduleService = schedule })
  const syncSchedule = () => {
    if (!scheduleService) return Promise.resolve()
    return syncDigestSchedule(scheduleService, getConfig()).catch((error) => {
      ctx.logger?.warn?.(`[paperdog] digest schedule sync failed: ${error?.message ?? error}`)
    })
  }
  syncSchedule()
}
