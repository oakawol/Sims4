import type { Relationship } from './types';

export const CONTACT_TRUST = 50;
export const CONTACT_DISTANCE = 4;
export const CONTACT_CONVERSATIONS = 4;
export const CONVERSATION_INTERVAL = 15;

export function conversationCount(relationship?: Relationship): number {
  // Older saves can contain established friendships without conversation counters.
  const established = relationship && ['friend', 'friends', 'dating', 'married'].includes(relationship.status);
  return relationship?.conversations ?? (established ? CONTACT_CONVERSATIONS : 0);
}

export function contactReadiness(relationship?: Relationship, hasContact = false): { ready: boolean; reason: string } {
  if (hasContact) return { ready: true, reason: 'You have already exchanged numbers.' };
  const conversations = conversationCount(relationship);
  if (conversations < CONTACT_CONVERSATIONS) return { ready: false, reason: 'Let’s get to know each other first. Have a few friendly conversations over time before asking for my number.' };
  if ((relationship?.trust ?? 35) < CONTACT_TRUST) return { ready: false, reason: 'I’d like to build more trust before sharing my number. Keep getting to know me and respect my boundaries.' };
  return { ready: true, reason: 'You know each other well enough to ask for a number in person.' };
}

export function isNumberRequest(text: string) {
  return /\b(number|contact|phone|whatsapp|digits)\b/i.test(text);
}
