/**
 * 在這支手機上跑模型（不用電腦）：用跟 OllamaClient 一樣的介面，chatStore 不用分兩套。
 * 真正跑模型的部分（llama.rn、下載檔案）在 LlamaRuntime 裡，測試時換成假的。
 */
import { Converter } from 'opencc-js/cn2t';
import { getLanguage, t } from '../i18n';
import { OllamaError, type ChatDelta, type ChatMessage, type ChatResult, type HelperHello, type HelperInfo, type LoadedModel, type ModelInfo, type ThinkSetting } from './ollama';
import type { ToolCall } from './tools';

/** 「這支手機」當成一台主機時的位址 */
export const DEVICE_URL = 'device://this-phone';
export const isDeviceUrl = (url: string | null | undefined) => url === DEVICE_URL;

export type DeviceModel = { name: string; label: string; url: string; bytes: number; contextLength: number; vision: boolean };

/**
 * 手機上可以用的模型。不思考版：K5 題庫做完整個流程 68%（思考版 88%），
 * 但思考版在 14 Pro 上一句要等約 3 分半、一次請求就吃掉近一半上下文（2026-12-18 實測），改用不思考版。
 */
export const DEVICE_MODELS: DeviceModel[] = [
  {
    name: 'qwen3-4b-instruct',
    label: 'Qwen3 4B',
    url: 'https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/main/Qwen3-4B-Instruct-2507-Q4_K_M.gguf',
    bytes: 2_497_281_120,
    // 8192 時 14 Pro（6 GB）載入到一半被系統關掉：對話記憶區約 1.2 GB，加上模型超過 App 的記憶體上限
    contextLength: 4096,
    vision: false,
  },
];
export const DEFAULT_DEVICE_MODEL = DEVICE_MODELS[0].name;

export type LlamaMessage = {
  role: string;
  content: string;
  reasoning_content?: string;
  tool_calls?: { type: 'function'; id?: string; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
};

/** accumulated_text：沒拆成回答／思考的原始全文（拆不出來時用） */
export type LlamaPartial = { content?: string; reasoning_content?: string; accumulated_text?: string };
export type LlamaResult = {
  content: string;
  /** 原始全文（思考標記沒拆掉） */
  text?: string;
  reasoning_content?: string;
  stopped_eos?: boolean;
  stopped_word?: string;
  tool_calls?: { function: { name: string; arguments: string }; id?: string }[];
  tokens_predicted: number;
  tokens_evaluated: number;
  stopped_limit: number;
  interrupted: boolean;
  context_full: boolean;
  timings: { prompt_ms: number; predicted_ms: number };
};

export type LlamaSession = {
  completion(
    params: { messages: LlamaMessage[]; tools?: unknown[]; tool_choice?: string; response_format?: unknown; n_predict?: number; temperature?: number },
    onPartial: (p: LlamaPartial) => void
  ): Promise<LlamaResult>;
  stop(): Promise<void>;
  release(): Promise<void>;
};

/** 真正跑模型、存檔案的部分 */
export type LlamaRuntime = {
  /** 模型檔已經下載好了嗎 */
  has(model: DeviceModel): Promise<boolean>;
  download(model: DeviceModel, onProgress: (completed: number, total: number) => void, signal?: AbortSignal): Promise<void>;
  load(model: DeviceModel): Promise<LlamaSession>;
  /** 刪掉不在清單裡的舊模型檔（換模型時騰出空間） */
  removeOthers?(keep: DeviceModel[]): Promise<void>;
  /** 手機還剩多少空間（位元組）；不知道就不給 */
  freeBytes?(): Promise<number>;
};

/** 下載模型時除了模型本身，再多留這麼多空間給系統 */
export const SPACE_MARGIN_BYTES = 1_000_000_000;
const gb = (n: number) => `${(Math.max(0, n) / 1e9).toFixed(1)} GB`;

const findModel = (name: string) => DEVICE_MODELS.find((m) => m.name === name);

function modelInfo(m: DeviceModel): ModelInfo {
  return {
    name: m.name,
    vision: m.vision,
    think: null,
    contextLength: m.contextLength,
    family: 'qwen3',
    parameterSize: '4B',
    quantization: 'Q4_K_M',
    engine: '',
    engineName: '',
    canLoad: true,
    tools: true,
  };
}

/** Ollama 格式的訊息換成 llama.rn（OpenAI 格式）：工具參數要是字串、手機上的模型看不懂圖 */
export function toLlamaMessages(messages: ChatMessage[]): LlamaMessage[] {
  return messages.map((m) => {
    const out: LlamaMessage = { role: m.role, content: m.content };
    if (m.tool_calls?.length) {
      out.tool_calls = m.tool_calls.map((c, i) => ({
        type: 'function',
        id: c.id ?? `call_${i}`,
        function: { name: c.function.name, arguments: typeof c.function.arguments === 'string' ? c.function.arguments : JSON.stringify(c.function.arguments ?? {}) },
      }));
    }
    if (m.role === 'tool' && m.tool_call_id) out.tool_call_id = m.tool_call_id;
    return out;
  });
}

export class OnDeviceClient {
  private session: { name: string; s: LlamaSession } | null = null;
  private loading: Promise<LlamaSession> | null = null;
  /** 手機上的模型一次只能做一件事（同時叫會回 Context is busy）：回答、取標題、整理摘要都排隊 */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly runtime: LlamaRuntime) {}

  async helperHello(): Promise<HelperHello | null> {
    return null;
  }

  async ping(): Promise<void> {}

  async version(): Promise<{ version: string; latencyMs: number }> {
    return { version: 'on-device', latencyMs: 0 };
  }

  async helperInfo(): Promise<HelperInfo> {
    return { downloadEngines: [], hardware: null };
  }

  async listModels(): Promise<ModelInfo[]> {
    const out: ModelInfo[] = [];
    for (const m of DEVICE_MODELS) if (await this.runtime.has(m)) out.push(modelInfo(m));
    return out;
  }

  async loaded(): Promise<LoadedModel[]> {
    if (!this.session) return [];
    const m = findModel(this.session.name);
    return [{ name: this.session.name, sizeVram: m?.bytes ?? 0, contextLength: m?.contextLength ?? null, expiresAt: '' }];
  }

  async pull(model: string, onProgress: (completed: number, total: number) => void, signal?: AbortSignal): Promise<void> {
    const m = findModel(model);
    if (!m) throw new OllamaError('http', t('手機上沒有這個模型可以下載'), 'not_found', 404);
    await this.runtime.removeOthers?.(DEVICE_MODELS).catch(() => {});
    const free = await this.runtime.freeBytes?.().catch(() => null);
    if (typeof free === 'number' && free < m.bytes + SPACE_MARGIN_BYTES) {
      throw new OllamaError('http', t('手機空間不夠：模型要 {p0}，目前只剩 {p1}。請再清出約 {p2} 後重試。', { p0: gb(m.bytes), p1: gb(free), p2: gb(m.bytes + SPACE_MARGIN_BYTES - free) }), 'no_space');
    }
    try {
      await this.runtime.download(m, onProgress, signal);
    } catch (e) {
      if (signal?.aborted) throw new OllamaError('cancelled', t('已取消'));
      throw new OllamaError('network', t('下載失敗：{p0}', { p0: e instanceof Error ? e.message : String(e) }), 'device');
    }
  }

  async preload(model: string): Promise<void> {
    await this.sessionFor(model);
  }

  async unload(model: string): Promise<void> {
    if (this.session?.name !== model) return;
    const s = this.session.s;
    this.session = null;
    await s.release();
  }

  private async sessionFor(model: string): Promise<LlamaSession> {
    if (this.session?.name === model) return this.session.s;
    if (this.loading) await this.loading.catch(() => {});
    if (this.session?.name === model) return this.session.s;
    const m = findModel(model);
    if (!m || !(await this.runtime.has(m))) throw new OllamaError('http', t('這支手機上還沒有這個模型'), 'not_found', 404);
    if (this.session) await this.unload(this.session.name);
    this.loading = this.runtime.load(m);
    try {
      const s = await this.loading;
      this.session = { name: model, s };
      return s;
    } catch (e) {
      throw new OllamaError('server', t('手機載入模型失敗：{p0}', { p0: e instanceof Error ? e.message : String(e) }), 'device');
    } finally {
      this.loading = null;
    }
  }

  chat(
    params: { model: string; messages: ChatMessage[]; think?: ThinkSetting; tools?: unknown[]; format?: unknown; options?: Record<string, unknown> },
    onDelta: (delta: ChatDelta) => void,
    signal?: AbortSignal
  ): Promise<ChatResult> {
    const run = this.queue.then(() => this.chatNow(params, onDelta, signal));
    this.queue = run.catch(() => {});
    return run;
  }

  private async chatNow(
    params: { model: string; messages: ChatMessage[]; think?: ThinkSetting; tools?: unknown[]; format?: unknown; options?: Record<string, unknown> },
    onDelta: (delta: ChatDelta) => void,
    signal?: AbortSignal
  ): Promise<ChatResult> {
    if (signal?.aborted) throw new OllamaError('cancelled', t('已取消'));
    const started = Date.now();
    const s = await this.sessionFor(params.model);
    const loadMs = Date.now() - started;
    const stop = () => void s.stop();
    signal?.addEventListener('abort', stop);
    // llama.rn 的部分結果是累積到目前為止的全文，這裡換成「多了哪些字」
    let content = '';
    let thinking = '';
    const toHant = getLanguage() === 'zh-Hant' ? zhHant() : null;
    /** 把目前的全文（轉成繁體後）多出來的部分送出；串流中留最後幾個字，詞還沒打完時轉換結果可能會變 */
    const emit = (text: string, done: boolean) => {
      const full = toHant ? toHant(text) : text;
      const upTo = done ? full.length : Math.max(0, full.length - (toHant ? HANT_HOLD : 0));
      if (upTo > content.length && full.startsWith(content)) {
        onDelta({ content: full.slice(content.length, upTo) });
        content = full.slice(0, upTo);
      } else if (done && !content) {
        onDelta({ content: full });
        content = full;
      }
    };
    try {
      const opts = params.options ?? {};
      const r = await s.completion(
        {
          messages: withLanguageHint(toLlamaMessages(params.messages), getLanguage()),
          ...(params.tools?.length ? { tools: params.tools, tool_choice: 'auto' } : {}),
          ...(params.format !== undefined ? { response_format: { type: 'json_schema', json_schema: { strict: true, schema: params.format } } } : {}),
          ...(typeof opts.num_predict === 'number' ? { n_predict: opts.num_predict } : {}),
          ...(typeof opts.temperature === 'number' ? { temperature: opts.temperature } : {}),
        },
        (p) => {
          if (p.reasoning_content && p.reasoning_content.length > thinking.length && p.reasoning_content.startsWith(thinking)) {
            onDelta({ thinking: p.reasoning_content.slice(thinking.length) });
            thinking = p.reasoning_content;
          }
          // 沒拆出回答和思考時改用原始全文（<think> 混在裡面時，chatStore 會再分出來）
          const text = visibleText(p.content ?? (p.reasoning_content === undefined ? p.accumulated_text : undefined));
          if (text) emit(text, false);
        }
      );
      if (signal?.aborted || r.interrupted) throw new OllamaError('cancelled', t('已取消'));
      if (!thinking && r.reasoning_content) {
        onDelta({ thinking: r.reasoning_content });
        thinking = r.reasoning_content;
      }
      const final = visibleText(r.content || (r.reasoning_content ? '' : r.text ?? '')) ?? '';
      if (final) emit(final, true);
      if (!content && !thinking && !(r.tool_calls ?? []).length) {
        const why = [`tokens ${r.tokens_predicted}`, r.stopped_eos ? 'eos' : '', r.stopped_word ? `stop "${r.stopped_word}"` : '', r.stopped_limit ? 'limit' : '', r.context_full ? 'context full' : '', `text ${(r.text ?? '').length}`].filter(Boolean).join(', ');
        // 實測（2026-12-18）：上下文快滿時 llama.rn 不報 context full，只回 0 個字
        if (!r.tokens_predicted) throw new OllamaError('server', t('這段對話太長，手機上的模型放不下了。請開一段新對話再問（{p0}）', { p0: why }), 'device');
        throw new OllamaError('server', t('手機上的模型沒有產生回答（{p0}）', { p0: why }), 'device');
      }
      const toolCalls: ToolCall[] = (r.tool_calls ?? []).map((c, i) => ({ id: c.id || `call_${i}`, name: c.function.name, arguments: parseArgs(c.function.arguments) }));
      return {
        toolCalls,
        doneReason: r.context_full || r.stopped_limit ? 'length' : 'stop',
        evalCount: r.tokens_predicted,
        evalDurationNs: Math.round(r.timings.predicted_ms * 1e6),
        promptEvalCount: r.tokens_evaluated,
        totalDurationNs: (Date.now() - started) * 1e6,
        loadDurationNs: loadMs * 1e6,
      };
    } catch (e) {
      if (e instanceof OllamaError) throw e;
      if (signal?.aborted) throw new OllamaError('cancelled', t('已取消'));
      throw new OllamaError('server', t('手機上的模型出錯了：{p0}', { p0: e instanceof Error ? e.message : String(e) }), 'device');
    } finally {
      signal?.removeEventListener('abort', stop);
    }
  }
}

function parseArgs(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

const TOOL_TAG = '<tool_call>';
/** 模型呼叫工具時，原始文字裡的 <tool_call>…（llama.rn 另外拆成 tool_calls）不給使用者看；結尾可能是標籤開頭的字也先留著 */
export function visibleText(text: string | undefined): string | undefined {
  if (text === undefined) return undefined;
  const at = text.indexOf(TOOL_TAG);
  if (at >= 0) return text.slice(0, at).trimEnd();
  for (let n = Math.min(TOOL_TAG.length - 1, text.length); n > 0; n--) {
    if (TOOL_TAG.startsWith(text.slice(-n))) return text.slice(0, -n);
  }
  return text;
}

/** 手機上的小模型常混用簡體字（實測 2026-12-18 回「有什么」）：中文介面時在系統提示最後要求繁體 */
export const ZH_HANT_HINT = '回答中文時一律用繁體中文（台灣用語），不要用簡體字。'; // i18n-ignore
export function withLanguageHint(messages: LlamaMessage[], lang: string): LlamaMessage[] {
  if (lang !== 'zh-Hant') return messages;
  if (messages[0]?.role === 'system') return [{ ...messages[0], content: `${messages[0].content}\n\n${ZH_HANT_HINT}` }, ...messages.slice(1)];
  return [{ role: 'system', content: ZH_HANT_HINT }, ...messages];
}

/** 提示要求繁體，4B 模型還是會寫出「什么」（實測 2026-12-18）：中文介面時把回答轉成台灣繁體用語 */
const HANT_HOLD = 3;
let hantConverter: ((text: string) => string) | null = null;
export function zhHant(): (text: string) => string {
  hantConverter ??= Converter({ from: 'cn', to: 'twp' });
  return hantConverter;
}
