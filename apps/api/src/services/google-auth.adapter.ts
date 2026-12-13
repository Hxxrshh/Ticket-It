import { OAuth2Client } from 'google-auth-library';
import { ServiceUnavailableError, UnauthorizedError } from '../domain/errors.js';
import type { IGoogleTokenVerifier, VerifiedGoogleIdentity } from '../domain/ports.js';

export class GoogleOAuthTokenVerifier implements IGoogleTokenVerifier {
  private readonly client: OAuth2Client | null;
  private readonly clientId: string | null;

  constructor(clientId?: string) {
    this.clientId = clientId?.trim() || null;
    this.client = this.clientId ? new OAuth2Client(this.clientId) : null;
  }

  isConfigured(): boolean {
    return Boolean(this.client && this.clientId);
  }

  getClientId(): string | null {
    return this.clientId;
  }

  async verifyIdToken(idToken: string): Promise<VerifiedGoogleIdentity> {
    if (!this.client || !this.clientId) {
      throw new ServiceUnavailableError(
        'Google Sign-In is not configured on the server',
        'GOOGLE_AUTH_NOT_CONFIGURED',
      );
    }

    try {
      const ticket = await this.client.verifyIdToken({
        idToken,
        audience: this.clientId,
      });
      const payload = ticket.getPayload();
      if (!payload || !payload.sub || !payload.email) {
        throw new UnauthorizedError('Invalid Google identity token payload', 'INVALID_GOOGLE_TOKEN');
      }
      if (payload.email_verified !== true) {
        throw new UnauthorizedError(
          'Google account email address is not verified',
          'GOOGLE_EMAIL_UNVERIFIED',
        );
      }
      return {
        sub: payload.sub,
        email: payload.email.trim().toLowerCase(),
        emailVerified: true,
        name: payload.name?.trim() || null,
      };
    } catch (error) {
      if (error instanceof UnauthorizedError || error instanceof ServiceUnavailableError) {
        throw error;
      }
      throw new UnauthorizedError('Google ID token verification failed', 'INVALID_GOOGLE_TOKEN');
    }
  }
}
