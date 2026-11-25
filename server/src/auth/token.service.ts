import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { importPKCS8, importSPKI, jwtVerify, SignJWT } from 'jose';
import { SESSION_TTL_SECONDS } from './auth.constants.js';
import type { TokenPayload } from './auth.types.js';
import { JWT_KEYS, type JwtKeys } from './jwt-keys.js';

const ISSUER = 'cg-server';

type SigningKey = Awaited<ReturnType<typeof importPKCS8>>;
type VerifyingKey = Awaited<ReturnType<typeof importSPKI>>;

@Injectable()
export class TokenService {
  private readonly signingKey: Promise<SigningKey>;
  private readonly verifyingKey: Promise<VerifyingKey>;

  constructor(@Inject(JWT_KEYS) keys: JwtKeys) {
    this.signingKey = importPKCS8(keys.privateKey, 'ES256');
    this.verifyingKey = importSPKI(keys.publicKey, 'ES256');
  }

  async sign(user: TokenPayload): Promise<string> {
    return new SignJWT({ role: user.role })
      .setProtectedHeader({ alg: 'ES256' })
      .setSubject(user.id)
      .setIssuedAt()
      .setIssuer(ISSUER)
      .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
      .sign(await this.signingKey);
  }

  async verify(token: string): Promise<TokenPayload> {
    try {
      const { payload } = await jwtVerify(token, await this.verifyingKey, {
        issuer: ISSUER,
        algorithms: ['ES256'],
      });
      if (typeof payload.sub !== 'string') {
        throw new UnauthorizedException({ code: 'ERR_UNAUTHORIZED' });
      }
      return { id: payload.sub, role: payload.role === 'admin' ? 'admin' : 'player' };
    } catch {
      throw new UnauthorizedException({ code: 'ERR_UNAUTHORIZED' });
    }
  }
}
