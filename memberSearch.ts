export type SearchableMember = {
  id: string;
  name: string | null;
  email: string | null;
};

export function filterMembersByQuery<T extends SearchableMember>(
  members: T[],
  rawQuery: string,
  pinnedId?: string,
): T[] {
  const query = rawQuery.trim().toLocaleLowerCase();
  if (!query) return members;

  return members.filter((member) =>
    member.id === pinnedId || [member.name, member.email, member.id].some((value) =>
      value?.toLocaleLowerCase().includes(query),
    ),
  );
}
