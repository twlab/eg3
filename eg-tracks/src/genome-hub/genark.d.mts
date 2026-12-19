export function isGenArkId(id: unknown): id is string;
export function genArkBase(id: string): string;
export function readGenArkAssembly(
  read: (id: string, sizes?: boolean) => Promise<string>,
  id: string,
  label?: string,
): Promise<{ data: unknown }>;
