import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { commandPaletteApi, commandPaletteKeys } from '../command-palette-api';
import {
  commandPaletteCopy,
  commandScore,
  includesCommandQuery,
  type CommandPaletteResult,
} from '../command-palette-model';

const navigationItems = [
  { screen: 'dashboard', vi: 'Tổng quan', en: 'Dashboard' },
  { screen: 'containers', vi: 'Docker containers', en: 'Docker containers' },
  { screen: 'files', vi: 'Quản lý tệp', en: 'Files' },
  { screen: 'chat', vi: 'Nhắn tin', en: 'Messages' },
  { screen: 'members', vi: 'Thành viên', en: 'Members' },
  { screen: 'security', vi: 'Trung tâm bảo mật', en: 'Security center' },
  { screen: 'users', vi: 'Kiểm soát truy cập', en: 'Access control' },
  { screen: 'activity', vi: 'Nhật ký hoạt động', en: 'Audit log' },
  { screen: 'profile', vi: 'Hồ sơ', en: 'Profile' },
  { screen: 'settings', vi: 'Cài đặt', en: 'Settings' },
] as const;

function navigationResults(query: string, language: 'vi' | 'en'): CommandPaletteResult[] {
  const bridge = window.RemoteeCommandBridge;
  return navigationItems
    .filter((item) => bridge?.canOpenScreen?.(item.screen) !== false)
    .filter((item) => !query || includesCommandQuery([item.screen, item.vi, item.en], query))
    .map((item, index) => ({
      id: `navigate-${item.screen}`,
      kind: 'command',
      title: language === 'en' ? item.en : item.vi,
      subtitle: language === 'en' ? 'Open screen' : 'Mở màn hình',
      icon: 'command',
      relevance: 120 - index,
      action: () => bridge?.navigate?.(item.screen),
    }));
}

function quickActions(query: string, language: 'vi' | 'en'): CommandPaletteResult[] {
  const bridge = window.RemoteeCommandBridge;
  const items: CommandPaletteResult[] = [
    {
      id: 'refresh-current-screen',
      kind: 'command',
      title: language === 'en' ? 'Refresh current screen' : 'Làm mới màn hình hiện tại',
      subtitle: language === 'en' ? 'Reload current data' : 'Tải lại dữ liệu đang xem',
      icon: 'refresh',
      relevance: 140,
      action: () => bridge?.refresh?.(),
    },
    {
      id: 'toggle-theme',
      kind: 'command',
      title: language === 'en' ? 'Toggle appearance' : 'Đổi giao diện sáng / tối',
      subtitle: language === 'en' ? 'Switch light and dark mode' : 'Chuyển nhanh chế độ hiển thị',
      icon: 'theme',
      relevance: 139,
      action: () => bridge?.toggleTheme?.(),
    },
  ];
  return items.filter((item) => !query || includesCommandQuery([item.title, item.subtitle], query));
}

export function useCommandPalette(open: boolean, query: string, language: 'vi' | 'en') {
  const trimmed = query.trim();
  const copy = commandPaletteCopy(language);
  const containerCommand = trimmed.match(/^(restart|start|stop)\s+(.+)$/i);
  const shareCommand = trimmed.match(/^(share|chia\s*se|chia\s*sẻ)\s+(.+)$/i);
  const genericSearch = Boolean(trimmed) && !containerCommand && !shareCommand;

  const containers = useQuery({
    queryKey: commandPaletteKeys.containers,
    queryFn: ({ signal }) => commandPaletteApi.containers(signal),
    enabled: open && (genericSearch || Boolean(containerCommand)),
    staleTime: 7_000,
  });
  const members = useQuery({
    queryKey: commandPaletteKeys.members,
    queryFn: ({ signal }) => commandPaletteApi.members(signal),
    enabled: open && genericSearch,
    staleTime: 15_000,
  });
  const conversations = useQuery({
    queryKey: commandPaletteKeys.conversations,
    queryFn: ({ signal }) => commandPaletteApi.conversations(signal),
    enabled: open && genericSearch,
    staleTime: 7_000,
  });
  const audit = useQuery({
    queryKey: commandPaletteKeys.audit,
    queryFn: ({ signal }) => commandPaletteApi.audit(signal),
    enabled: open && genericSearch,
    staleTime: 10_000,
  });
  const fileQuery = shareCommand?.[2]?.trim() || (genericSearch && trimmed.length >= 2 ? trimmed : '');
  const files = useQuery({
    queryKey: commandPaletteKeys.files(fileQuery),
    queryFn: ({ signal }) => commandPaletteApi.files(fileQuery, signal),
    enabled: open && fileQuery.length >= 2,
    staleTime: 10_000,
  });

  const results = useMemo(() => {
    const bridge = window.RemoteeCommandBridge;
    if (!trimmed) return [...quickActions('', language), ...navigationResults('', language)];

    if (containerCommand) {
      const action = containerCommand[1].toLowerCase() as 'restart' | 'start' | 'stop';
      const target = containerCommand[2].trim();
      if (!containers.data?.canOperate || containers.data.readOnly) return [];
      return containers.data.items
        .filter((item) => includesCommandQuery([item.name, item.shortId, item.image], target))
        .slice(0, 8)
        .map((item) => ({
          id: `container-action-${action}-${item.id}`,
          kind: 'container' as const,
          title: `${action} ${item.name}`,
          subtitle: `${item.image} · ${item.state}`,
          icon: action as 'restart' | 'start' | 'stop',
          relevance: commandScore([item.name, item.shortId, item.image], target),
          confirm: language === 'en'
            ? `Run “${action}” on container “${item.name}”?`
            : `Thực hiện “${action}” với container “${item.name}”?`,
          action: () => bridge?.containerAction?.(item.id, action, item.name),
        }));
    }

    if (shareCommand) {
      return (files.data?.items ?? []).map((item) => ({
        id: `share-file-${item.path}`,
        kind: 'file' as const,
        title: `${language === 'en' ? 'Share' : 'Chia sẻ'} ${item.name}`,
        subtitle: item.path,
        icon: 'share' as const,
        relevance: commandScore([item.name, item.path], shareCommand[2]),
        confirm: language === 'en'
          ? `Prepare a share link for “${item.name}”? You will still choose access and expiration before creating it.`
          : `Chuẩn bị tạo link chia sẻ cho “${item.name}”? Bạn vẫn sẽ chọn quyền truy cập và thời hạn trước khi tạo.`,
        action: () => bridge?.shareFile?.(item),
      }));
    }

    const output: CommandPaletteResult[] = [
      ...quickActions(trimmed, language),
      ...navigationResults(trimmed, language),
    ];
    (containers.data?.items ?? []).forEach((item) => {
      const relevance = commandScore([item.name, item.shortId, item.image, item.status], trimmed);
      if (relevance < 0) return;
      output.push({
        id: `container-${item.id}`,
        kind: 'container',
        title: item.name,
        subtitle: `${item.image} · ${item.state}`,
        icon: 'container',
        relevance,
        action: () => bridge?.openContainer?.(item.name),
      });
    });
    (files.data?.items ?? []).forEach((item) => {
      output.push({
        id: `file-${item.path}`,
        kind: 'file',
        title: item.name,
        subtitle: item.directory ? `${language === 'en' ? 'Folder' : 'Thư mục'} · ${item.path}` : item.path,
        icon: item.directory ? 'folder' : 'file',
        relevance: Math.max(0, commandScore([item.name, item.path], trimmed)),
        action: () => bridge?.openFile?.(item),
      });
    });
    (members.data?.items ?? []).forEach((item) => {
      const relevance = commandScore([item.displayName, item.username, item.hometown, item.education], trimmed);
      if (relevance < 0) return;
      output.push({
        id: `member-${item.id}`,
        kind: 'member',
        title: item.displayName,
        subtitle: `@${item.username}${item.role ? ` · ${item.role}` : ''}`,
        icon: 'member',
        relevance,
        action: () => bridge?.openProfile?.(item.id),
      });
    });
    (conversations.data?.conversations ?? []).forEach((item) => {
      const relevance = commandScore([item.name, item.memberNames, item.lastMessage, item.lastSenderName], trimmed);
      if (relevance < 0) return;
      output.push({
        id: `conversation-${item.id}`,
        kind: 'conversation',
        title: item.name || item.memberNames || (language === 'en' ? 'Conversation' : 'Cuộc trò chuyện'),
        subtitle: item.lastMessage || item.memberNames || '',
        icon: 'conversation',
        relevance,
        action: () => bridge?.openConversation?.(item.id),
      });
    });
    (audit.data?.items ?? []).forEach((item) => {
      const relevance = commandScore([item.actor, item.action, item.target, JSON.stringify(item.details ?? {})], trimmed);
      if (relevance < 0) return;
      output.push({
        id: `audit-${item.id}`,
        kind: 'audit',
        title: `${item.action} · ${item.target || '—'}`,
        subtitle: `${item.actor || '—'} · ${item.createdAt || ''}`,
        icon: 'audit',
        relevance,
        action: () => bridge?.openAudit?.(trimmed),
      });
    });
    return output.sort((left, right) => right.relevance - left.relevance).slice(0, 42);
  }, [audit.data?.items, containerCommand, containers.data, conversations.data?.conversations, files.data?.items, language, members.data?.items, shareCommand, trimmed]);

  const relevantQueries = containerCommand
    ? [containers]
    : shareCommand
      ? [files]
      : genericSearch
        ? [containers, members, conversations, audit, ...(fileQuery ? [files] : [])]
        : [];
  const loading = relevantQueries.some((item) => item.isFetching && !item.data);
  const error = relevantQueries.map((item) => item.error).find(Boolean);

  return { results, loading, error, copy, language };
}
