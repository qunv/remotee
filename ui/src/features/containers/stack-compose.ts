import type { StackDetail } from './docker-api';

export const stackKeepSecretMarker = '__REMOTEE_KEEP_SECRET__';

export interface SecretDraft {
  id: string;
  name: string;
  value: string;
  existing: boolean;
}

export function defaultStackCompose(): string {
  return `services:\n  web:\n    image: nginx:alpine\n    restart: unless-stopped\n    ports:\n      - "\${APP_PORT:-8080}:80"\n    networks:\n      - app_network\n\nnetworks:\n  app_network:\n    driver: bridge\n`;
}

export function parseStackEnvironment(value: string): Record<string, string> {
  const output: Record<string, string> = {};
  value.split(/\r?\n/).forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) return;
    const separator = line.indexOf('=');
    if (separator < 1) throw new Error(`Environment dòng ${index + 1} phải có dạng TEN=gia_tri.`);
    const name = line.slice(0, separator).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error(`Tên environment “${name}” không hợp lệ.`);
    if (Object.hasOwn(output, name)) throw new Error(`Environment “${name}” bị khai báo nhiều lần.`);
    output[name] = line.slice(separator + 1);
  });
  return output;
}

export function formatStackEnvironment(environment: Record<string, string> | undefined): string {
  return Object.entries(environment ?? {})
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, value]) => `${name}=${value}`)
    .join('\n');
}

export function parseContainerEnvironment(value: string): string[] {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((variable, index) => {
    if (!/^[A-Za-z_][A-Za-z0-9_]*=.*$/.test(variable)) {
      throw new Error(`Biến môi trường dòng ${index + 1} phải có dạng TEN=gia_tri.`);
    }
    return variable;
  });
}

export function parseContainerPorts(value: string): Array<{ hostPort: number; containerPort: number; protocol: 'tcp' | 'udp' }> {
  const usedBindings = new Set<string>();
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((mapping, index) => {
    const match = mapping.match(/^(\d{1,5}):(\d{1,5})(?:\/(tcp|udp))?$/i);
    if (!match) throw new Error(`Port dòng ${index + 1} phải có dạng port_host:port_container/tcp.`);
    const hostPort = Number(match[1]);
    const containerPort = Number(match[2]);
    const protocol = (match[3]?.toLowerCase() || 'tcp') as 'tcp' | 'udp';
    if (hostPort < 1 || hostPort > 65535 || containerPort < 1 || containerPort > 65535) {
      throw new Error(`Port dòng ${index + 1} phải nằm trong khoảng 1-65535.`);
    }
    const bindingKey = `${hostPort}/${protocol}`;
    if (usedBindings.has(bindingKey)) throw new Error(`Port host ${bindingKey} đang được khai báo nhiều lần.`);
    usedBindings.add(bindingKey);
    return { hostPort, containerPort, protocol };
  });
}

export function randomStackSecret(length = 24): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  return [...bytes].map((value) => alphabet[value % alphabet.length]).join('');
}

export function collectStackSecrets(rows: SecretDraft[]): Record<string, string> {
  const output: Record<string, string> = {};
  rows.forEach((row, index) => {
    const name = row.name.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(name)) throw new Error(`Tên secret dòng ${index + 1} không hợp lệ.`);
    if (Object.hasOwn(output, name)) throw new Error(`Secret “${name}” bị trùng.`);
    if (!row.value && !row.existing) throw new Error(`Secret “${name}” chưa có giá trị.`);
    output[name] = row.value || stackKeepSecretMarker;
  });
  return output;
}

export function initialSecrets(detail: StackDetail | null): SecretDraft[] {
  return (detail?.secretNames ?? []).map((name) => ({ id: crypto.randomUUID(), name, value: '', existing: true }));
}

export interface StackBuilderOptions {
  selected: Set<string>;
  postgresPort: number;
  pgAdminPort: number;
  nginxPort: number;
  nodePort: number;
  environmentText: string;
  secrets: SecretDraft[];
}

export function generateStackCompose(options: StackBuilderOptions): { composeYaml: string; environmentText: string; secrets: SecretDraft[] } {
  const { selected } = options;
  if (!selected.size) throw new Error('Hãy chọn ít nhất một thành phần.');
  const sections = ['services:'];
  const volumes = new Set<string>();
  const secretNames = new Set<string>();
  const environment = parseStackEnvironment(options.environmentText);
  const secrets = [...options.secrets];
  const ensureSecret = (name: string) => {
    secretNames.add(name);
    if (!secrets.some((item) => item.name.trim() === name)) {
      secrets.push({ id: crypto.randomUUID(), name, value: randomStackSecret(), existing: false });
    }
  };

  if (selected.has('postgres')) {
    sections.push(`  postgres:\n    image: postgres:17-alpine\n    restart: unless-stopped\n    environment:\n      POSTGRES_DB: \${POSTGRES_DB:-app}\n      POSTGRES_USER: \${POSTGRES_USER:-app}\n      POSTGRES_PASSWORD_FILE: /run/secrets/postgres_password\n    secrets:\n      - postgres_password\n    volumes:\n      - postgres_data:/var/lib/postgresql/data\n    ports:\n      - "\${POSTGRES_PORT:-${options.postgresPort}}:5432"\n    healthcheck:\n      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]\n      interval: 10s\n      timeout: 5s\n      retries: 5\n    networks:\n      - app_network`);
    environment.POSTGRES_DB ||= 'app';
    environment.POSTGRES_USER ||= 'app';
    environment.POSTGRES_PORT = String(options.postgresPort);
    volumes.add('postgres_data');
    ensureSecret('postgres_password');
  }
  if (selected.has('pgadmin')) {
    sections.push(`  pgadmin:\n    image: dpage/pgadmin4:latest\n    restart: unless-stopped\n    environment:\n      PGADMIN_DEFAULT_EMAIL: \${PGADMIN_EMAIL:-admin@example.com}\n      PGADMIN_DEFAULT_PASSWORD_FILE: /run/secrets/pgadmin_password\n    secrets:\n      - pgadmin_password\n    volumes:\n      - pgadmin_data:/var/lib/pgadmin\n    ports:\n      - "\${PGADMIN_PORT:-${options.pgAdminPort}}:80"${selected.has('postgres') ? '\n    depends_on:\n      postgres:\n        condition: service_healthy' : ''}\n    networks:\n      - app_network`);
    environment.PGADMIN_EMAIL ||= 'admin@example.com';
    environment.PGADMIN_PORT = String(options.pgAdminPort);
    volumes.add('pgadmin_data');
    ensureSecret('pgadmin_password');
  }
  if (selected.has('redis')) {
    sections.push(`  redis:\n    image: redis:7-alpine\n    restart: unless-stopped\n    command: ["/bin/sh", "-c", "exec redis-server --appendonly yes --requirepass '$$(cat /run/secrets/redis_password)'"]\n    secrets:\n      - redis_password\n    volumes:\n      - redis_data:/data\n    healthcheck:\n      test: ["CMD-SHELL", "redis-cli -a '$$(cat /run/secrets/redis_password)' ping | grep PONG"]\n      interval: 10s\n      timeout: 5s\n      retries: 5\n    networks:\n      - app_network`);
    volumes.add('redis_data');
    ensureSecret('redis_password');
  }
  if (selected.has('node')) {
    const dependencies: string[] = [];
    if (selected.has('postgres')) dependencies.push('      postgres:\n        condition: service_healthy');
    if (selected.has('redis')) dependencies.push('      redis:\n        condition: service_healthy');
    const nodeSecrets = [...secretNames].map((name) => `      - ${name}`).join('\n');
    sections.push(`  node:\n    image: node:22-alpine\n    restart: unless-stopped\n    working_dir: /app\n    command: ["/bin/sh", "-c", "npm install && npm run start"]\n    environment:\n      NODE_ENV: \${NODE_ENV:-production}\n      PORT: 3000${selected.has('postgres') ? '\n      DATABASE_HOST: postgres' : ''}${selected.has('redis') ? '\n      REDIS_HOST: redis' : ''}\n    volumes:\n      - ./app:/app\n    ports:\n      - "\${NODE_PORT:-${options.nodePort}}:3000"${nodeSecrets ? `\n    secrets:\n${nodeSecrets}` : ''}${dependencies.length ? `\n    depends_on:\n${dependencies.join('\n')}` : ''}\n    networks:\n      - app_network`);
    environment.NODE_ENV ||= 'production';
    environment.NODE_PORT = String(options.nodePort);
  }
  if (selected.has('nginx')) {
    sections.push(`  nginx:\n    image: nginx:alpine\n    restart: unless-stopped\n    ports:\n      - "\${NGINX_PORT:-${options.nginxPort}}:80"\n    networks:\n      - app_network`);
    environment.NGINX_PORT = String(options.nginxPort);
  }
  sections.push('\nnetworks:\n  app_network:\n    driver: bridge');
  if (volumes.size) sections.push(`\nvolumes:\n${[...volumes].map((name) => `  ${name}:`).join('\n')}`);
  if (secretNames.size) sections.push(`\nsecrets:\n${[...secretNames].map((name) => `  ${name}:\n    file: ./secrets/${name}`).join('\n')}`);
  return { composeYaml: sections.join('\n'), environmentText: formatStackEnvironment(environment), secrets };
}
