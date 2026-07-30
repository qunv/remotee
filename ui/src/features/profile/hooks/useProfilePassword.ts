import { useMutation } from '@tanstack/react-query';
import { profileApi, type PasswordChangeInput } from '../profile-api';

export function useProfilePassword() {
  return useMutation({
    mutationFn: (input: PasswordChangeInput) => profileApi.changePassword(input),
    onSuccess: () => window.RemoteeCommandBridge?.toast?.('Đã đổi mật khẩu thành công.', 'success'),
    onError: (error) => window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể đổi mật khẩu.', 'error'),
  });
}
