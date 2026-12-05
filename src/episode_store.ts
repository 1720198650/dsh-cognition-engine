/**
 * src/episode_store.ts — 跨会话经验台账的存储层（E1-2）
 *
 * ## 形态：只追加事件日志 + 确定性重放
 *
 * 不存「当前状态」，只存「发生了什么」；当前状态 = 重放事件。
 * 对齐项目既有结论（`docs/research-event-sourcing.md`：**值得，但只用在少数几条线上**），
 * 以及 `sediment.ts` 的只追加哈希链做法。
 *
 * ## 出处（外部）
 *
 * - **BPMA（Vidrih 2026, Zenodo 21654959）**：
 *   `they treat memory as a mutable cache of extracted facts, so provenance is destroyed at
 *    write time and history is destroyed at update time` → 它主张
 *   `a canonical, append-only event record from which every ... is a projection`。
 *   这跟我们「rawId/verbatim 不能回写」是同一条纪律。
 * - **The Log is the Agent（arXiv:2605.21997）**：`The append-only event log is the source of
 *   truth; the working graph is a deterministic projection of that log` + 可 replay/可 fork。
 * - **Memvid**：append-only immutable frames + WAL，修正靠 append 新帧 supersede 旧帧。
 *
 * ## 一条必须守住的纪律：重放不许调 LLM
 *
 * arXiv:2605.20173（Runtime Architecture Patterns）点名了一个 failure mode——**replay divergence**：
 * `LLM-based consumers reading the log are not deterministic ... the same input event can produce
 *  different downstream events on replay`。
 *
 * 所以这里的事件里**存的是已经定好的 Episode 数据**，重放只是把它读回来、应用纯函数增量，
 * **绝不重跑模型**。这样重放是确定性的，不会漂。
 *
 * 零依赖：只用 node:fs / node:path。
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  advanceLifecycle,
  createEpisode,
  pickEvictions,
  recordReuse,
  type Episode,
  type EpisodeLifecycle,
  EPISODE_MAX_ACTIVE,
} from './episode.ts';

/** 一条事件。只追加，不修改历史行。 */
export type EpisodeEvent =
  | { op: 'create'; at: number; episode: Episode }
  | { op: 'reuse'; at: number; id: string; good: boolean }
  | { op: 'lifecycle'; at: number; id: string; lifecycle: EpisodeLifecycle };

export interface EpisodeStoreOptions {
  filePath: string;
  now?: () => number;
  /** 经验池上限，默认 EPISODE_MAX_ACTIVE。 */
  cap?: number;
}

export class EpisodeStore {
  readonly filePath: string;
  private readonly clock: () => number;
  private readonly cap: number;
  /** 重放出来的当前状态。 */
  private episodes = new Map<string, Episode>();
  /** 落盘失败的计数（面板可显示）。 */
  private writeErrors = 0;
  private loaded = false;

  constructor(options: EpisodeStoreOptions) {
    this.filePath = options.filePath;
    this.clock = options.now ?? Date.now;
    this.cap = Math.max(1, options.cap ?? EPISODE_MAX_ACTIVE);
  }

  /** 从文件重放（幂等：重复调用结果一致）。解析不了的行跳过并计数，不阻断。 */
  load(): number {
    this.episodes.clear();
    let bad = 0;
    if (existsSync(this.filePath)) {
      let raw = '';
      try {
        raw = readFileSync(this.filePath, 'utf8').replace(/^\uFEFF/, '');
      } catch {
        raw = '';
      }
      for (const line of raw.split('\n')) {
        const trimmed = line.trim();
        if (trimmed.length === 0) continue;
        let event: unknown;
        try {
          event = JSON.parse(trimmed);
        } catch {
          bad += 1;
          continue;
        }
        this.applyEvent(event as EpisodeEvent);
      }
    }
    this.loaded = true;
    return bad;
  }

  /** 应用一条事件（纯内存，供 load 与运行时共用）。 */
  private applyEvent(event: EpisodeEvent): void {
    if (event === null || typeof event !== 'object') return;
    if (event.op === 'create' && event.episode !== undefined) {
      this.episodes.set(event.episode.id, event.episode);
      return;
    }
    if (event.op === 'reuse') {
      const cur = this.episodes.get(event.id);
      if (cur !== undefined) this.episodes.set(event.id, recordReuse(cur, event.good === true, event.at));
      return;
    }
    if (event.op === 'lifecycle') {
      const cur = this.episodes.get(event.id);
      if (cur !== undefined) this.episodes.set(event.id, { ...cur, lifecycle: event.lifecycle, updatedAt: event.at });
      return;
    }
  }

  /** 追加一条事件并立即应用到内存（append 是持久的，不需要额外 flush）。 */
  private append(event: EpisodeEvent): void {
    this.applyEvent(event);
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      appendFileSync(this.filePath, `${JSON.stringify(event)}\n`, 'utf8');
    } catch {
      this.writeErrors += 1;
    }
  }

  /** 新建一条经验。 */
  create(input: Parameters<typeof createEpisode>[0]): Episode {
    if (!this.loaded) this.load();
    const episode = createEpisode(input);
    this.append({ op: 'create', at: episode.createdAt, episode });
    return episode;
  }

  /** 记一次复用（good=true 成功 / false 失败）。不存在返回 false。 */
  recordReuse(id: string, good: boolean): boolean {
    if (!this.loaded) this.load();
    if (!this.episodes.has(id)) return false;
    this.append({ op: 'reuse', at: this.clock(), id, good });
    return true;
  }

  /** 推进生命周期（候选→生效→过期→剪枝）。 */
  advance(id: string): Episode['lifecycle'] | undefined {
    if (!this.loaded) this.load();
    const cur = this.episodes.get(id);
    if (cur === undefined) return undefined;
    const next = advanceLifecycle(cur, this.clock());
    if (next.lifecycle !== cur.lifecycle) {
      this.append({ op: 'lifecycle', at: this.clock(), id, lifecycle: next.lifecycle });
    }
    return next.lifecycle;
  }

  /** 全量巡检：推进所有条目生命周期，并对超上限的做淘汰（标记 pruned，不删）。 */
  sweep(): { pruned: string[] } {
    if (!this.loaded) this.load();
    const now = this.clock();
    const pruned: string[] = [];
    for (const ep of this.episodes.values()) {
      const next = advanceLifecycle(ep, now);
      if (next.lifecycle !== ep.lifecycle) {
        this.append({ op: 'lifecycle', at: now, id: ep.id, lifecycle: next.lifecycle });
        if (next.lifecycle === 'pruned') pruned.push(ep.id);
      }
    }
    // 超上限：淘汰最弱的（排除已 pruned）
    const alive = [...this.episodes.values()].filter((e) => e.lifecycle === 'active' || e.lifecycle === 'candidate');
    for (const id of pickEvictions(alive, now, this.cap)) {
      this.append({ op: 'lifecycle', at: now, id, lifecycle: 'pruned' });
      pruned.push(id);
    }
    return { pruned };
  }

  /** 直接收录一条已构造好的 Episode（采集路径用，绕过 createEpisode 的默认推断）。 */
  ingest(episode: Episode): void {
    if (!this.loaded) this.load();
    this.append({ op: 'create', at: episode.createdAt, episode });
  }

  get(id: string): Episode | undefined {
    if (!this.loaded) this.load();
    return this.episodes.get(id);
  }

  /** 全部（含已剪枝，用于历史查询）。 */
  all(): Episode[] {
    if (!this.loaded) this.load();
    return [...this.episodes.values()];
  }

  /** 当前可用的（active + candidate），按权重降序。 */
  active(): Episode[] {
    if (!this.loaded) this.load();
    return [...this.episodes.values()].filter((e) => e.lifecycle === 'active' || e.lifecycle === 'candidate');
  }

  stats(): { total: number; active: number; candidate: number; stale: number; pruned: number; writeErrors: number } {
    if (!this.loaded) this.load();
    const all = [...this.episodes.values()];
    return {
      total: all.length,
      active: all.filter((e) => e.lifecycle === 'active').length,
      candidate: all.filter((e) => e.lifecycle === 'candidate').length,
      stale: all.filter((e) => e.lifecycle === 'stale').length,
      pruned: all.filter((e) => e.lifecycle === 'pruned').length,
      writeErrors: this.writeErrors,
    };
  }
}
