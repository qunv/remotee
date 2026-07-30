export type CommandPaletteKind = 'command' | 'container' | 'file' | 'member' | 'conversation' | 'audit';
export type CommandPaletteIcon = 'command' | 'refresh' | 'theme' | 'container' | 'start' | 'stop' | 'restart' | 'file' | 'folder' | 'share' | 'member' | 'conversation' | 'audit';

export interface CommandPaletteResult {
  id: string;
  kind: CommandPaletteKind;
  title: string;
  subtitle: string;
  icon: CommandPaletteIcon;
  relevance: number;
  confirm?: string;
  action: () => unknown | Promise<unknown>;
}

export interface CommandPaletteCopy {
  title: string;
  placeholder: string;
  closeAriaLabel: string;
  chooseLabel: string;
  openLabel: string;
  closeLabel: string;
  searching: string;
  empty: string;
  hint: string;
  confirmTitle: string;
  confirmButton: string;
  cancelButton: string;
  failed: string;
  resultCount: (count: number) => string;
  groups: Record<CommandPaletteKind, string>;
}

const copies: Record<'vi' | 'en', CommandPaletteCopy> = {
  vi: {
    title: 'Tìm kiếm toàn hệ thống',
    placeholder: 'Tìm container, tệp, thành viên, cuộc trò chuyện, audit…',
    closeAriaLabel: 'Đóng Command Palette',
    chooseLabel: 'Chọn',
    openLabel: 'Mở',
    closeLabel: 'Đóng',
    searching: 'Đang tìm kiếm toàn hệ thống…',
    empty: 'Không tìm thấy kết quả phù hợp.',
    hint: 'Thử lệnh như “restart postgres” hoặc “share report.pdf”.',
    confirmTitle: 'Xác nhận thao tác',
    confirmButton: 'Thực hiện',
    cancelButton: 'Quay lại',
    failed: 'Không thể hoàn tất thao tác.',
    resultCount: (count) => `${count} kết quả`,
    groups: {
      command: 'Thao tác nhanh',
      container: 'Container',
      file: 'Tệp và thư mục',
      member: 'Thành viên',
      conversation: 'Cuộc trò chuyện',
      audit: 'Audit',
    },
  },
  en: {
    title: 'Search across the system',
    placeholder: 'Search containers, files, members, conversations, audit…',
    closeAriaLabel: 'Close Command Palette',
    chooseLabel: 'Select',
    openLabel: 'Open',
    closeLabel: 'Close',
    searching: 'Searching across the system…',
    empty: 'No matching results found.',
    hint: 'Try commands such as “restart postgres” or “share report.pdf”.',
    confirmTitle: 'Confirm action',
    confirmButton: 'Run action',
    cancelButton: 'Go back',
    failed: 'The action could not be completed.',
    resultCount: (count) => `${count} results`,
    groups: {
      command: 'Quick actions',
      container: 'Containers',
      file: 'Files and folders',
      member: 'Members',
      conversation: 'Conversations',
      audit: 'Audit',
    },
  },
};

export function commandPaletteLanguage(): 'vi' | 'en' {
  return document.documentElement.lang === 'en' ? 'en' : 'vi';
}

export function commandPaletteCopy(language = commandPaletteLanguage()): CommandPaletteCopy {
  return copies[language];
}

export function normalizeCommandText(value: unknown): string {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

export function includesCommandQuery(values: unknown[], query: string): boolean {
  const normalizedQuery = normalizeCommandText(query);
  return values.some((value) => normalizeCommandText(value).includes(normalizedQuery));
}

export function commandScore(values: unknown[], query: string): number {
  const normalizedQuery = normalizeCommandText(query);
  if (!normalizedQuery) return 0;
  let best = -1;
  values.forEach((value) => {
    const normalizedValue = normalizeCommandText(value);
    if (!normalizedValue) return;
    if (normalizedValue === normalizedQuery) best = Math.max(best, 100);
    else if (normalizedValue.startsWith(normalizedQuery)) best = Math.max(best, 80);
    else if (normalizedValue.includes(normalizedQuery)) best = Math.max(best, 55);
    else {
      const words = normalizedQuery.split(/\s+/).filter(Boolean);
      if (words.length && words.every((word) => normalizedValue.includes(word))) best = Math.max(best, 35);
    }
  });
  return best;
}

export function groupCommandResults(results: CommandPaletteResult[]): Array<{ kind: CommandPaletteKind; items: CommandPaletteResult[] }> {
  const groups: Array<{ kind: CommandPaletteKind; items: CommandPaletteResult[] }> = [];
  results.forEach((result) => {
    let group = groups.find((candidate) => candidate.kind === result.kind);
    if (!group) {
      group = { kind: result.kind, items: [] };
      groups.push(group);
    }
    group.items.push(result);
  });
  return groups;
}
