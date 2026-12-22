import { ToolPermissionError, type PhoneTool } from '../lib/tools';
import { t } from '../i18n';

// AI 可以叫的聯絡人、傳訊息、打電話、導航工具。實際碰 iOS 的部分在 PhoneApi 後面（手機上是 expoPhone.ts），測試換成假的。
// 傳訊息、打電話、導航都是打開 iOS 自己的畫面（訊息要按送出、電話要按撥出、地圖要按出發），
// 那個畫面就是確認，所以不再多跳一張確認卡（confirmsItself）。

export type ContactInfo = { name: string; phones: { label: string; number: string }[]; addresses: string[] };
export type TextResult = 'sent' | 'cancelled' | 'unknown';

export type PhoneApi = {
  /** 跟 iOS 要聯絡人權限（已經給過就直接回 true）；使用者拒絕回 false */
  allowContacts(): Promise<boolean>;
  /** 名字裡有這幾個字的聯絡人 */
  findContacts(name: string): Promise<ContactInfo[]>;
  /** 打開「訊息」，收件人和內容先填好；回傳使用者按了送出還是取消 */
  sendText(numbers: string[], body: string): Promise<TextResult>;
  /** 打開 tel:、maps: 這類網址 */
  openUrl(url: string): Promise<void>;
};

/** 一次最多回幾個聯絡人給模型 */
const MAX_CONTACTS = 5;

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : v === undefined ? '' : String(v).trim());

/** 看起來是電話號碼（數字、空白、+、-、括號，至少 3 個數字） */
export const isPhoneNumber = (text: string) => /^[+\d(][\d\s\-()]*$/.test(text) && (text.match(/\d/g) ?? []).length >= 3;

/** 號碼裡的空白、括號拿掉，tel: 網址才不會壞 */
const dialable = (number: string) => number.replace(/[^\d+*#,;]/g, '');

/** 手機號碼排前面（打電話、傳訊息多半是要打手機） */
const mobileFirst = (phones: ContactInfo['phones']) =>
  [...phones].sort((a, b) => Number(/mobile|iphone|手機|行動/i.test(b.label)) - Number(/mobile|iphone|手機|行動/i.test(a.label))); // i18n-ignore

export function phoneTools(api: PhoneApi): PhoneTool[] {
  const contacts = async (name: string): Promise<ContactInfo[]> => {
    if (!(await api.allowContacts())) {
      throw new ToolPermissionError(t('沒有聯絡人的權限。要讓 AI 找聯絡人，請到「設定」打開。'), 'The user has not allowed access to Contacts.');
    }
    return api.findContacts(name);
  };

  /** 「to」可能是號碼，也可能是名字：名字就去聯絡人找，找到剛好一個人才用他的號碼 */
  const resolve = async (to: string): Promise<{ name: string; number: string }> => {
    if (isPhoneNumber(to)) return { name: to, number: dialable(to) };
    const found = (await contacts(to)).filter((c) => c.phones.length > 0);
    // 名字一模一樣的優先（找「媽」會找到「媽媽」「阿媽」）
    const exact = found.filter((c) => c.name === to);
    const people = exact.length ? exact : found;
    if (people.length === 0) throw new Error(`No contact named "${to}" with a phone number. Ask the user for the number or the name as saved in Contacts.`);
    if (people.length > 1) {
      throw new Error(`Several contacts match "${to}": ${people.slice(0, MAX_CONTACTS).map((c) => c.name).join(', ')}. Ask the user which one with ask_user.`);
    }
    return { name: people[0].name, number: dialable(mobileFirst(people[0].phones)[0].number) };
  };

  const findContact: PhoneTool = {
    name: 'find_contact',
    description: "Look up a person in the user's Contacts by name. Returns their phone numbers and addresses. People often save family and friends under what they call them (媽媽, 爸爸, 老婆, 寶寶): search with exactly the word the user used before asking for a full name.", // i18n-ignore：給模型看的舉例
    inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    annotations: { readOnlyHint: true },
    get label() {
      return t('找聯絡人');
    },
    group: 'contacts',
    run: async (input) => {
      const found = await contacts(str(input.name));
      const list = found.slice(0, MAX_CONTACTS).map((c) => ({
        name: c.name,
        phones: c.phones.map((p) => (p.label ? `${p.label}: ${p.number}` : p.number)),
        ...(c.addresses.length ? { addresses: c.addresses } : {}),
      }));
      return {
        data: found.length > MAX_CONTACTS ? { contacts: list, more: found.length - MAX_CONTACTS } : { contacts: list },
        summary: t('找了聯絡人「{p0}」（{n} 位）', { p0: str(input.name), n: found.length }),
      };
    },
  };

  const sendMessage: PhoneTool = {
    name: 'send_message',
    description: 'Write a text message for the user. Opens the Messages app with the recipient and text filled in; the user taps Send. "to" is a contact name or a phone number; use the word the user called them (媽媽, 老婆) as the name.', // i18n-ignore：給模型看的舉例
    inputSchema: { type: 'object', properties: { to: { type: 'string' }, text: { type: 'string' } }, required: ['to', 'text'] },
    annotations: {},
    confirmsItself: true,
    get label() {
      return t('傳訊息');
    },
    group: 'messages',
    run: async (input) => {
      const who = await resolve(str(input.to));
      const result = await api.sendText([who.number], str(input.text));
      if (result === 'cancelled') {
        return { data: { sent: false, note: 'The user cancelled in Messages. The message was NOT sent.' }, summary: t('沒有傳給 {p0}：在「訊息」裡取消了', { p0: who.name }) };
      }
      return { data: { to: who.name, sent: result === 'sent' }, summary: t('傳訊息給 {p0}', { p0: who.name }) };
    },
  };

  const call: PhoneTool = {
    name: 'phone_call',
    description: 'Call someone. Opens the phone call screen; iOS asks the user before dialing. "to" is a contact name or a phone number; use the word the user called them (媽媽, 老婆) as the name.', // i18n-ignore：給模型看的舉例
    inputSchema: { type: 'object', properties: { to: { type: 'string' } }, required: ['to'] },
    annotations: {},
    confirmsItself: true,
    get label() {
      return t('打電話');
    },
    group: 'calls',
    run: async (input) => {
      const who = await resolve(str(input.to));
      await api.openUrl(`tel:${who.number}`);
      return { data: { to: who.name, note: 'Opened the call screen. The user decides whether to dial.' }, summary: t('打電話給 {p0}', { p0: who.name }) };
    },
  };

  const navigate: PhoneTool = {
    name: 'navigate',
    description: 'Get directions in Apple Maps to a place or address. For a person\'s home, look up their address with find_contact first. If the user says "home" and you do not know the address, ask.',
    inputSchema: {
      type: 'object',
      properties: {
        destination: { type: 'string', description: 'Place name or address' },
        mode: { type: 'string', enum: ['driving', 'walking', 'transit'] },
      },
      required: ['destination'],
    },
    annotations: {},
    // 地圖沒有 iOS 的確認畫面，一打開就切過去：先跳確認卡，使用者按了才走
    get label() {
      return t('導航');
    },
    get verb() {
      return t('打開地圖');
    },
    get fields() {
      return { destination: t('目的地') };
    },
    describe: (input) => ({ walking: t('走路去'), transit: t('搭大眾運輸去') } as Record<string, string>)[str(input.mode)] ?? t('開車去'),
    group: 'maps',
    run: async (input) => {
      const destination = str(input.destination);
      const flag = ({ walking: 'w', transit: 'r' } as Record<string, string>)[str(input.mode)] ?? 'd';
      await api.openUrl(`maps://?daddr=${encodeURIComponent(destination)}&dirflg=${flag}`);
      return { data: { destination, note: 'Opened Apple Maps with directions. The user starts the trip.' }, summary: t('打開地圖導航到「{p0}」', { p0: destination }) };
    },
  };

  return [findContact, sendMessage, call, navigate];
}
