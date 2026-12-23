/**
 * paperDog plugin config schema (schemastery dialect, validated by the Loader).
 * Pure normalization of the validated value happens in `config.js`.
 */

import z from '@deepseek-ai/schemastery'

export const Config = z.object({
  storageDir: z.string().default('./papers')
    .description('论文库目录。相对路径基于当前工作区解析。'),

  interests: z.array(z.object({
    id: z.string().default(''),
    name: z.string().default(''),
    enabled: z.boolean().default(true),
    keywords: z.array(z.string()).default([]),
    authors: z.array(z.string()).default([]),
    categories: z.array(z.string()).default([]),
    dateFrom: z.string().default(''),
    dateTo: z.string().default(''),
    sources: z.array(z.string()).default([]),
  })).default([]).description('追踪画像列表。'),

  dailyDigest: z.object({
    enabled: z.boolean().default(false),
    count: z.number().default(5),
    time: z.string().default('08:30'),
    timezone: z.string().default('Asia/Shanghai'),
  }).default({}).description('每日论文速递设置。'),

  fetch: z.object({
    batchSize: z.number().default(20),
    maxPerRun: z.number().default(100),
    requestIntervalMs: z.number().default(3000),
  }).default({}).description('抓取节流与上限。'),
})
