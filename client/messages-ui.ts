import './messages-app.css';

export type MessageFilter = 'all' | 'unread' | 'friends';
export const messagesUiState: { query: string; filter: MessageFilter } = { query: '', filter: 'all' };

export interface InboxEntry { id: string; name: string; preview: string; unread: boolean; friend: boolean }

export function filterInbox<T extends InboxEntry>(entries: T[], query: string, filter: MessageFilter): T[] {
  const q = query.trim().toLowerCase();
  return entries.filter(e =>
    (filter === 'all' || (filter === 'unread' ? e.unread : e.friend)) &&
    (!q || e.name.toLowerCase().includes(q) || e.preview.toLowerCase().includes(q)));
}

/** Context-aware smart reply chips (Google RCS style), Hinglish. */
export function smartReplies(lastText: string | undefined, fromMe: boolean): string[] {
  if (!lastText || fromMe) return [];
  const t = lastText.toLowerCase();
  if (/\?|kya|kab|kahan|kaise|kyun|kitna/.test(t)) return ['Haan, bilkul 👍', 'Thoda time do, batata/batati hoon', 'Milke baat karte hain?'];
  if (/mil|meet|aao|aaja|chal|coffee|chai|khana|restaurant|ghoom/.test(t)) return ['Chalo, pakka! 🙌', 'Kitne baje?', 'Aaj busy hoon, kal?'];
  if (/sorry|maaf|galti/.test(t)) return ['Koi baat nahi 😊', 'Theek hai, bhool jao'];
  if (/thanks|shukriya|dhanyavaad/.test(t)) return ['Welcome! 😊', 'Kabhi bhi, dost'];
  if (/bye|alvida|good night|shubh ratri/.test(t)) return ['Good night 🌙', 'Kal baat karte hain'];
  if (/hi|hello|namaste|hey|kaise ho/.test(t)) return ['Main badhiya! Tum batao 😊', 'Namaste 🙏', 'Kya chal raha hai?'];
  return ['Haan 👍', 'Achha, aur batao', '😂😂'];
}
