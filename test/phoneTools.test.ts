import { needsConfirmation, ToolPermissionError } from '../src/lib/tools';
import { isPhoneNumber, phoneTools, type ContactInfo, type PhoneApi, type TextResult } from '../src/tools/phone';

// 聯絡人、傳訊息、打電話、導航工具：用假的手機測

class FakePhone implements PhoneApi {
  ok = true;
  people: ContactInfo[] = [
    { name: '媽媽', phones: [{ label: 'home', number: '02 2345 6789' }, { label: 'mobile', number: '0900-000-000' }], addresses: ['100 臺北市 中正區 重慶南路一段 122 號'] },
    { name: '阿媽', phones: [{ label: 'mobile', number: '0900 000 000' }], addresses: [] },
    { name: '王小明', phones: [], addresses: [] },
  ];
  texts: { numbers: string[]; body: string }[] = [];
  urls: string[] = [];
  textResult: TextResult = 'sent';
  allowContacts = async () => this.ok;
  findContacts = async (name: string) => this.people.filter((c) => c.name.includes(name));
  sendText = async (numbers: string[], body: string) => {
    this.texts.push({ numbers, body });
    return this.textResult;
  };
  openUrl = async (url: string) => void this.urls.push(url);
}

function tools(api = new FakePhone()) {
  const list = phoneTools(api);
  const by = (name: string) => list.find((x) => x.name === name)!;
  return { api, list, find: by('find_contact'), send: by('send_message'), call: by('phone_call'), navigate: by('navigate') };
}

test('傳訊息、打電話由 iOS 自己的畫面確認；導航沒有，要跳確認卡；找聯絡人直接做', () => {
  const { list } = tools();
  expect(list.map((x) => [x.name, needsConfirmation(x)])).toEqual([
    ['find_contact', false],
    ['send_message', false],
    ['phone_call', false],
    ['navigate', true],
  ]);
});

test('找聯絡人：回電話和地址', async () => {
  const { find } = tools();
  const out = await find.run({ name: '媽' });
  expect(out.data).toEqual({
    contacts: [
      { name: '媽媽', phones: ['home: 02 2345 6789', 'mobile: 0900-000-000'], addresses: ['100 臺北市 中正區 重慶南路一段 122 號'] },
      { name: '阿媽', phones: ['mobile: 0900 000 000'] },
    ],
  });
  expect(out.summary).toBe('找了聯絡人「媽」（2 位）');
});

test('沒給聯絡人權限：說要去設定打開', async () => {
  const api = new FakePhone();
  api.ok = false;
  await expect(tools(api).find.run({ name: '媽' })).rejects.toBeInstanceOf(ToolPermissionError);
});

test('傳訊息給名字：名字一模一樣的優先，用手機號碼', async () => {
  const { api, send } = tools();
  const out = await send.run({ to: '媽媽', text: '我要回家了' });
  expect(api.texts).toEqual([{ numbers: ['0900000000'], body: '我要回家了' }]);
  expect(out).toEqual({ data: { to: '媽媽', sent: true }, summary: '傳訊息給 媽媽' });
});

test('好幾個人符合：交回模型去問是哪一個', async () => {
  const { api, send } = tools();
  api.people.push({ name: '媽咪', phones: [{ label: '', number: '0933' }], addresses: [] });
  await expect(send.run({ to: '媽', text: 'hi' })).rejects.toThrow('Several contacts match "媽": 媽媽, 阿媽, 媽咪');
  expect(api.texts).toEqual([]);
});

test('找不到有電話的聯絡人：請模型問號碼', async () => {
  await expect(tools().call.run({ to: '王小明' })).rejects.toThrow('No contact named "王小明" with a phone number');
});

test('在「訊息」按取消：告訴模型沒有傳', async () => {
  const { api, send } = tools();
  api.textResult = 'cancelled';
  const out = await send.run({ to: '0900 000 000', text: 'hi' });
  expect(out.summary).toBe('沒有傳給 0900 000 000：在「訊息」裡取消了');
  expect(out.data).toMatchObject({ sent: false });
});

test('打電話：直接給號碼也行，網址拿掉空白', async () => {
  const { api, call } = tools();
  await call.run({ to: '(02) 2345-6789' });
  expect(api.urls).toEqual(['tel:0223456789']);
});

test('導航：打開 Apple 地圖，依交通方式', async () => {
  const { api, navigate } = tools();
  await navigate.run({ destination: '台北車站' });
  await navigate.run({ destination: '台北 101', mode: 'walking' });
  expect(api.urls).toEqual([`maps://?daddr=${encodeURIComponent('台北車站')}&dirflg=d`, `maps://?daddr=${encodeURIComponent('台北 101')}&dirflg=w`]);
});

test('isPhoneNumber', () => {
  expect(isPhoneNumber('+1 555 0100')).toBe(true);
  expect(isPhoneNumber('媽媽')).toBe(false);
  expect(isPhoneNumber('12')).toBe(false);
});
