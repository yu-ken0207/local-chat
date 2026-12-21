import { setLanguage } from '../src/i18n';
/**
 * @jest-environment node
 */
import { waitFor } from '@testing-library/react-native';
import { DEFAULT_DEVICE_MODEL, DEVICE_URL, OnDeviceClient, toLlamaMessages, visibleText, zhHant, withLanguageHint, ZH_HANT_HINT, type LlamaPartial, type LlamaResult, type LlamaRuntime, type LlamaSession } from '../src/lib/onDevice';
import { OllamaError } from '../src/lib/ollama';
import { ChatStore } from '../src/state/chatStore';
import { Repo } from '../src/store/repo';
import { FakeOllamaNet } from './helpers/fakeOllama';
import { memoryDb } from './helpers/nodeDb';

const done = (over: Partial<LlamaResult> = {}): LlamaResult => ({
  content: '',
  tokens_predicted: 3,
  tokens_evaluated: 10,
  stopped_limit: 0,
  interrupted: false,
  context_full: false,
  timings: { prompt_ms: 5, predicted_ms: 20 },
  ...over,
});

/** 假的手機執行環境：記下收到什麼，照劇本回 */
function fakeRuntime(opts: { downloaded?: boolean; reply?: (onPartial: (p: LlamaPartial) => void) => Promise<LlamaResult>; failDownload?: boolean } = {}) {
  let downloaded = opts.downloaded ?? false;
  const calls: { loads: number; releases: number; stops: number; params: any[] } = { loads: 0, releases: 0, stops: 0, params: [] };
  const runtime: LlamaRuntime = {
    async has() {
      return downloaded;
    },
    async download(m, onProgress) {
      if (opts.failDownload) throw new Error('offline');
      onProgress(m.bytes / 2, m.bytes);
      onProgress(m.bytes, m.bytes);
      downloaded = true;
    },
    async load(): Promise<LlamaSession> {
      calls.loads++;
      return {
        async completion(params, onPartial) {
          calls.params.push(params);
          return opts.reply ? opts.reply(onPartial) : done({ content: '好' });
        },
        async stop() {
          calls.stops++;
        },
        async release() {
          calls.releases++;
        },
      };
    },
  };
  return { runtime, calls };
}

describe('OnDeviceClient', () => {
  afterEach(() => setLanguage('zh-Hant'));

  it('還沒下載時沒有模型；下載好才列出來', async () => {
    const { runtime } = fakeRuntime();
    const c = new OnDeviceClient(runtime);
    expect(await c.listModels()).toEqual([]);
    const progress: number[] = [];
    await c.pull(DEFAULT_DEVICE_MODEL, (done, total) => progress.push(done / total));
    expect(progress).toEqual([0.5, 1]);
    const list = await c.listModels();
    expect(list.map((m) => m.name)).toEqual([DEFAULT_DEVICE_MODEL]);
    expect(list[0].tools).toBe(true);
    expect(list[0].think).toBeNull();
  });

  it('空間不夠就不下載，說要再清多少', async () => {
    const { runtime } = fakeRuntime();
    let downloaded = false;
    const c = new OnDeviceClient({ ...runtime, freeBytes: async () => 2_631_577_600, download: async () => { downloaded = true; } });
    const err = await c.pull(DEFAULT_DEVICE_MODEL, () => {}).catch((e) => e);
    expect(err).toBeInstanceOf(OllamaError);
    expect(err.code).toBe('no_space');
    expect(err.message).toBe('手機空間不夠：模型要 2.5 GB，目前只剩 2.6 GB。請再清出約 0.9 GB 後重試。');
    expect(downloaded).toBe(false);
  });

  it('下載前先刪掉不在清單裡的舊模型（換模型時騰出空間）', async () => {
    const { runtime } = fakeRuntime();
    const kept: string[][] = [];
    const c = new OnDeviceClient({ ...runtime, removeOthers: async (keep) => { kept.push(keep.map((m) => m.name)); } });
    await c.pull(DEFAULT_DEVICE_MODEL, () => {});
    expect(kept).toEqual([[DEFAULT_DEVICE_MODEL]]);
  });

  it('空間夠就照常下載', async () => {
    const { runtime } = fakeRuntime();
    const c = new OnDeviceClient({ ...runtime, freeBytes: async () => 10e9 });
    await c.pull(DEFAULT_DEVICE_MODEL, () => {});
    expect((await c.listModels()).length).toBe(1);
  });

  it('下載失敗會說原因', async () => {
    const c = new OnDeviceClient(fakeRuntime({ failDownload: true }).runtime);
    await expect(c.pull(DEFAULT_DEVICE_MODEL, () => {})).rejects.toThrow('下載失敗：offline');
  });

  it('串流的累積全文換成逐段的字，思考和回答分開', async () => {
    setLanguage('en'); // 中文介面會先留最後幾個字再轉繁體，分段不同
    const { runtime } = fakeRuntime({
      downloaded: true,
      reply: async (on) => {
        on({ reasoning_content: '想' });
        on({ reasoning_content: '想一下' });
        on({ reasoning_content: '想一下', content: '你' });
        on({ reasoning_content: '想一下', content: '你好' });
        return done({ content: '你好！' });
      },
    });
    const c = new OnDeviceClient(runtime);
    const deltas: unknown[] = [];
    const r = await c.chat({ model: DEFAULT_DEVICE_MODEL, messages: [{ role: 'user', content: 'hi' }] }, (d) => deltas.push(d));
    expect(deltas).toEqual([{ thinking: '想' }, { thinking: '一下' }, { content: '你' }, { content: '好' }, { content: '！' }]);
    expect(r).toMatchObject({ toolCalls: [], doneReason: 'stop', evalCount: 3, promptEvalCount: 10, evalDurationNs: 20e6 });
  });

  it('中文介面時把回答轉成繁體，串流中先留最後幾個字', async () => {
    setLanguage('zh-Hant');
    const { runtime } = fakeRuntime({
      downloaded: true,
      reply: async (on) => {
        on({ content: '有什么信' });
        on({ content: '有什么信息吗' });
        return done({ content: '有什么信息吗？' });
      },
    });
    const deltas: { content?: string }[] = [];
    await new OnDeviceClient(runtime).chat({ model: DEFAULT_DEVICE_MODEL, messages: [{ role: 'user', content: 'hi' }] }, (d) => deltas.push(d));
    expect(deltas.map((d) => d.content).join('')).toBe('有什麼資訊嗎？');
  });

  it('沒拆出回答和思考時，改用原始全文', async () => {
    setLanguage('en'); // 中文介面會先留最後幾個字再轉繁體，分段不同
    const { runtime } = fakeRuntime({
      downloaded: true,
      reply: async (on) => {
        on({ accumulated_text: '<think>想' });
        on({ accumulated_text: '<think>想</think>你好' });
        return done({ content: '', text: '<think>想</think>你好' });
      },
    });
    const deltas: unknown[] = [];
    await new OnDeviceClient(runtime).chat({ model: DEFAULT_DEVICE_MODEL, messages: [] }, (d) => deltas.push(d));
    expect(deltas).toEqual([{ content: '<think>想' }, { content: '</think>你好' }]);
  });

  it('串流沒給、最後結果才有：照樣送出回答和思考', async () => {
    const { runtime } = fakeRuntime({ downloaded: true, reply: async () => done({ content: '好', reasoning_content: '想' }) });
    const deltas: unknown[] = [];
    await new OnDeviceClient(runtime).chat({ model: DEFAULT_DEVICE_MODEL, messages: [] }, (d) => deltas.push(d));
    expect(deltas).toEqual([{ thinking: '想' }, { content: '好' }]);
  });

  it('什麼都沒產生：說出診斷數字', async () => {
    const { runtime } = fakeRuntime({ downloaded: true, reply: async () => done({ content: '', text: '', tokens_predicted: 0, stopped_eos: true }) });
    await expect(new OnDeviceClient(runtime).chat({ model: DEFAULT_DEVICE_MODEL, messages: [] }, () => {})).rejects.toThrow('這段對話太長，手機上的模型放不下了。請開一段新對話再問（tokens 0, eos, text 0）');
  });

  it('工具呼叫的參數字串解成物件；工具清單和 JSON 格式照樣送', async () => {
    const { runtime, calls } = fakeRuntime({
      downloaded: true,
      reply: async () => done({ tool_calls: [{ function: { name: 'create_event', arguments: '{"title":"牙醫"}' } }] }),
    });
    const c = new OnDeviceClient(runtime);
    const r = await c.chat({ model: DEFAULT_DEVICE_MODEL, messages: [{ role: 'user', content: 'x' }], tools: [{ type: 'function' }], format: { type: 'object' }, options: { num_predict: 50 } }, () => {});
    expect(r.toolCalls).toEqual([{ id: 'call_0', name: 'create_event', arguments: { title: '牙醫' } }]);
    expect(calls.params[0]).toMatchObject({ tools: [{ type: 'function' }], tool_choice: 'auto', n_predict: 50, response_format: { type: 'json_schema', json_schema: { schema: { type: 'object' } } } });
  });

  it('同時叫兩次：排隊做，不會同時跑（取標題和下一句不會撞在一起）', async () => {
    let running = 0;
    let most = 0;
    const { runtime } = fakeRuntime({
      downloaded: true,
      reply: async () => {
        running++;
        most = Math.max(most, running);
        await new Promise((r) => setTimeout(r, 20));
        running--;
        return done({ content: '好' });
      },
    });
    const c = new OnDeviceClient(runtime);
    const one = c.chat({ model: DEFAULT_DEVICE_MODEL, messages: [] }, () => {});
    const two = c.chat({ model: DEFAULT_DEVICE_MODEL, messages: [] }, () => {});
    await Promise.all([one, two]);
    expect(most).toBe(1);
  });

  it('前一個失敗，後面排隊的照樣做', async () => {
    let n = 0;
    const { runtime } = fakeRuntime({ downloaded: true, reply: async () => (n++ === 0 ? Promise.reject(new Error('boom')) : done({ content: '好' })) });
    const c = new OnDeviceClient(runtime);
    const one = c.chat({ model: DEFAULT_DEVICE_MODEL, messages: [] }, () => {}).catch((e) => e);
    const two = c.chat({ model: DEFAULT_DEVICE_MODEL, messages: [] }, () => {});
    expect(((await one) as Error).message).toBe('手機上的模型出錯了：boom');
    await expect(two).resolves.toMatchObject({ doneReason: 'stop' });
  });

  it('模型只載入一次；卸載會釋放', async () => {
    const { runtime, calls } = fakeRuntime({ downloaded: true });
    const c = new OnDeviceClient(runtime);
    await c.preload(DEFAULT_DEVICE_MODEL);
    await c.chat({ model: DEFAULT_DEVICE_MODEL, messages: [] }, () => {});
    expect(calls.loads).toBe(1);
    expect((await c.loaded()).map((m) => m.name)).toEqual([DEFAULT_DEVICE_MODEL]);
    await c.unload(DEFAULT_DEVICE_MODEL);
    expect(calls.releases).toBe(1);
    expect(await c.loaded()).toEqual([]);
  });

  it('按停止會叫模型停下來，回報已取消', async () => {
    const controller = new AbortController();
    const { runtime, calls } = fakeRuntime({
      downloaded: true,
      reply: async (on) => {
        on({ content: '一' });
        controller.abort();
        return done({ content: '一', interrupted: true });
      },
    });
    const c = new OnDeviceClient(runtime);
    const err = await c.chat({ model: DEFAULT_DEVICE_MODEL, messages: [] }, () => {}, controller.signal).catch((e) => e);
    expect(err).toBeInstanceOf(OllamaError);
    expect(err.kind).toBe('cancelled');
    expect(calls.stops).toBe(1);
  });

  it('沒下載的模型不能聊', async () => {
    const c = new OnDeviceClient(fakeRuntime().runtime);
    await expect(c.chat({ model: DEFAULT_DEVICE_MODEL, messages: [] }, () => {})).rejects.toThrow('這支手機上還沒有這個模型');
  });

  it('訊息換成 OpenAI 格式：工具參數變字串', () => {
    expect(
      toLlamaMessages([
        { role: 'assistant', content: '', tool_calls: [{ function: { name: 'list_events', arguments: { start: '2026-11-01' } } }] },
        { role: 'tool', content: '[]', tool_name: 'list_events', tool_call_id: 'call_0' },
        { role: 'user', content: '看', images: ['abc'] },
      ])
    ).toEqual([
      { role: 'assistant', content: '', tool_calls: [{ type: 'function', id: 'call_0', function: { name: 'list_events', arguments: '{"start":"2026-11-01"}' } }] },
      { role: 'tool', content: '[]', tool_call_id: 'call_0' },
      { role: 'user', content: '看' },
    ]);
  });
});

describe('ChatStore：在這支手機上開始', () => {
  async function setup(onDevice?: OnDeviceClient) {
    const repo = new Repo(memoryDb());
    const store = new ChatStore({ repo, client: new FakeOllamaNet().client, onDevice, wifiIp: async () => null, throttleMs: 5, autoScan: false });
    await store.init();
    return { store, repo };
  }

  it('沒有手機執行環境就不能用', async () => {
    const { store } = await setup();
    expect(store.canUseThisPhone()).toBe(false);
  });

  it('按下去：加「這支手機」、下載模型、下載好自動選好，接著就能聊', async () => {
    const { store } = await setup(new OnDeviceClient(fakeRuntime().runtime));
    expect(store.canUseThisPhone()).toBe(true);
    await store.useThisPhone();
    expect(store.getState().hosts.map((h) => h.url)).toEqual([DEVICE_URL]);
    expect(store.getState().hostStatus[DEVICE_URL]?.state).toBe('online');
    await waitFor(() => expect(store.getState().session?.model).toBe(DEFAULT_DEVICE_MODEL));
    expect(store.getState().session?.hostUrl).toBe(DEVICE_URL);
    await store.send('你好');
    await waitFor(() => expect(store.getState().messages.at(-1)?.content).toBe('好'));
  });

  it('模型已經下載過：直接選好，不再下載', async () => {
    const { store } = await setup(new OnDeviceClient(fakeRuntime({ downloaded: true }).runtime));
    await store.useThisPhone();
    expect(store.getState().session?.model).toBe(DEFAULT_DEVICE_MODEL);
    expect(store.getState().downloads[DEVICE_URL] ?? []).toEqual([]);
  });

  it('手機上的模型換過：對話不再指著舊模型，可以重新下載', async () => {
    const repo = new Repo(memoryDb());
    const first = new ChatStore({ repo, client: new FakeOllamaNet().client, onDevice: new OnDeviceClient(fakeRuntime({ downloaded: true }).runtime), wifiIp: async () => null, autoScan: false });
    await first.init();
    await first.useThisPhone();
    const s = first.getState().session!;
    await repo.updateSession(s.id, { model: 'qwen3-4b-thinking' });
    const again = new ChatStore({ repo, client: new FakeOllamaNet().client, onDevice: new OnDeviceClient(fakeRuntime().runtime), wifiIp: async () => null, autoScan: false });
    await again.init();
    await waitFor(() => expect(again.getState().session?.model).toBeNull());
    await again.useThisPhone();
    await waitFor(() => expect(again.getState().session?.model).toBe(DEFAULT_DEVICE_MODEL));
  });

  it('重開 App：這支手機還在、標成在線', async () => {
    const { runtime } = fakeRuntime({ downloaded: true });
    const repo = new Repo(memoryDb());
    const first = new ChatStore({ repo, client: new FakeOllamaNet().client, onDevice: new OnDeviceClient(runtime), wifiIp: async () => null, autoScan: false });
    await first.init();
    await first.useThisPhone();
    const again = new ChatStore({ repo, client: new FakeOllamaNet().client, onDevice: new OnDeviceClient(runtime), wifiIp: async () => null, autoScan: false });
    await again.init();
    await waitFor(() => expect(again.getState().hostStatus[DEVICE_URL]?.state).toBe('online'));
  });
});

test('visibleText hides raw tool-call markup', () => {
  expect(visibleText('<tool_call>\n{"name":"x"}')).toBe('');
  expect(visibleText('好的<tool_ca')).toBe('好的');
  expect(visibleText('好的 <tool_call>{}</tool_call>')).toBe('好的');
  expect(visibleText('a < b')).toBe('a < b');
  expect(visibleText(undefined)).toBeUndefined();
});

test('withLanguageHint asks for Traditional Chinese only in the Chinese UI', () => {
  const user = { role: 'user', content: '嗨' } as const;
  expect(withLanguageHint([user], 'en')).toEqual([user]);
  expect(withLanguageHint([user], 'zh-Hant')).toEqual([{ role: 'system', content: ZH_HANT_HINT }, user]);
  expect(withLanguageHint([{ role: 'system', content: 'S' }, user], 'zh-Hant')[0].content).toBe(`S\n\n${ZH_HANT_HINT}`);
});

test('zhHant converts Simplified to Taiwan Traditional and leaves Traditional alone', () => {
  expect(zhHant()('有什么我可以帮你的吗？软件信息')).toBe('有什麼我可以幫你的嗎？軟體資訊');
  expect(zhHant()('已為你設定明天早上九點的繳電費提醒。')).toBe('已為你設定明天早上九點的繳電費提醒。');
});
