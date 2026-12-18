export type ClassValue = string | number | boolean | null | undefined | ClassValue[];

function flatten(inputs: ClassValue[]): string[] {
  const out: string[] = [];
  for (const item of inputs) {
    if (!item) continue;
    if (typeof item === 'string' || typeof item === 'number') {
      out.push(String(item));
    } else if (Array.isArray(item)) {
      out.push(...flatten(item));
    }
  }
  return out;
}

export function cn(...inputs: ClassValue[]): string {
  return flatten(inputs).join(' ').replace(/\s+/g, ' ').trim();
}
