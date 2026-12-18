/**
 * 手機上跑模型的實作：llama.rn 載入 GGUF、expo-file-system 下載模型檔。
 * 只在打包版（TestFlight／App Store）能用，Expo Go 裡沒有 llama.rn 的原生程式。
 */
import * as FileSystem from 'expo-file-system/legacy';
import { TurboModuleRegistry } from 'react-native';
import type { DeviceModel, LlamaRuntime, LlamaSession } from './onDevice';

const dir = () => `${FileSystem.documentDirectory}models/`;
const pathOf = (m: DeviceModel) => `${dir()}${m.name}.gguf`;

/** llama.rn 的原生模組不在（Expo Go、網頁）時回 null */
export function createLlamaRuntime(): LlamaRuntime | null {
  if (!TurboModuleRegistry.get('RNLlama')) return null;
  let llama: typeof import('llama.rn');
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    llama = require('llama.rn');
  } catch {
    return null;
  }
  if (!FileSystem.documentDirectory) return null;

  return {
    async has(m) {
      const info = await FileSystem.getInfoAsync(pathOf(m));
      return info.exists && !info.isDirectory;
    },

    async download(m, onProgress, signal) {
      await FileSystem.makeDirectoryAsync(dir(), { intermediates: true }).catch(() => {});
      // 先下載到暫存檔名，完整下載完才改名，has() 才不會把下載一半的檔案當成好的
      const part = `${pathOf(m)}.part`;
      await FileSystem.deleteAsync(part, { idempotent: true });
      const task = FileSystem.createDownloadResumable(m.url, part, {}, (p) => onProgress(p.totalBytesWritten, p.totalBytesExpectedToWrite || m.bytes));
      const cancel = () => void task.cancelAsync();
      signal?.addEventListener('abort', cancel);
      try {
        const res = await task.downloadAsync();
        if (signal?.aborted) throw new Error('cancelled');
        if (!res || res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res?.status ?? '?'}`);
        await FileSystem.moveAsync({ from: part, to: pathOf(m) });
      } catch (e) {
        await FileSystem.deleteAsync(part, { idempotent: true });
        throw e;
      } finally {
        signal?.removeEventListener('abort', cancel);
      }
    },

    freeBytes: () => FileSystem.getFreeDiskStorageAsync(),

    async removeOthers(keep) {
      const names = await FileSystem.readDirectoryAsync(dir()).catch(() => [] as string[]);
      const wanted = new Set(keep.map((m) => `${m.name}.gguf`));
      for (const f of names) if (!wanted.has(f)) await FileSystem.deleteAsync(`${dir()}${f}`, { idempotent: true });
    },

    async load(m): Promise<LlamaSession> {
      // 省記憶體：對話記憶區用 q8_0（約省一半，要 flash attention）、每批少處理一點（計算暫存比較小）
      const ctx = await llama.initLlama({
        model: pathOf(m),
        n_ctx: m.contextLength,
        n_batch: 256,
        n_gpu_layers: 99,
        use_mlock: false,
        flash_attn_type: 'auto',
        cache_type_k: 'q8_0',
        cache_type_v: 'q8_0',
      });
      return {
        async completion(params, onPartial) {
          const r = await ctx.completion({ ...params, jinja: true, reasoning_format: 'auto' } as never, (d) =>
            onPartial({ content: d.content, reasoning_content: d.reasoning_content, accumulated_text: d.accumulated_text })
          );
          return {
            content: r.content ?? '',
            text: r.text,
            reasoning_content: r.reasoning_content,
            stopped_eos: r.stopped_eos,
            stopped_word: r.stopped_word,
            tool_calls: r.tool_calls,
            tokens_predicted: r.tokens_predicted,
            tokens_evaluated: r.tokens_evaluated,
            stopped_limit: r.stopped_limit,
            interrupted: r.interrupted,
            context_full: r.context_full,
            timings: { prompt_ms: r.timings?.prompt_ms ?? 0, predicted_ms: r.timings?.predicted_ms ?? 0 },
          };
        },
        stop: () => ctx.stopCompletion(),
        release: () => ctx.release(),
      };
    },
  };
}
