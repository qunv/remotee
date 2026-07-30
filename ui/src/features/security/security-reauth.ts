type ReauthListener = (open: boolean) => void;

const listeners = new Set<ReauthListener>();
let waiting: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];

function emit(open: boolean) {
  listeners.forEach((listener) => listener(open));
}

export function requestSecurityReauthentication(): Promise<void> {
  const promise = new Promise<void>((resolve, reject) => waiting.push({ resolve, reject }));
  if (waiting.length === 1) emit(true);
  return promise;
}

export function subscribeSecurityReauthentication(listener: ReauthListener): () => void {
  listeners.add(listener);
  listener(waiting.length > 0);
  return () => listeners.delete(listener);
}

export function resolveSecurityReauthentication(): void {
  const requests = waiting;
  waiting = [];
  emit(false);
  requests.forEach((request) => request.resolve());
}

export function rejectSecurityReauthentication(message = 'Đã huỷ xác thực lại.'): void {
  const requests = waiting;
  waiting = [];
  emit(false);
  const error = new Error(message);
  requests.forEach((request) => request.reject(error));
}
