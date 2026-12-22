import { randomUUID } from 'node:crypto';
import { open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadEnvConfig } from '@next/env';
import { z } from 'zod';
import {
  createGenRankClient,
  GenRankError,
  MAX_TARGETS,
  type GenRankClientOptions,
} from '../src/lib/genrank-client';
import { snapshotSchema, type Market } from '../src/lib/types';

const DAILY_LIMIT = 100;
const KST_OFFSET_MS = 9 * 3_600_000;
const usageSchema = z.strictObject({ date: z.iso.date(), requests: z.int().min(0).max(DAILY_LIMIT) });
const targetsSchema = z
  .array(
    z
      .strictObject({
        id: z
          .string()
          .trim()
          .regex(/^[a-zA-Z0-9_-]+$/),
        region: z.string().trim().nullish(),
        category: z.string().trim().min(1),
      })
      .refine((target) => !target.id.includes('--') || !!target.region),
  )
  .min(1)
  .max(MAX_TARGETS)
  .refine((targets) => new Set(targets.map(({ id }) => id)).size === targets.length);

function readOptional(path: string): Promise<string | null> {
  return readFile(path, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
}

async function replaceJson(path: string, value: unknown): Promise<void> {
  const tempPath = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
    await rename(tempPath, path);
  } finally {
    await unlink(tempPath).catch(() => undefined);
  }
}

async function reserveDailyRequest(path: string, now: () => number): Promise<void> {
  const existing = await readOptional(path);
  const saved = existing === null ? null : usageSchema.parse(JSON.parse(existing));
  const date = new Date(now() + KST_OFFSET_MS).toISOString().slice(0, 10);
  if (saved && saved.date > date)
    throw new GenRankError('현재 날짜가 동기화 사용 기록보다 이전입니다. 시스템 시간을 확인해 주세요.');
  const requests = saved?.date === date ? saved.requests : 0;
  if (requests >= DAILY_LIMIT)
    throw new GenRankError('KST 기준 동기화 일일 요청 한도 100건에 도달했습니다.');
  await replaceJson(path, { date, requests: requests + 1 });
}

export async function syncSnapshot(
  dataDir: string,
  key: string,
  options: Omit<GenRankClientOptions, 'reserveRequest'> = {},
): Promise<number> {
  if (!key.trim()) throw new GenRankError('.env.local에 GENRANK_API_KEY를 설정해 주세요.');
  const snapshotPath = join(dataDir, 'snapshot.json');
  const lockPath = join(dataDir, '.snapshot-sync.lock');
  const usagePath = join(dataDir, '.sync-usage.json');
  const lock = await open(lockPath, 'wx').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'EEXIST')
      throw new GenRankError('다른 스냅샷 동기화가 실행 중이거나 잠금 파일이 남아 있습니다.');
    throw error;
  });
  try {
    const snapshot = snapshotSchema.parse(JSON.parse(await readFile(snapshotPath, 'utf8')));
    const configured = await readOptional(join(dataDir, 'targets.json'));
    const targets =
      configured === null
        ? snapshot.markets
        : targetsSchema.parse(JSON.parse(configured)).map((target) => ({
            ...target,
            sourceUrl: `https://www.genrank.com/ko-kr/q/${encodeURIComponent(target.id)}`,
          }));
    if (targets.length > MAX_TARGETS) {
      throw new GenRankError(`동기화 수집 대상 질문을 1~${MAX_TARGETS}개 설정해 주세요.`);
    }

    const previousMarkets = new Map(snapshot.markets.map((market) => [market.id, market]));
    const client = createGenRankClient(key, {
      ...options,
      reserveRequest: () => reserveDailyRequest(usagePath, options.now ?? Date.now),
    });
    const markets: Market[] = [];
    for (const { id, region: label, category, sourceUrl } of targets) {
      const region = id.includes('--') && label ? label : '전국';
      const updated = await client.getMarket({ id, region, category, sourceUrl });
      const previousMarket = previousMarkets.get(id);
      if (previousMarket && updated.week < previousMarket.week) {
        throw new GenRankError('현재 스냅샷보다 오래된 측정 결과를 받았습니다.');
      }
      markets.push(updated);
    }

    const updated = snapshotSchema.parse({ markets });
    await replaceJson(snapshotPath, updated);
    return markets.length;
  } finally {
    await lock.close().catch(() => undefined);
    await unlink(lockPath).catch(() => undefined);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = process.cwd();
  loadEnvConfig(root, false, { info() {}, error() {} });
  void syncSnapshot(join(root, 'data'), process.env.GENRANK_API_KEY?.trim() ?? '')
    .then((count) => {
      console.log(`스냅샷을 갱신했습니다. 수집한 질문은 ${count}개입니다.`);
    })
    .catch((error: unknown) => {
      console.error(
        error instanceof GenRankError
          ? error.message
          : '동기화 파일을 읽거나 검증하거나 교체하지 못했습니다.',
      );
      console.error('기존 스냅샷으로 계속 사용할 수 있습니다.');
      process.exitCode = 1;
    });
}
