import { pointsForCondition, type BookCondition } from "@shared/points";

export type EditableBookFields = {
  title: string;
  author: string;
  category: string;
  condition: BookCondition;
};

export type BookEditOverride = EditableBookFields & { points: number };

export function toggleHiddenBook(hiddenBookIds: string[], bookId: string): string[] {
  return hiddenBookIds.includes(bookId)
    ? hiddenBookIds.filter((id) => id !== bookId)
    : [...hiddenBookIds, bookId];
}

export function isValidBookTitle(title: string): boolean {
  return title.trim().length > 0;
}

export function prepareBookEdit(fields: EditableBookFields): BookEditOverride {
  return {
    ...fields,
    title: fields.title.trim(),
    author: fields.author.trim(),
    points: pointsForCondition(fields.condition),
  };
}
