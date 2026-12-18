import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { ChatScreen } from '../src/components/ChatScreen';
import { DEFAULT_DEVICE_MODEL, OnDeviceClient, type LlamaRuntime } from '../src/lib/onDevice';
import { ChatStore } from '../src/state/chatStore';
import { Repo } from '../src/store/repo';
import { FakeOllamaNet } from './helpers/fakeOllama';
import { memoryDb } from './helpers/nodeDb';

function runtime(): { r: LlamaRuntime; finish: () => void } {
  let downloaded = false;
  let finish = () => {};
  const r: LlamaRuntime = {
    has: async () => downloaded,
    download: (m, onProgress) =>
      new Promise<void>((resolve) => {
        onProgress(m.bytes / 4, m.bytes);
        finish = () => {
          downloaded = true;
          resolve();
        };
      }),
    load: async () => ({
      completion: async () => ({ content: '好', tokens_predicted: 1, tokens_evaluated: 1, stopped_limit: 0, interrupted: false, context_full: false, timings: { prompt_ms: 1, predicted_ms: 1 } }),
      stop: async () => {},
      release: async () => {},
    }),
  };
  return { r, finish: () => finish() };
}

async function setup(onDevice?: OnDeviceClient) {
  const store = new ChatStore({ repo: new Repo(memoryDb()), client: new FakeOllamaNet().client, onDevice, wifiIp: async () => null, throttleMs: 5, autoScan: false });
  await store.init();
  await render(<ChatScreen store={store} pickPhotos={jest.fn()} copyText={jest.fn()} />);
  return store;
}

describe('空白畫面：在這支手機上開始', () => {
  test('能在手機上跑：主要按鈕是「在這支手機上開始」，連電腦變次要', async () => {
    const rt = runtime();
    const store = await setup(new OnDeviceClient(rt.r));
    expect(screen.getByText('想用更強的模型？連接你的電腦')).toBeTruthy();
    await fireEvent.press(screen.getByText('在這支手機上開始'));
    await waitFor(() => expect(screen.getByText(/正在下載 .*（25%）/)).toBeTruthy());
    rt.finish();
    await waitFor(() => expect(store.getState().session?.model).toBe(DEFAULT_DEVICE_MODEL));
    await waitFor(() => expect(screen.getByText(/直接在下面輸入問題/)).toBeTruthy());
  });

  test('空間不夠：畫面說原因，按鈕變「重試」', async () => {
    const rt = runtime();
    await setup(new OnDeviceClient({ ...rt.r, freeBytes: async () => 1e9 }));
    await fireEvent.press(screen.getByText('在這支手機上開始'));
    await waitFor(() => expect(screen.getByText(/手機空間不夠/)).toBeTruthy());
    expect(screen.getByText('重試')).toBeTruthy();
  });

  test('不能在手機上跑（Expo Go）：維持原本的「連接你的電腦」', async () => {
    await setup();
    expect(screen.queryByText('在這支手機上開始')).toBeNull();
    expect(screen.getByText('連接你的電腦')).toBeTruthy();
  });
});
