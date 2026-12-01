// A trade that is not on the list yet: an admin types its name where a trade is picked, and it is
// added and picked. The list of trades is the company's own, so only an admin adds to it.

import { isAdmin } from '@punch/core';
import { useData } from '@/data/api';

/** What a picker of trades needs to let an admin add one; nothing for everyone else. */
export function useAddTrade(): { noun: string; onAdd: (name: string) => Promise<string | null> } | undefined {
  const data = useData();
  const me = data.useMe();
  if (!isAdmin(me)) return undefined;
  return { noun: 'Trade', onAdd: (name) => data.addTrade(name) };
}
