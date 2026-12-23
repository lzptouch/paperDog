/**
 * Slash commands: /paperrec stats|fetch|digest.
 * stats 直接返回；fetch/digest 通过 followup 让当前 Agent 执行对应工具。
 */

import { createUserMessage } from '@deepseek-ai/dsh-llm'

export const COMMAND_NAME = 'paperrec'

export function registerCommands(ctx, { tracker, getConfig }) {
  return ctx.commands.register({
    name: COMMAND_NAME,
    description: 'paperDog 论文追踪：stats 查看库统计，fetch <interestId> 拉取新论文，digest 查看最新速递',
    input: { hint: 'stats | fetch [interestId] | digest [count]' },
    async handler(invocation) {
      const input = String(invocation.rawInput ?? '').trim()
      const [sub, ...rest] = input.split(/\s+/)
      const askAgent = (text) => {
        invocation.agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
        return { kind: 'success', text: '已交给当前 Agent 执行。' }
      }
      switch (sub) {
        case 'stats': {
          const config = getConfig()
          const stats = await tracker.store.stats()
          const bySource = Object.entries(stats.bySource).map(([k, v]) => `${k}: ${v}`).join('，') || '无'
          return {
            kind: 'success',
            text: `论文库共 ${stats.total} 篇（${bySource}）。画像 ${config.interests.length} 个；每日提醒：${config.dailyDigest.enabled ? `${config.dailyDigest.time} 前 ${config.dailyDigest.count} 篇` : '未启用'}。`,
          }
        }
        case 'fetch':
          return askAgent(rest[0]
            ? `请使用 paperdog_fetch 工具拉取画像 "${rest[0]}" 的新论文入库。`
            : '请使用 paperdog_fetch 工具拉取所有启用画像的新论文入库。')
        case 'digest':
          return askAgent(`请使用 paperdog_digest 工具生成最新论文速递${rest[0] ? `（${rest[0]} 篇）` : ''}。`)
        default:
          return { kind: 'error', text: `用法：/${COMMAND_NAME} stats | fetch [interestId] | digest [count]` }
      }
    },
  })
}
