import type { Env } from '../config/env.js';
import type { Logger } from '../lib/logger.js';
import type { PasswordHasher } from '../services/passwords.js';
import type { SessionConfig } from '../services/sessions.js';

export interface AppDeps {
  env: Env;
  logger: Logger;
  hasher: PasswordHasher;
  sessions: SessionConfig;
  cookieName: string;
  cookieSecure: boolean;
}
