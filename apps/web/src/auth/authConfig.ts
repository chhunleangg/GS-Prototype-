import { useEffect, useState } from 'react';
import { api } from '../lib/api';

export interface AuthConfig {
  /** gsm = usernames, passwords and permissions are managed in GSManagement. */
  provider: 'gsm' | 'local';
  /** GSManagement web app, for resetting or changing a password. */
  accountUrl: string | null;
}

let cached: Promise<AuthConfig> | null = null;

/** Who checks passwords (asked once per page load; local until the answer arrives). */
export function useAuthConfig(): AuthConfig {
  const [cfg, setCfg] = useState<AuthConfig>({ provider: 'local', accountUrl: null });
  useEffect(() => {
    let alive = true;
    cached ??= api<AuthConfig>('/auth/config').catch(() => {
      cached = null;
      return { provider: 'local', accountUrl: null } as AuthConfig;
    });
    void cached.then((c) => alive && setCfg(c));
    return () => {
      alive = false;
    };
  }, []);
  return cfg;
}
