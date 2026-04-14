export interface AuthUser {
  sub: string;
  username: string;
  email?: string;
  emailVerified?: boolean;
  /** Set by the auth middleware so handlers can distinguish if needed. */
  authProvider?: 'paseto' | 'firebase';
  iat?: number;
  exp?: number;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}
