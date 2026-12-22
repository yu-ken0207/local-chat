import * as Contacts from 'expo-contacts/legacy';
import * as SMS from 'expo-sms';
import { Linking } from 'react-native';

import type { PhoneApi } from './phone';

// 手機上真的碰 iOS 聯絡人、訊息、電話、地圖的部分。跟行事曆一樣用 legacy API（Expo Go 裡也能用）。

const address = (a: Contacts.Address) => [a.postalCode, a.region, a.city, a.street].filter(Boolean).join(' ') || a.label;

export function expoPhoneApi(): PhoneApi {
  return {
    allowContacts: async () => {
      const now = await Contacts.getPermissionsAsync();
      if (now.granted) return true;
      if (!now.canAskAgain) return false;
      return (await Contacts.requestPermissionsAsync()).granted;
    },
    findContacts: async (name) =>
      (await Contacts.getContactsAsync({ name, pageSize: 20, fields: [Contacts.Fields.Name, Contacts.Fields.PhoneNumbers, Contacts.Fields.Addresses] })).data.map((c) => ({
        name: c.name,
        phones: (c.phoneNumbers ?? []).filter((p) => p.number).map((p) => ({ label: p.label ?? '', number: p.number! })),
        addresses: (c.addresses ?? []).map(address).filter(Boolean),
      })),
    sendText: async (numbers, body) => {
      if (!(await SMS.isAvailableAsync())) throw new Error('This device cannot send text messages.');
      return (await SMS.sendSMSAsync(numbers, body)).result;
    },
    openUrl: (url) => Linking.openURL(url),
  };
}
